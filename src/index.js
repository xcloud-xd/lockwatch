"use strict";

const { findPortOwners } = require("./port");
const { findFileLockers } = require("./file-lock");
const { killPid } = require("./kill");
const pkg = require("../package.json");

const HELP = `lookport v${pkg.version} - show what process is using a port or locking a file

Usage:
  lookport port <port> [--json] [--quiet] [--kill] [--yes]
  lookport file <path> [--json] [--quiet] [--kill] [--yes]
  lookport --help
  lookport --version

Options:
  --json       Print machine-readable JSON
  --quiet, -q  Print only matching PIDs
  --kill       Ask each owning process to exit (uses confirmation prompt)
  --yes        Skip confirmation with --kill (use carefully)
  --help, -h   Show help
  --version,-V Show version

Examples:
  lookport port 3000
  lookport file ./app.log --json
`;

function parseArgs(argv) {
  const flags = { json: false, kill: false, yes: false, help: false, quiet: false, version: false };
  const positional = [];
  for (const arg of argv) {
    if (arg === "--json") flags.json = true;
    else if (arg === "--kill") flags.kill = true;
    else if (arg === "--yes") flags.yes = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg === "--quiet" || arg === "-q") flags.quiet = true;
    else if (arg === "--version" || arg === "-V") flags.version = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`);
    else positional.push(arg);
  }
  return { flags, positional };
}

async function confirmKill(proc, io) {
  if (!io.stdin || !io.stdin.isTTY) return false;
  io.stderr.write(`Kill PID ${proc.pid} (${proc.name || "unknown"})? [y/N] `);
  return await new Promise((resolve) => {
    let data = "";
    let done = false;
    const finish = (answer) => {
      if (done) return;
      done = true;
      try { io.stdin.pause(); } catch {}
      io.stdin.off("data", onData);
      io.stdin.off("end", onEnd);
      io.stdin.off("error", onErr);
      io.stdin.off("close", onEnd);
      resolve(answer);
    };
    const onData = (chunk) => {
      data += chunk;
      if (data.includes("\n") || data.includes("\r")) {
        finish(data.trim().toLowerCase() === "y");
      }
    };
    const onEnd = () => finish(false);
    const onErr = () => finish(false);
    io.stdin.setEncoding("utf8");
    io.stdin.on("data", onData);
    io.stdin.on("end", onEnd);
    io.stdin.on("error", onErr);
    io.stdin.on("close", onEnd);
    try { io.stdin.resume(); } catch { finish(false); }
  });
}

async function killItems(items, flags, io) {
  if (!flags.yes && (!io.stdin || !io.stdin.isTTY)) {
    io.stderr.write("lookport: --kill needs a TTY for confirmation; re-run with --yes.\n");
    return;
  }
  const seen = new Set();
  for (const item of items) {
    if (!Number.isInteger(item.pid) || item.pid <= 0) {
      io.stderr.write(`lookport: skip unknown PID for ${item.name || "process"}\n`);
      continue;
    }
    if (seen.has(item.pid)) continue;
    seen.add(item.pid);
    let ok = flags.yes;
    if (!ok) ok = await confirmKill(item, io);
    if (!ok) continue;
    try {
      killPid(item.pid);
      io.stderr.write(`sent stop signal to PID ${item.pid}\n`);
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      io.stderr.write(`lookport: failed to signal PID ${item.pid}: ${msg}\n`);
    }
  }
}

function printPortTable(items, io) {
  if (items.length === 0) {
    io.stdout.write("No process found for that port.\n");
    return;
  }
  for (const item of items) {
    const addr = [item.address, item.port].filter((v) => v !== "" && v !== undefined).join(":");
    const proto = item.protocol ? ` ${item.protocol}` : "";
    const state = item.state ? ` ${item.state}` : "";
    const name = item.name || "unknown";
    const cmd = item.command ? `  cmd: ${item.command}` : "";
    io.stdout.write(`PID ${item.pid}  ${name}${proto}${state} ${addr}${cmd}\n`);
  }
}

function printFileTable(items, io) {
  if (items.length === 0) {
    io.stdout.write("No locking process found for that file.\n");
    return;
  }
  for (const item of items) {
    const name = item.name || "unknown";
    const cmd = item.command ? `  cmd: ${item.command}` : "";
    io.stdout.write(`PID ${item.pid}  ${name}${cmd}\n`);
  }
}

function printQuiet(items, io) {
  const seen = new Set();
  for (const item of items) {
    if (!Number.isInteger(item.pid) || item.pid <= 0 || seen.has(item.pid)) continue;
    seen.add(item.pid);
    io.stdout.write(String(item.pid) + "\n");
  }
}

async function run(argv, io) {
  const { flags, positional } = parseArgs(argv);
  if (flags.version) {
    io.stdout.write(pkg.version + "\n");
    return 0;
  }
  if (flags.help || positional.length === 0) {
    io.stdout.write(HELP);
    return 0;
  }
  if (flags.yes && !flags.kill) {
    io.stderr.write("lookport: --yes has no effect without --kill.\n");
  }

  const command = positional[0];
  if (command === "port") {
    const port = Number(positional[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("port command needs a valid port number (1-65535)");
    }
    const items = await findPortOwners(port);
    if (flags.json) io.stdout.write(JSON.stringify({ type: "port", port, items }, null, 2) + "\n");
    else if (flags.quiet) printQuiet(items, io);
    else printPortTable(items, io);
    if (flags.kill && items.length > 0) {
      await killItems(items, flags, io);
    }
    return items.length ? 0 : 2;
  }

  if (command === "file") {
    const target = positional[1];
    if (!target) throw new Error("file command needs a path");
    const items = await findFileLockers(target);
    if (flags.json) io.stdout.write(JSON.stringify({ type: "file", path: target, items }, null, 2) + "\n");
    else if (flags.quiet) printQuiet(items, io);
    else printFileTable(items, io);
    if (flags.kill && items.length > 0) {
      await killItems(items, flags, io);
    }
    return items.length ? 0 : 2;
  }

  throw new Error(`unknown command: ${command}`);
}

module.exports = { run, parseArgs };
