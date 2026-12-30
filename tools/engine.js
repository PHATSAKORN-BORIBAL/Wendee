"use strict";
// The engine outside the browser, for tests and measurements.
const fs = require("fs"), path = require("path"), M = require("../app/model.js"), { makeEngine } = require("../app/engine.js");
const wasm = Object.fromEntries(["solver", "checker", "bound"].map((n) => [n, new WebAssembly.Module(fs.readFileSync(path.join(__dirname, "../build", `${n}.wasm`)))]));
module.exports = { M, engine: () => makeEngine(wasm, M) };
