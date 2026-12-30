"use strict";
// Counts a finished roster by hand, without the solver and its model: every roster that the app
// shows goes through here, also after somebody has changed it. tests/test_answers.py compares this
// file with a third count in Python.

/** roster: person id -> one list of shift ids per day. Returns every broken rule and every place
 *  that has too few people: [{kind, person, day, row, short, ...}]. */
function complaints(P, roster) {
  const shifts = Object.fromEntries(P.shifts.map((s) => [s.id, s])), out = [], monday = weekday(P, 0);
  const long = (q) => shifts[q].to - shifts[q].from, dark = (q) => shifts[q].night ?? isNight(shifts[q]);
  const own = (p, d) => { if (d >= 0) return (roster[p.id] || [])[d] || []; const b = (P.before || {})[p.id] || [], q = b[b.length + d]; return q && shifts[q] ? [q] : []; };
  for (const row of P.need) for (let d = 0; d < P.days; d++) {
    const n = needOn(P, row, d), have = P.people.filter((p) => (!row.tag || (p.tags || []).includes(row.tag)) && own(p, d).includes(row.shift)).length;
    if (have < n) out.push({ kind: "need", row: row.id, shift: row.shift, tag: row.tag || null, day: d, short: n - have, n });
    if (!row.tag && (row.over || 0) >= 0 && have > n + (row.over || 0)) out.push({ kind: "over", row: row.id, shift: row.shift, day: d, n: n + (row.over || 0), have });
  }
  for (const p of P.people) {
    const R = { ...P.rules, ...(p.rules || {}) }, say = (kind, day, more) => out.push({ kind, person: p.id, day, ...more }), work = [];
    for (let d = -7; d < P.days; d++) for (const q of own(p, d)) work.push({ q, d, from: d * 1440 + shifts[q].from, to: d * 1440 + shifts[q].to });
    work.sort((a, b) => a.from - b.from || a.to - b.to);
    work.forEach((a, i) => { for (const b of work.slice(i + 1)) {
      const gap = b.from - a.to;
      if (b.d < 0 || gap >= 72 * 60) continue;
      if (gap < (R.rest || 0) * 60) say("rest", b.d, { hours: gap / 60, limit: R.rest }); else if (R.afterNight && dark(a.q) && !dark(b.q) && gap < R.afterNight * 60) say("afterNight", b.d, { hours: gap / 60, limit: R.afterNight });
    } });
    const row = { run: 0, nights: 0, longRun: 0 }, is = { run: () => true, nights: dark, longRun: (q) => long(q) >= 720 };
    let week = 0, all = 0, busy = 0;
    for (let d = -7; d < P.days; d++) {
      const day = own(p, d), minutes = day.reduce((s, q) => s + long(q), 0), c = d >= 0 ? cellOf(P, p, d) : {};
      if ((((d + monday) % 7) + 7) % 7 === 0) week = 0;
      if ((week += minutes) > (R.weekHours || Infinity) * 60 && minutes && d >= 0) say("weekHours", d, { hours: week / 60, limit: R.weekHours });
      for (const k in row) { row[k] = day.some(is[k]) ? row[k] + 1 : 0; if (R[k] && row[k] > R[k] && d >= 0) say(k, d, { have: row[k], limit: R[k] }); }
      if (d < 0) continue;
      all += day.length; busy += day.length ? 1 : 0;
      if (minutes > (R.dayHours || Infinity) * 60) say("dayHours", d, { hours: minutes / 60, limit: R.dayHours });
      if (day.some((q) => (p.not || []).includes(q))) say("not", d, { shift: day.find((q) => p.not.includes(q)) });
      if (c.leave) { if (day.length) say("leave", d); } else if (c.lock !== undefined && (c.lock === null ? day.length : !day.includes(c.lock))) say("lock", d, { shift: c.lock });
    }
    const ends = []; for (let d = 0; d + 1 < P.days; d++) if (weekday(P, d) === 5) ends.push(d);
    const freeEnds = ends.filter((d) => !own(p, d).length && !own(p, d + 1).length).length;
    if (R.weekendsOff && freeEnds < Math.min(R.weekendsOff, ends.length)) say("weekendsOff", null, { have: freeEnds, limit: Math.min(R.weekendsOff, ends.length) });
    if (p.max != null && all > p.max) say("max", null, { have: all, limit: p.max });
    if (p.min && all < p.min) say("min", null, { have: all, limit: p.min });
    if (R.daysOff && P.days - busy < R.daysOff) say("daysOff", null, { have: P.days - busy, limit: R.daysOff });
  }
  const byId = Object.fromEntries(P.people.map((p) => [p.id, p]));
  for (const kind of ["apart", "together"]) for (const [a, b] of P.rules[kind] || []) if (byId[a] && byId[b]) for (let d = 0; d < P.days; d++) {
    const x = own(byId[a], d), y = own(byId[b], d);
    if (kind === "apart" ? x.some((q) => y.includes(q)) : x.some((q) => !y.includes(q))) out.push({ kind, person: a, other: b, day: d });
  }
  return out;
}
if (typeof module !== "undefined") { const M = require("./model.js"); globalThis.weekday ??= M.weekday; globalThis.isNight ??= M.isNight; globalThis.needOn ??= M.needOn; globalThis.cellOf ??= M.cellOf; module.exports = { complaints }; }
