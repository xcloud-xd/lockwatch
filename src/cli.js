#!/usr/bin/env node
"use strict";

const { run } = require("./index");

run(process.argv.slice(2), process).catch((err) => {
  const message = err && err.message ? err.message : String(err);
  console.error(`lockwatch: ${message}`);
  process.exit(1);
});
