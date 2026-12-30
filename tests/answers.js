"use strict";
// Prints the app's answers for made-up teams, one JSON line each, for tests/test_answers.py.
const { M, engine } = require("../tools/engine.js"), { anyTeam, rng } = require("../tools/teams.js");
const [from, to] = process.argv.slice(2).map(Number), E = engine();
const ids = (P, g) => g && g.map((row) => row.map((c) => (c === null ? [] : [c].flat()).map((k) => P.shifts[k].id)));
for (let seed = from; seed < to; seed++) {
  const P = anyTeam(seed), out = { P }, B = M.build(P), end = () => E.clock() + 5000;
  E.load(B); E.s.w_wander(seed & 1);
  const r = E.solveUntil(E.allOn(B), end());
  out.possible = r; if (r === 1) out.first = ids(P, E.grid(B, E.values(B), P.days));
  out.sum = E.bound(M.build(P, { goal: "" }), end()).value > 0;
  if (r === 0) {
    const w = E.why(P, end(), rng(seed));
    out.why = { groups: w.groups, sharp: w.sharp, ok: w.proof.ok, steps: w.proof.steps };
    out.ways = Object.fromEntries(["need", "max", "leave", "people"].map((k) => { const q = E.wayOut(P, k, 4000, rng(seed)); return [k, { state: q.state, cost: q.cost, proven: q.proven, low: q.low, grid: ids(P, q.grid) }]; }));
  } else {
    const m = E.make(P, 300, () => {}, rng(seed)); out.nice = m.grid ? ids(P, m.grid) : null; out.cost = m.cost; out.low = m.low;
    const i = !m.grid ? -1 : m.grid.findIndex((row) => row.some((c, d) => d >= 3 && c !== null));
    if (i >= 0) { const d = m.grid[i].findIndex((c, q) => q >= 3 && c !== null), Q = JSON.parse(JSON.stringify(P)); Q.cells[`${P.people[i].id}:${d}`] = { leave: true }; const f = E.repair(Q, m.grid, d, 4000, rng(seed)); out.sick = { person: P.people[i].id, day: d, state: f.state, changes: f.changes, gaps: f.gaps && f.gaps.length, proven: f.proven, grid: ids(P, f.grid) }; }
  }
  console.log(JSON.stringify(out));
}
