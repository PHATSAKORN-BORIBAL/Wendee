"use strict";
// Made-up teams for tests and measurements.
const shift = { m: { id: "m", short: "ช", name: "เช้า", from: 480, to: 960 }, e: { id: "e", short: "บ", name: "บ่าย", from: 960, to: 1440 }, n: { id: "n", short: "ด", name: "ดึก", from: 0, to: 480 },
  D: { id: "D", short: "D", name: "กลางวัน 12 ชม.", from: 480, to: 1200 }, N: { id: "N", short: "N", name: "กลางคืน 12 ชม.", from: 1200, to: 1920 } };
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }
/** A hospital ward: `size` nurses, three shifts, the 2026 rules of the Nursing Council. */
function ward(seed, size, { tight = 1, days = 31, wishes = 1.5, leaves = 1.2 } = {}) {
  const r = rng(seed), people = Array.from({ length: size }, (_, i) => ({ id: `p${i}`, name: `คนที่ ${i + 1}`, tags: i < Math.ceil(size * 0.45) ? ["lead"] : [], max: 22 }));
  const perDay = size * 20.5 / days * tight, m = Math.max(1, Math.round(perDay * 0.42)), e = Math.max(1, Math.round(perDay * 0.3)), n = Math.max(1, Math.round(perDay * 0.28));
  const row = (id, s, w, f, tag, over) => ({ id, shift: s, tag, over, n: [w, w, w, w, w, f, f, f] }), cells = {};
  const P = { v: 1, name: `ward ${seed}`, start: "2027-01-01", days, shifts: [shift.m, shift.e, shift.n], tags: [{ id: "lead", name: "หัวหน้าเวร" }], people,
    need: [row("m", "m", m, Math.max(1, m - 1)), row("e", "e", e, e), row("n", "n", n, n), row("ml", "m", 1, 1, "lead"), row("el", "e", 1, 1, "lead"), row("nl", "n", 1, 1, "lead")],
    holidays: [0], rules: { rest: 11, dayHours: 12, weekHours: 52, run: 6, nights: 3, longRun: 3, weekendsOff: 1 }, cells, before: {} };
  for (const p of people) {
    for (let k = Math.floor(r() * 2 * leaves + 0.5); k > 0; k--) { const d = Math.floor(r() * days), len = 1 + Math.floor(r() * 3); for (let j = d; j < Math.min(days, d + len); j++) cells[`${p.id}:${j}`] = { leave: true }; }
    for (let k = Math.floor(r() * 2 * wishes + 0.5); k > 0; k--) { const d = Math.floor(r() * days); cells[`${p.id}:${d}`] ||= { wish: r() < 0.7 ? null : ["m", "e", "n"][Math.floor(r() * 3)] }; }
    P.before[p.id] = Array.from({ length: 7 }, (_, d) => (r() < 0.62 && d % 7 !== 3 ? "m" : null));
  }
  return P;
}
/** Any small team at all, with rules that the wards above do not use, to look for mistakes. */
function anyTeam(seed) {
  const r = rng(seed * 7919 + 13), int = (a, b) => a + Math.floor(r() * (b - a + 1)), maybe = (p, v) => (r() < p ? v : undefined);
  const extra = [{ id: "s", short: "ส", name: "สั้น", from: 600, to: 840 }, { id: "k", short: "ก", name: "ค่ำ", from: 1020, to: 1320 }];
  const sets = [[shift.m, shift.e, shift.n], [shift.D, shift.N], [shift.m, shift.N], [shift.m, extra[0], extra[1]], [shift.m, shift.e], [shift.m, shift.e, shift.n, shift.D, shift.N]];
  const shifts = sets[int(0, sets.length - 1)], days = int(7, 16), size = int(3, 8), tags = [{ id: "a", name: "ก" }, { id: "b", name: "ข" }];
  const people = Array.from({ length: size }, (_, i) => { const p = { id: `p${i}`, name: `คนที่ ${i + 1}`, tags: tags.filter(() => r() < 0.5).map((t) => t.id), not: shifts.filter(() => r() < 0.1).map((s) => s.id) }; if (r() < 0.6) p.max = int(3, days - 2); if (r() < 0.15) p.min = int(1, 4); if (r() < 0.15) p.rules = { run: int(3, 7) }; return p; });
  const need = shifts.map((s) => { const w = int(0, Math.max(1, Math.round(size * 0.7 / shifts.length))); return { id: s.id, shift: s.id, over: r() < 0.3 ? undefined : int(-1, 2), n: Array.from({ length: 8 }, () => Math.max(0, w + int(-1, 0))) }; });
  if (r() < 0.6) { const s = shifts[int(0, shifts.length - 1)]; need.push({ id: "t", shift: s.id, tag: "a", n: [1, 1, 1, 1, 1, 1, 1, 0] }); }
  const start = `2027-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`, cells = {}, before = {}, special = {};
  for (const p of people) {
    for (let k = int(0, 3); k > 0; k--) cells[`${p.id}:${int(0, days - 1)}`] = r() < 0.6 ? { leave: true } : r() < 0.5 ? { lock: null } : { lock: shifts.filter((s) => !p.not.includes(s.id)).map((s) => s.id)[0] ?? null };
    if (r() < 0.6) before[p.id] = Array.from({ length: 7 }, () => (r() < 0.5 ? shifts[int(0, shifts.length - 1)].id : null));
  }
  if (r() < 0.3) special[`${shifts[0].id}:${int(0, days - 1)}`] = int(0, 2);
  const pair = () => { const a = int(0, size - 1); return [`p${a}`, `p${(a + int(1, size - 1)) % size}`]; };
  const rules = { rest: [8, 10, 11, 12][int(0, 3)], dayHours: [8, 12, 12, 16][int(0, 3)] , weekHours: maybe(0.7, [40, 48, 52][int(0, 2)]), run: maybe(0.8, int(3, 7)), nights: maybe(0.6, int(1, 4)), longRun: maybe(0.6, int(2, 4)), weekendsOff: maybe(0.4, 1), daysOff: maybe(0.4, int(1, 4)), afterNight: maybe(0.3, [24, 32, 48][int(0, 2)]), apart: r() < 0.3 ? [pair()] : [], together: r() < 0.12 ? [pair()] : [] };
  if (rules.dayHours === 8 && shifts.some((s) => s.to - s.from > 480)) rules.dayHours = 12;
  const past = r() < 0.4 ? Object.fromEntries(people.filter(() => r() < 0.8).map((p) => [p.id, { all: int(5, 12), night: int(0, 5), free: int(0, 5) }])) : {};
  return { v: 1, past, name: `team ${seed}`, start, days, shifts, tags, people, need, special, holidays: r() < 0.5 ? [int(0, days - 1)] : [], rules, cells, before };
}
module.exports = { ward, anyTeam, rng, shift };
