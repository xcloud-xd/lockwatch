"use strict";

const { execFileSync } = require("child_process");

function run(cmd, args, options = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
}

function assertPort(port) {
  const n = Number(port);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error("port must be an integer between 1 and 65535");
  }
  return n;
}

const TCP_STATES = {
  1: "closed",
  2: "listen",
  3: "syn_sent",
  4: "syn_received",
  5: "established",
  6: "fin_wait1",
  7: "fin_wait2",
  8: "close_wait",
  9: "closing",
  10: "last_ack",
  11: "time_wait",
  12: "delete_tcb"
};

function normalizeState(state, protocol) {
  if (state === null || state === undefined || state === "") {
    return protocol === "udp" ? "" : "";
  }
  if (typeof state === "number" || /^\d+$/.test(String(state))) {
    const n = Number(state);
    return TCP_STATES[n] || String(n).toLowerCase();
  }
  return String(state).toLowerCase();
}

function uniqByPid(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (!Number.isInteger(item.pid) || item.pid <= 0) return false;
    const key = `${item.pid}|${item.protocol}|${item.address}|${item.port}|${item.state || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function parseEndpoint(endpoint) {
  if (!endpoint) return null;
  const s = String(endpoint).trim();
  // IPv6 [::1]:3000 or *:3000 or 127.0.0.1:3000 or ::1.3000? (lsof uses [::1]:3000)
  const m = s.match(/^(.*):(\d+)$/);
  if (!m) return null;
  const addr = m[1].replace(/^\[|\]$/g, "") || "*";
  return { address: addr, port: Number(m[2]) };
}

function parseLsofOutput(text, port) {
  const lines = String(text).trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines) {
    if (/^COMMAND\b/.test(line)) continue; // header
    // COMMAND PID USER FD TYPE DEVICE SIZE/OFF NODE NAME
    const m = line.match(/^(.*?)\s+(\d+)\s+\S+\s+\S+\s+(\S+)\s+\S+\s+\S+\s+(\S+)\s+(.*)$/);
    if (!m) continue;
    const name = m[1].trim();
    const pid = Number(m[2]);
    const type = m[3]; // IPv4/IPv6
    const node = String(m[4] || "").toLowerCase(); // TCP/UDP
    const nameCol = m[5].trim();

    // NAME examples:
    // 127.0.0.1:3000 (LISTEN)
    // [::1]:3000 (LISTEN)
    // 127.0.0.1:3000->127.0.0.1:54321 (ESTABLISHED)
    // *:5353
    const stateMatch = nameCol.match(/\(([^)]+)\)\s*$/);
    const state = normalizeState(stateMatch ? stateMatch[1] : "", node === "udp" ? "udp" : "tcp");
    const endpointsPart = nameCol.replace(/\s*\(([^)]+)\)\s*$/, "").trim();

    let local = null;
    let remote = null;
    if (endpointsPart.includes("->")) {
      const [l, r] = endpointsPart.split("->");
      local = parseEndpoint(l);
      remote = parseEndpoint(r);
    } else {
      local = parseEndpoint(endpointsPart);
    }

    const protocol = node === "udp" || /\bUDP\b/i.test(line) ? "udp" : "tcp";
    let match = null;
    if (local && local.port === port) {
      match = local;
    } else if (remote && remote.port === port && (!local || local.port !== port)) {
      // remote side matches requested port; not the local owner we asked for
      continue;
    }
    if (!match) continue;

    items.push({
      pid,
      name,
      protocol,
      address: match.address,
      port: match.port,
      state,
      command: name
    });
  }
  return uniqByPid(items);
}

function parseSsOutput(text, port) {
  const lines = String(text).trim().split(/\r?\n/).filter(Boolean);
  const items = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // ss output can be:
    // LISTEN 0 4096 127.0.0.1:3000 0.0.0.0:* users:(("node",pid=123,fd=23))
    // tcp LISTEN 0 4096 127.0.0.1:3000 0.0.0.0:* users:(("node",pid=123,fd=23))
    // udp UNCONN 0 0 0.0.0.0:5353 0.0.0.0:* users:(("avahi",pid=1,fd=12))
    let m = trimmed.match(/^(?<netid>tcp|udp)\s+(?<state>\S+)\s+\S+\s+\S+\s+(?<local>\S+)\s+(?<remote>\S+)\s*(?<rest>.*)$/i);
    let netid;
    let state;
    let local;
    let rest;
    if (m) {
      netid = m.groups.netid.toLowerCase();
      state = m.groups.state;
      local = m.groups.local;
      rest = m.groups.rest || "";
    } else {
      m = trimmed.match(/^(?<state>\S+)\s+\S+\s+\S+\s+(?<local>\S+)\s+(?<remote>\S+)\s*(?<rest>.*)$/);
      if (!m) continue;
      state = m.groups.state;
      local = m.groups.local;
      rest = m.groups.rest || "";
      netid = /UNCONN/i.test(state) ? "udp" : "tcp";
    }

    const localEp = parseEndpoint(local);
    if (!localEp || localEp.port !== port) continue;

    // users:((\"node\",pid=123,fd=23)) or users:(("node",pid=123,fd=23)) or users:(("nginx",pid=1,fd=6),("nginx",pid=2,fd=6))
    // also seen: users:((node,pid=123,fd=23))
    const userRe = /\((?:"([^"]+)"|([^,()]+)),(?:[^)]*?\bpid=(\d+))[^)]*\)/g;
    let um;
    let found = false;
    while ((um = userRe.exec(rest))) {
      found = true;
      const procName = um[1] || um[2] || "unknown";
      const pid = Number(um[3]);
      if (Number.isInteger(pid) && pid > 0) {
        items.push({
          pid,
          name: procName,
          protocol: netid,
          address: localEp.address,
          port: localEp.port,
          state: normalizeState(state, netid),
          command: procName
        });
      }
    }
    // no pid found: don't invent pid 0 (kill-unsafe for caller); keep parse moving
    void found;
  }
  return uniqByPid(items);
}
function windowsPortOwners(port) {
  const p = assertPort(port);
  const items = [];

  function readPsJson(cmd, args) {
    const out = run(cmd, args).trim();
    if (!out) return [];
    const data = JSON.parse(out);
    return Array.isArray(data) ? data : [data];
  }

  function processInfo(pid) {
    let name = "";
    let command = "";
    try {
      const ps = "$ErrorActionPreference='SilentlyContinue';$pid=" + pid + ";Get-CimInstance Win32_Process -Filter \"ProcessId=$pid\" | Select-Object Name,CommandLine | ConvertTo-Json -Compress";
      const proc = run("powershell.exe", ["-NoProfile", "-Command", ps]).trim();
      if (proc) {
        const parsed = JSON.parse(proc);
        const obj = Array.isArray(parsed) ? parsed[0] : parsed;
        name = obj && obj.Name ? String(obj.Name) : "";
        command = obj && obj.CommandLine ? String(obj.CommandLine) : "";
      }
    } catch {}
    return { name, command };
  }

  try {
    const tcpPs = "$ErrorActionPreference='SilentlyContinue';$p=" + p + ";Get-NetTCPConnection -LocalPort $p | Select-Object LocalAddress,LocalPort,State,OwningProcess | ConvertTo-Json -Compress";
    for (const r of readPsJson("powershell.exe", ["-NoProfile", "-Command", tcpPs])) {
      const pid = Number(r.OwningProcess);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      const info = processInfo(pid);
      items.push({
        pid,
        name: info.name,
        protocol: "tcp",
        address: String(r.LocalAddress || ""),
        port: Number(r.LocalPort),
        state: normalizeState(r.State, "tcp"),
        command: info.command
      });
    }
  } catch {}

  try {
    const udpPs = "$ErrorActionPreference='SilentlyContinue';$p=" + p + ";Get-NetUDPEndpoint -LocalPort $p | Select-Object LocalAddress,LocalPort,OwningProcess | ConvertTo-Json -Compress";
    for (const r of readPsJson("powershell.exe", ["-NoProfile", "-Command", udpPs])) {
      const pid = Number(r.OwningProcess);
      if (!Number.isInteger(pid) || pid <= 0) continue;
      const info = processInfo(pid);
      items.push({
        pid,
        name: info.name,
        protocol: "udp",
        address: String(r.LocalAddress || ""),
        port: Number(r.LocalPort),
        state: "",
        command: info.command
      });
    }
  } catch {}

  if (items.length > 0) return uniqByPid(items);

  // fallback netstat (no shell pipe/findstr; filter in JS)
  try {
    const out = run("netstat.exe", ["-ano"]);
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\s+/);
      if (parts.length < 4) continue;
      const proto = parts[0].toLowerCase();
      if (proto !== "tcp" && proto !== "udp") continue;

      let local;
      let pid;
      let state = "";
      if (proto === "tcp") {
        // TCP local remote state pid
        if (parts.length < 5) continue;
        local = parts[1];
        state = parts[3];
        pid = Number(parts[4]);
      } else {
        // UDP local remote pid (state sometimes *)
        local = parts[1];
        const last = parts[parts.length - 1];
        pid = Number(last);
        // some locales/versions may include '*' state; ignore non-pid
        if (!Number.isInteger(pid)) continue;
      }

      const ep = parseEndpoint(local);
      if (!ep || ep.port !== p) continue;
      if (!Number.isInteger(pid) || pid <= 0) continue;
      items.push({
        pid,
        name: "",
        protocol: proto,
        address: ep.address,
        port: ep.port,
        state: normalizeState(state, proto),
        command: ""
      });
    }
    return uniqByPid(items);
  } catch {
    return uniqByPid(items);
  }
}

function lsofPortOwners(port) {
  const p = assertPort(port);
  const errors = [];
  try {
    const out = run("lsof", ["-nP", `-iTCP:${p}`]);
    return parseLsofOutput(out, p);
  } catch (e) {
    errors.push(e);
  }
  // fallback: try udp/tcp generic; keeps protocol detection
  try {
    const out = run("lsof", ["-nP", `-i:${p}`]);
    return parseLsofOutput(out, p);
  } catch (e) {
    errors.push(e);
    // if lsof missing/unusable, surface clear error (not "no process found")
    const msg = errors.map((x) => String(x && x.message || x)).join("; ");
    if (/ENOENT|not found|not recognized/i.test(msg)) {
      throw new Error(`lsof is required but was not found or failed: ${msg}`);
    }
    // other errors (permissions/no matches?) - lsof exits 1 when no matches; execFileSync throws.
    // Distinguish "no matches" (exit 1, empty/no output) vs real failure.
    const err = e;
    const stdout = err && err.stdout ? String(err.stdout) : "";
    const stderr = err && err.stderr ? String(err.stderr) : "";
    if (err && err.status === 1 && !stderr.trim()) {
      return parseLsofOutput(stdout, p);
    }
    if (/no such file|permission denied|command not found/i.test(stderr)) {
      throw new Error(`lsof failed while checking port ${p}: ${stderr.trim() || msg}`);
    }
    return [];
  }
}

function linuxPortOwners(port) {
  const p = assertPort(port);
  const ssErrors = [];
  // try tcp
  try {
    const out = run("ss", ["-H", "-lptn", `sport = :${p}`]);
    const tcpItems = parseSsOutput(out, p);
    // try udp too
    let udpItems = [];
    try {
      const outUdp = run("ss", ["-H", "-lpun", `sport = :${p}`]);
      udpItems = parseSsOutput(outUdp, p);
    } catch (e) {
      ssErrors.push(e);
    }
    const items = uniqByPid([...tcpItems, ...udpItems]);
    if (items.length) return items;
    // ss ran but no matches; still try lsof in case ss missed
  } catch (e) {
    ssErrors.push(e);
  }

  // fallback lsof
  try {
    return lsofPortOwners(p);
  } catch (e) {
    const ssMsg = ssErrors.map((x) => String(x && x.message || x)).join("; ");
    const lsofMsg = String(e && e.message || e);
    const missingSs = ssErrors.some((x) => /ENOENT|not found|not recognized/i.test(String(x && x.message || x)));
    const missingLsof = /ENOENT|not found|not recognized|lsof is required/i.test(lsofMsg);
    if (missingSs && missingLsof) {
      throw new Error(`neither ss nor lsof is available to inspect port ${p}. ${ssMsg} ${lsofMsg}`.trim());
    }
    // if ss exists but returned no matches and lsof missing, throw clear error
    if (missingLsof && ssErrors.length === 0) {
      throw e;
    }
    if (missingLsof && ssErrors.length > 0) {
      // ss ran (or failed non-missing) but no result; if it was a real ss failure, surface it
      const ssRealFail = ssErrors.find((x) => !/ENOENT|not found|not recognized/i.test(String(x && x.message || x)) && x && x.status !== 1);
      if (ssRealFail) throw new Error(`ss failed while checking port ${p}: ${String(ssRealFail.stderr || ssRealFail.message || ssRealFail).trim()}`);
      // ss likely just no matches; lsof missing means we can't fallback - but no matches is valid
      return [];
    }
    throw e;
  }
}

async function findPortOwners(port) {
  const p = assertPort(port);
  if (process.platform === "win32") return windowsPortOwners(p);
  if (process.platform === "linux") return linuxPortOwners(p);
  if (process.platform === "darwin") return lsofPortOwners(p);
  // best effort
  return lsofPortOwners(p);
}

module.exports = { findPortOwners, parseLsofOutput, parseSsOutput };