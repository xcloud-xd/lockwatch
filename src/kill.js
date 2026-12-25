"use strict";

function killPid(pid) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`invalid pid: ${pid}`);
  process.kill(pid, "SIGTERM");
}

module.exports = { killPid };
