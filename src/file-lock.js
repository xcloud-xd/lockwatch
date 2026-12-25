"use strict";

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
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
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines.slice(1)) {
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const name = parts[0];
    const pid = Number(parts[1]);
    if (!Number.isInteger(pid)) continue;
    items.push({ pid, name, command: name });
  }
  return uniqByPid(items);
}

function lsofFile(target) {
  try {
    const out = run("lsof", ["--", target]);
    return parseLsofFileOutput(out);
  } catch (err) {
    if (err && err.stdout) return parseLsofFileOutput(String(err.stdout));
    return [];
  }
}

function linuxFuser(target) {
  try {
    const out = run("fuser", ["-v", "--", target]);
    const items = [];
    for (const line of out.split(/\r?\n/)) {
      const pm = line.match(/^\s*\S+\s+(\d+)\s+\S+\s+(\S+)/);
      if (pm) items.push({ pid: Number(pm[1]), name: pm[2], command: pm[2] });
    }
    return uniqByPid(items);
  } catch (err) {
    const text = String((err && err.stdout) || "") + "\n" + String((err && err.stderr) || "");
    const items = [];
    for (const line of text.split(/\r?\n/)) {
      const pm = line.match(/^\s*\S+\s+(\d+)\s+\S+\s+(\S+)/);
      if (pm) items.push({ pid: Number(pm[1]), name: pm[2], command: pm[2] });
    }
    return uniqByPid(items);
  }
}

function windowsFileLockers(target) {
  const full = path.resolve(target);
  const script = path.join(__dirname, "windows-file-lockers.ps1");
  try {
    const out = run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Path", full]).trim();
    if (!out) return [];
    const data = JSON.parse(out);
    const arr = Array.isArray(data) ? data : [data];
    return uniqByPid(arr.map((r) => ({ pid: Number(r.pid), name: r.name || "", command: r.command || "" })));
  } catch {
    return [];
  }
}

async function findFileLockers(target) {
  if (!fs.existsSync(target)) throw new Error("file not found: " + target);
  if (process.platform === "win32") return windowsFileLockers(target);
  if (process.platform === "linux") {
    const l = lsofFile(target);
    if (l.length) return l;
    return linuxFuser(target);
  }
  if (process.platform === "darwin") return lsofFile(target);
  return lsofFile(target);
}

module.exports = { findFileLockers, parseLsofFileOutput };
