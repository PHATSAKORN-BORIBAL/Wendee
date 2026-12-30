"use strict";
// app/check.js on rosters that are mostly wrong, for tests/test_answers.py: random days.
const { complaints } = require("../app/check.js"), { anyTeam, rng } = require("../tools/teams.js");
const [from, to] = process.argv.slice(2).map(Number);
for (let seed = from; seed < to; seed++) {
  const P = anyTeam(seed), r = rng(seed + 5), roster = {};
  for (const p of P.people) roster[p.id] = Array.from({ length: P.days }, () => { const n = r() < 0.45 ? 0 : r() < 0.93 ? 1 : 2, o = new Set(); for (let k = 0; k < n; k++) o.add(P.shifts[Math.floor(r() * P.shifts.length)].id); return [...o]; });
  console.log(JSON.stringify({ P, roster: P.people.map((p) => roster[p.id]), found: complaints(P, roster) }));
}
