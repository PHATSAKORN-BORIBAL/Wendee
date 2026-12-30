"use strict";
// Measures the engine on made-up teams and writes results/measured.json. About 25 minutes.
// usage: node tools/measure.js [seeds per size] [never]   (never: only the impossible months again)
const fs = require("fs"), path = require("path"), os = require("os");
const { M, engine } = require("./engine.js"), { ward, rng } = require("./teams.js"), { complaints } = require("../app/check.js");
const SEEDS = Number(process.argv[2] || 5), file = path.join(__dirname, "../results/measured.json"), only = process.argv[3] === "never", out = only ? { ...JSON.parse(fs.readFileSync(file)), never: [], smallest: [] } : { machine: `${os.cpus()[0].model}, 1 of ${os.cpus().length} cores, Node ${process.version}`, plan: [], never: [], repair: [], smallest: [] };
const asked = (P) => P.need.filter((r) => !r.tag).reduce((q, r) => { for (let d = 0; d < P.days; d++) q += M.needOn(P, r, d); return q; }, 0);
const count = (P, grid, but) => complaints(P, Object.fromEntries(P.people.map((p, i) => [p.id, grid[i].map((c) => (c === null ? [] : [c].flat()).map((k) => P.shifts[k].id))]))).filter((c) => c.kind !== but).length;
const timed = (f) => { const t = performance.now(), r = f(); return [r, (performance.now() - t) / 1000]; };
const spread = (P, grid, take) => { const n = grid.map((row) => row.reduce((q, c, d) => q + (c !== null && take(c, d) ? 1 : 0), 0)); return Math.max(...n) - Math.min(...n); };
for (const size of only ? [] : [10, 15, 20, 30, 40, 60]) for (let seed = 1; seed <= SEEDS; seed++) {
  const P = ward(seed, size, { tight: 0.95 }), E = engine(); let first = null; const t0 = performance.now(), after = {};
  const [r, s] = timed(() => E.make(P, 20000, ({ cost }) => { const t = (performance.now() - t0) / 1000; first ??= t; for (const k of [1, 3, 10, 20]) if (t <= k) after[k] = cost; }, rng(seed)));
  const row = { size, seed, state: r.state, first, after, cost: r.cost, low: r.low, proven: r.proven, seconds: s, wrong: r.grid ? count(P, r.grid) : null, ...(r.grid ? { all: spread(P, r.grid, () => true), night: spread(P, r.grid, (c) => c === 2), free: spread(P, r.grid, (c, d) => M.freeDay(P, d)) } : {}) };
  out.plan.push(row); console.log(JSON.stringify(row));
  if (r.grid) for (const days of [1, 3]) {
    const d = 10, i = r.grid.findIndex((q) => q[d] !== null), Q = JSON.parse(JSON.stringify(P)); for (let e = d; e < d + days; e++) Q.cells[`${P.people[i].id}:${e}`] = { leave: true };
    const own = r.grid[i].slice(d, d + days).filter((c) => c !== null).length, [w, t] = timed(() => E.repair(Q, r.grid, d, 9000, rng(seed))), line = { size, seed, days, own, others: w.changes - own, proven: !!w.proven, checked: !!w.checked, seconds: t, wrong: w.grid ? count(Q, w.grid, "need") : null, gaps: w.gaps ? w.gaps.length : null };
    out.repair.push(line); console.log(JSON.stringify(line));
  }
}
for (const size of [8, 15, 25, 40, 60]) for (const tight of [1.12, 1.3]) for (let seed = 1; seed <= SEEDS; seed++) {
  const P = ward(seed, size, { tight, leaves: 2 }), E = engine(), [r, s] = timed(() => E.make(P, 9000, () => {}, rng(seed)));
  const row = { size, tight, seed, people: size, shifts: asked(P), state: r.state, seconds: s, ...(r.why ? { rules: r.why.groups.length, kinds: [...new Set(r.why.groups.map((g) => g.kind))], steps: r.why.proof.steps, checked: r.why.proof.ok } : {}) };
  if (r.why) { const [w, t] = timed(() => E.wayOut(P, "people", 9000, rng(seed))); row.more = w.cost; row.moreProven = w.proven; row.moreChecked = w.checked; row.moreSeconds = t; }
  out.never.push(row); console.log(JSON.stringify(row));
}
for (const size of [10, 20, 40]) { const P = ward(1, size, { tight: 1 }), [r, s] = timed(() => engine().smallest(P, 20000)); out.smallest.push({ size, ...r, seconds: s }); console.log(JSON.stringify(out.smallest.at(-1))); }
fs.mkdirSync(path.join(__dirname, "../results"), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 1));
