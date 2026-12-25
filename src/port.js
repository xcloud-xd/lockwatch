"use strict";

const { execFileSync } = require("child_process");
const path = require("path");

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
}

function uniqByPid(items) {
  const seen = new Set();
  return items.filter((item) => {
    const key = `${item.pid}|${item.protocol}|${item.address}|${item.port}|${item.state || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseLsofOutput(text, port) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines.slice(1)) { // skip header
    const parts = line.split(/\s+/);
    if (parts.length < 9) continue;
    const name = parts[0];
    const pid = Number(parts[1]);
    // NAME is last column usually like *:3000 (LISTEN)
    const nameCol = line.match(/(\S+):(\d+)\s*(?:\((\w+)\))?$/);
    if (!nameCol) continue;
    const p = Number(nameCol[2]);
    if (p !== port) continue;
    const state = nameCol[3] || "";
    const addr = nameCol[1];
    items.push({ pid, name, protocol: "tcp", address: addr, port: p, state, command: name });
  }
  return uniqByPid(items.filter((i) => Number.isInteger(i.pid) && i.pid > 0));
}

function parseSsOutput(text, port) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines) {
    // ss -H -lptn output: LISTEN 0 4096 127.0.0.1:3000 0.0.0.0:* users:(("node",pid=123,fd=23))
    const m = line.match(/^(?<state>\S+)\s+\S+\s+\S+\s+(?<local>\S+)\s+\S+\s*(?<users>.*)$/);
    if (!m) continue;
    const local = m.groups.local;
    const portMatch = local.match(/:(\d+)$/);
    if (!portMatch) continue;
    const p = Number(portMatch[1]);
    if (p !== port) continue;
    const addr = local.slice(0, local.length - portMatch[0].length).replace(/^\[|\]$/g, "") || "*";
    const userRe = /\("([^"]+)",pid=(\d+)/g;
    let um;
    let found = false;
    while ((um = userRe.exec(m.groups.users))) {
      found = true;
      items.push({ pid: Number(um[2]), name: um[1], protocol: "tcp", address: addr, port: p, state: m.groups.state.toLowerCase(), command: um[1] });
    }
    if (!found) {
      items.push({ pid: 0, name: "unknown", protocol: "tcp", address: addr, port: p, state: m.groups.state.toLowerCase(), command: "" });
    }
  }
  return uniqByPid(items.filter((i) => i.pid > 0));
}

function windowsPortOwners(port) {
  const ps = [
    "$ErrorActionPreference='SilentlyContinue';",
    `$p=${port};`,
    "Get-NetTCPConnection -LocalPort $p |",
    "Select-Object LocalAddress,LocalPort,State,OwningProcess,@{Name='Protocol';Expression={'tcp'}} |",
    "ConvertTo-Json -Compress"
  ].join(" ");
  try {
    const out = run("powershell.exe", ["-NoProfile", "-Command", ps]).trim();
    if (!out) return [];
    const data = JSON.parse(out);
    const arr = Array.isArray(data) ? data : [data];
    return uniqByPid(arr.map((r) => {
      const pid = Number(r.OwningProcess);
      let name = "";
      let command = "";
      try {
        const proc = run("powershell.exe", ["-NoProfile", "-Command", `Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object Name,CommandLine | ConvertTo-Json -Compress`]).trim();
        if (proc) {
          const p = JSON.parse(proc);
          const obj = Array.isArray(p) ? p[0] : p;
          name = obj.Name || "";
          command = obj.CommandLine || "";
        }
      } catch {}
      return { pid, name, protocol: "tcp", address: r.LocalAddress, port: Number(r.LocalPort), state: String(r.State || "").replace(/^2$/, "listen").toLowerCase(), command };
    }).filter((i) => i.pid > 0));
  } catch {
    // fallback netstat
    try {
      const out = run("cmd.exe", ["/c", `netstat -ano -p tcp | findstr :${port}`]);
      const items = [];
      for (const line of out.split(/\r?\n/)) {
        const m = line.trim().match(/^(TCP|UDP)\s+(\S+)\s+(\S+)\s+(\S+)?\s*(\d+)$/i);
        if (!m) continue;
        const local = m[2];
        const pm = local.match(/:(\d+)$/);
        if (!pm || Number(pm[1]) !== port) continue;
        const pid = Number(m[5]);
        items.push({ pid, name: "", protocol: m[1].toLowerCase(), address: local.slice(0, local.length - pm[0].length), port, state: (m[4] || "").toLowerCase(), command: "" });
      }
      return uniqByPid(items.filter((i) => i.pid > 0));
    } catch {
      return [];
    }
  }
}

function lsofPortOwners(port) {
  try {
    const out = run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN"]);
    return parseLsofOutput(out, port);
  } catch {
    // try without LISTEN filter (mac shows also ESTABLISHED)
    try {
      const out = run("lsof", ["-nP", `-i:${port}`]);
      return parseLsofOutput(out, port);
    } catch {
      return [];
    }
  }
}

function linuxPortOwners(port) {
  try {
    const out = run("ss", ["-H", "-lptn", `sport = :${port}`]);
    const items = parseSsOutput(out, port);
    if (items.length) return items;
  } catch {}
  // fallback lsof
  return lsofPortOwners(port);
}

async function findPortOwners(port) {
  if (process.platform === "win32") return windowsPortOwners(port);
  if (process.platform === "linux") return linuxPortOwners(port);
  if (process.platform === "darwin") return lsofPortOwners(port);
  // best effort
  return lsofPortOwners(port);
}

module.exports = { findPortOwners, parseLsofOutput, parseSsOutput };
