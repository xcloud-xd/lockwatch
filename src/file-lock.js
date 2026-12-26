"use strict";

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
  if (res.error) {
    if (res.error.code === "ENOENT") {
      const err = new Error(`required tool not found: ${cmd}. Install it or ensure it is on PATH.`);
      err.code = "ENOENT";
      err.cause = res.error;
      throw err;
    }
    throw res.error;
  }
  return {
    status: res.status,
    stdout: String(res.stdout || ""),
    stderr: String(res.stderr || ""),
  };
}

function uniqByPid(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = item.pid + "|" + item.name + "|" + (item.command || "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).filter((i) => i.pid > 0);
}

function parseLsofFileOutput(text) {
  const lines = String(text || "").trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines.slice(1)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const name = parts[0];
    const pid = Number(parts[1]);
    if (!Number.isInteger(pid)) continue;
    items.push({ pid, name, command: name });
  }
  return uniqByPid(items);
}

function lsofFile(target) {
  const res = run("lsof", ["--", target]);
  return parseLsofFileOutput(res.stdout);
}

function parseFuserVOutput(text) {
  const items = [];
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.replace(/\r$/, "");
    if (!line.trim()) continue;
    if (/\bPID\b/.test(line) && /\bACCESS\b/.test(line) && /\bCOMMAND\b/.test(line)) continue;

    let rest = line;
    // Real format: <path>: <user> <pid> <access> <command>
    // Continuation lines may omit path and start with whitespace.
    const colon = line.indexOf(":");
    if (colon !== -1) {
      const after = line.slice(colon + 1).trim();
      if (/^\S+\s+\d+\s+\S+\s+.+$/.test(after)) {
        rest = after;
      } else {
        rest = line.trim();
      }
    } else {
      rest = line.trim();
    }

    const m = rest.match(/^(\S+)\s+(\d+)\s+(\S+)\s+(.+)$/);
    if (!m) continue;
    const pid = Number(m[2]);
    if (!Number.isInteger(pid)) continue;
    const command = m[4].trim();
    items.push({ pid, name: command, command });
  }
  return uniqByPid(items);
}

function linuxFuser(target) {
  const res = run("fuser", ["-v", "--", target]);
  // fuser -v often writes table to stderr; read both.
  const out = [res.stdout, res.stderr].filter(Boolean).join("\n");
  return parseFuserVOutput(out);
}

function windowsFileLockers(target) {
  const full = path.resolve(target);
  const script = path.join(__dirname, "windows-file-lockers.ps1");
  const res = run("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    script,
    "-Path",
    full,
  ]);
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || "").trim();
    throw new Error(`failed to query Windows file locks: ${detail || `exit ${res.status}`}`);
  }
  const out = res.stdout.trim();
  if (!out) return [];
  const data = JSON.parse(out);
  const arr = Array.isArray(data) ? data : [data];
  return uniqByPid(arr.map((r) => ({ pid: Number(r.pid), name: r.name || "", command: r.command || "" })));
}

async function findFileLockers(target) {
  let lst;
  try {
    lst = fs.lstatSync(target);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
      throw new Error("file not found: " + target);
    }
    if (err && (err.code === "EACCES" || err.code === "EPERM")) {
      throw new Error("permission denied: " + target);
    }
    throw new Error(`cannot access file: ${target}: ${err && err.message ? err.message : String(err)}`);
  }

  if (lst.isSymbolicLink()) {
    try {
      fs.statSync(target);
    } catch (err) {
      if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
        throw new Error("broken symlink: " + target);
      }
      if (err && (err.code === "EACCES" || err.code === "EPERM")) {
        throw new Error("permission denied: " + target);
      }
      throw new Error(`broken symlink: ${target}: ${err && err.message ? err.message : String(err)}`);
    }
  }

  if (process.platform === "win32") return windowsFileLockers(target);
  if (process.platform === "linux") {
    let lsofErr;
    let l = [];
    try {
      l = lsofFile(target);
      if (l.length) return l;
    } catch (err) {
      if (!(err && err.code === "ENOENT")) throw err;
      lsofErr = err;
    }
    try {
      const f = linuxFuser(target);
      if (f.length) return f;
      return l;
    } catch (err) {
      if (err && err.code === "ENOENT") {
        if (lsofErr) throw new Error("required tool not found: lsof or fuser. Install one of them or ensure it is on PATH.");
        return l;
      }
      throw err;
    }
  }
  if (process.platform === "darwin") return lsofFile(target);
  return lsofFile(target);
}

module.exports = { findFileLockers, parseLsofFileOutput, parseFuserVOutput };

