"use strict";
// Plans one made-up ward and writes the same question for tools/compare.py. usage: export.js SIZE SEED MS OUT
const fs = require("fs"), { M, engine } = require("./engine.js"), { ward, rng } = require("./teams.js");
const [size, seed, ms] = process.argv.slice(2, 5).map(Number), P = ward(seed, size, { tight: 0.95 }), B = M.build(P);
let first = null; const t = performance.now(), r = engine().make(P, ms, () => { first ??= (performance.now() - t) / 1000; }, rng(seed)), seconds = (performance.now() - t) / 1000;
// The counting ahead helps only this solver; the rules themselves are what is compared.
const rules = B.rules.filter((_, i) => i < B.helped[0] || i >= B.helped[1]);
fs.writeFileSync(process.argv[5], JSON.stringify({ own: { first, cost: r.cost ?? null, low: r.low ?? 0, seconds }, nvars: B.nvars, rules, on: B.groups.map((g) => g.on), costs: B.costs.map((k) => [k.v, k.cost]) }));
