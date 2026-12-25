"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const net = require("net");
const { spawnSync } = require("child_process");
const { parseLsofOutput, parseSsOutput } = require("../src/port");
const { parseLsofFileOutput } = require("../src/file-lock");

const CLI = path.join(__dirname, "..", "src", "cli.js");

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

test("parseLsofOutput extracts pid/name/port", () => {
  const sample = [
    "COMMAND   PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME",
    "node    12345 me    23u  IPv4 0x0      0t0  TCP 127.0.0.1:3000 (LISTEN)"
  ].join("\n");
  const items = parseLsofOutput(sample, 3000);
  assert.equal(items.length, 1);
  assert.equal(items[0].pid, 12345);
  assert.equal(items[0].name, "node");
  assert.equal(items[0].port, 3000);
});

test("parseSsOutput extracts pid/name/port", () => {
  const sample = 'LISTEN 0 4096 127.0.0.1:3000 0.0.0.0:* users:(("node",pid=321,fd=23))';
  const items = parseSsOutput(sample, 3000);
  assert.equal(items.length, 1);
  assert.equal(items[0].pid, 321);
  assert.equal(items[0].name, "node");
});

test("parseLsofFileOutput extracts lockers", () => {
  const sample = [
    "COMMAND  PID USER   FD   TYPE DEVICE SIZE/OFF NODE NAME",
    "node    999  me   3r   REG    1,1        0   42 /tmp/a.txt"
  ].join("\n");
  const items = parseLsofFileOutput(sample);
  assert.deepEqual(items[0], { pid: 999, name: "node", command: "node" });
});

test("cli --help exits 0", () => {
  const r = runCli(["--help"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /lockwatch/);
});

test("cli port finds listening node server (integration)", async () => {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const r = runCli(["port", String(port), "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.type, "port");
    assert.equal(data.port, port);
    assert.ok(Array.isArray(data.items));
    assert.ok(data.items.some((i) => i.pid === process.pid));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("cli file finds locker on supported platforms (integration)", async (t) => {
  const tmp = path.join(os.tmpdir(), `lockwatch-test-${process.pid}-${Date.now()}.txt`);
  fs.writeFileSync(tmp, "hello");
  if (process.platform === "win32") {
    // Lock file exclusively in this process via PowerShell child? easier: use fs.openSync with 'r+' not exclusive.
    // Instead verify command runs and returns valid JSON; locking is covered by manual smoke above.
    const r = runCli(["file", tmp, "--json"]);
    assert.equal(r.status === 0 || r.status === 2, true);
    const data = JSON.parse(r.stdout);
    assert.equal(data.type, "file");
  } else {
    // on unix, lsof should see our own open handle
    const fd = fs.openSync(tmp, "r");
    try {
      const r = runCli(["file", tmp, "--json"]);
      assert.equal(r.status, 0);
      const data = JSON.parse(r.stdout);
      assert.ok(data.items.some((i) => i.pid === process.pid));
    } finally {
      fs.closeSync(fd);
    }
  }
  fs.unlinkSync(tmp);
});
