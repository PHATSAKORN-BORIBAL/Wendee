"use strict";
// Says in plain words which rules clash. `W` are the words of one language (text.js, "why").

/** groups: what the engine named. Returns {head, points: [text], more: [text]}. */
function explain(P, groups, W) {
  const by = {}, name = Object.fromEntries(P.people.map((p) => [p.id, p.name])), tag = Object.fromEntries((P.tags || []).map((t) => [t.id, t.name])), shift = Object.fromEntries(P.shifts.map((s) => [s.id, s]));
  for (const g of groups) (by[g.kind] ||= []).push(g);
  const needs = by.need || [], days = [...new Set(needs.map((g) => g.day))].sort((a, b) => a - b), places = needs.reduce((s, g) => s + g.n, 0), tags = [...new Set(needs.map((g) => g.tag))];
  const who = (list) => { const n = [...new Set(list.map((g) => name[g.person]))]; return n.length > 6 ? W.people(n.length) : n.join(W.and); };
  const order = (l) => [...l].sort((a, b) => a.day - b.day || P.shifts.findIndex((s) => s.id === a.shift) - P.shifts.findIndex((s) => s.id === b.shift));
  const points = [], able = needs.length ? P.people.filter((p) => tags.length !== 1 || !tags[0] || (p.tags || []).includes(tags[0])) : [], group = tags.length === 1 && tags[0] ? tag[tags[0]] : null;
  const what = (g) => `${shift[g.shift].name}${g.tag ? ` (${tag[g.tag]})` : ""}`;
  let head;
  if (needs.length === 1 && groups.length === 1) { head = W.nobody(what(needs[0]), needs[0].day + 1, needs[0].n, needs[0].able); return { head, points }; }
  // Too much work for too few people?
  const kinds = Object.keys(by), limits = kinds.filter((k) => k !== "need" && k !== "rest");
  if (needs.length && limits.length === 1 && limits[0] === "max") {
    const own = by.max.reduce((s, g) => s + g.n, 0), others = able.filter((p) => !by.max.some((g) => g.person === p.id));
    head = W.tooFew(group); points.push(W.asks(places, days.length === P.days ? null : days.map((d) => d + 1), group)); points.push(W.mayDo(by.max.length, own, others.length));
    if (own < places) points.push(W.lacking(places - own - 0));
    return { head, points };
  }
  head = days.length === 1 ? W.day(days[0] + 1) : days.length && days.length <= 9 ? W.days(days.map((d) => d + 1)) : W.month;
  // One day, one kind of people: who is left?
  const length = new Set(P.shifts.map(minutes)), day = days[0];
  if (days.length === 1 && tags.length === 1 && (by.leave || []).every((g) => g.day === day) && kinds.every((k) => ["need", "leave", "rest"].includes(k))) {
    const away = new Set((by.leave || []).map((g) => g.person)), rest = able.filter((p) => !away.has(p.id) && needs.some((g) => canDo(p, shift[g.shift])));
    points.push(W.dayNeeds(day + 1, group, order(needs).map((g) => [shift[g.shift].name, g.n]), places));
    if (away.size) points.push(W.away(P.people.filter((p) => away.has(p.id)).map((p) => p.name)));
    points.push(W.leftOver(rest.map((p) => p.name), !!by.rest));
    return { head, points };
  }
  // Hours of the week: how many shifts are that?
  if (needs.length && limits.length === 1 && limits[0] === "weekHours" && length.size === 1) {
    const cap = by.weekHours.reduce((s, g) => { const p = P.people.find((q) => q.id === g.person); return s + Math.floor((((p.rules || {}).weekHours ?? P.rules.weekHours) * 60) / minutes(P.shifts[0])); }, 0);
    if (cap < places) { points.push(W.asks(places, days.length === P.days ? null : days.map((d) => d + 1), group), W.weekCap(new Set(by.weekHours.map((g) => g.person)).size, P.rules.weekHours, cap)); return { head: W.tooFew(group), points }; }
  }
  if (needs.length && needs.length <= 6) for (const g of order(needs)) points.push(W.need(what(g), g.day + 1, g.n)); else if (needs.length) points.push(W.asks(places, days.length === P.days ? null : days.map((d) => d + 1), group));
  if (by.leave) { const one = {}; for (const g of by.leave) (one[g.person] ||= []).push(g.day + 1); const list = Object.entries(one); if (list.length <= 8) for (const [p, d] of list) points.push(W.leave(name[p], d.sort((a, b) => a - b))); else points.push(W.leaves(by.leave.length, list.length)); }
  if (by.lock) for (const g of by.lock.slice(0, 8)) points.push(W.lock(name[g.person], g.day + 1, g.shift === null ? null : shift[g.shift].name));
  if (by.max) points.push(by.max.length === 1 ? W.max1(who(by.max), by.max[0].n) : W.max(who(by.max), by.max.reduce((s, g) => s + g.n, 0)));
  if (by.min) points.push(W.min(who(by.min)));
  for (const k of ["rest", "afterNight", "dayHours", "weekHours", "run", "nights", "longRun", "weekendsOff", "daysOff"]) if (by[k]) {
    const values = new Set(by[k].map((g) => { const p = P.people.find((q) => q.id === g.person); return ((p && p.rules) || {})[k] ?? P.rules[k]; }));
    points.push(W[k](who(by[k]), values.size === 1 ? [...values][0] : null));
  }
  for (const g of by.over || []) if (points.length < 14) points.push(W.over(what(g), g.day + 1, g.n));
  for (const k of ["apart", "together"]) for (const g of by[k] || []) points.push(W[k](name[g.person], name[g.other]));
  return { head, points };
}
if (typeof module !== "undefined") { const M = require("./model.js"); globalThis.minutes ??= M.minutes; globalThis.canDo ??= M.canDo; module.exports = { explain }; }
