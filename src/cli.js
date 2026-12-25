#!/usr/bin/env node
"use strict";

const { run } = require("./index");

run(process.argv.slice(2), process)
  .then((code) => {
    process.exitCode = typeof code === "number" ? code : 0;
  })
  .catch((err) => {
    const message = err && err.message ? err.message : String(err);
    console.error(`lockwatch: ${message}`);
    process.exitCode = 1;
  });
