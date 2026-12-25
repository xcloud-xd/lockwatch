"use strict";

const { findPortOwners } = require("./port");
const { findFileLockers } = require("./file-lock");
const { killPid } = require("./kill");

const HELP = `lockwatch - show what process is using a port or locking a file

Usage:
  lockwatch port <port> [--json] [--kill]
  lockwatch file <path> [--json] [--kill]
  lockwatch --help

Options:
  --json    Print machine-readable JSON
  --kill    Ask each owning process to exit (uses confirmation prompt)
  --yes     Skip confirmation with --kill (use carefully)
  --help    Show help

Examples:
  lockwatch port 3000
  lockwatch file ./app.log --json
`;

function parseArgs(argv) {
  const flags = { json: false, kill: false, yes: false, help: false };
  const positional = [];
  for (const arg of argv) {
    if (arg === "--json") flags.json = true;
    else if (arg === "--kill") flags.kill = true;
    else if (arg === "--yes") flags.yes = true;
    else if (arg === "--help" || arg === "-h") flags.help = true;
    else if (arg.startsWith("-")) throw new Error(`unknown option: ${arg}`);
    else positional.push(arg);
  }
  return { flags, positional };
}

async function confirmKill(proc, io) {
  if (!io.stdin.isTTY) return false;
  io.stderr.write(`Kill PID ${proc.pid} (${proc.name || "unknown"})? [y/N] `);
  return await new Promise((resolve) => {
    let data = "";
    io.stdin.setEncoding("utf8");
    io.stdin.resume();
    const onData = (chunk) => {
      data += chunk;
      if (data.includes("\n") || data.includes("\r")) {
        io.stdin.pause();
        io.stdin.off("data", onData);
        resolve(data.trim().toLowerCase() === "y");
      }
    };
    io.stdin.on("data", onData);
  });
}

function printPortTable(items, io) {
  if (items.length === 0) {
    io.stdout.write("No process found for that port.\n");
    return;
  }
  for (const item of items) {
    const addr = [item.address, item.port].filter(Boolean).join(":");
    const proto = item.protocol ? ` ${item.protocol}` : "";
    const name = item.name || "unknown";
    const cmd = item.command ? `  cmd: ${item.command}` : "";
    io.stdout.write(`PID ${item.pid}  ${name}${proto} ${addr}${cmd}\n`);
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

async function run(argv, io) {
  const { flags, positional } = parseArgs(argv);
  if (flags.help || positional.length === 0) {
    io.stdout.write(HELP);
    return 0;
  }

  const command = positional[0];
  if (command === "port") {
    const port = Number(positional[1]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("port command needs a valid port number (1-65535)");
    }
    const items = await findPortOwners(port);
    if (flags.json) io.stdout.write(JSON.stringify({ type: "port", port, items }, null, 2) + "\n");
    else printPortTable(items, io);
    if (flags.kill) {
      for (const item of items) {
        const ok = flags.yes || await confirmKill(item, io);
        if (ok) {
          killPid(item.pid);
          io.stderr.write(`sent stop signal to PID ${item.pid}\n`);
        }
      }
    }
    return items.length ? 0 : 2;
  }

  if (command === "file") {
    const target = positional[1];
    if (!target) throw new Error("file command needs a path");
    const items = await findFileLockers(target);
    if (flags.json) io.stdout.write(JSON.stringify({ type: "file", path: target, items }, null, 2) + "\n");
    else printFileTable(items, io);
    if (flags.kill) {
      for (const item of items) {
        const ok = flags.yes || await confirmKill(item, io);
        if (ok) {
          killPid(item.pid);
          io.stderr.write(`sent stop signal to PID ${item.pid}\n`);
        }
      }
    }
    return items.length ? 0 : 2;
  }

  throw new Error(`unknown command: ${command}`);
}

module.exports = { run, parseArgs };
