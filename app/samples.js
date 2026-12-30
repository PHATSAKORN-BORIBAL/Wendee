"use strict";
// Starting points: kinds of workplaces with usual shifts and rules, and two made-up teams.

const KINDS = {
  // Rest, hours per day and week, and 12-hour shifts in a row: announcement of the Thai Nursing
  // Council of 2026, postponed to 16 March 2027 (docs/RULES.md has the sources). Days in a row: the weekly day off of the labour law.
  // The rest are customs that a team can change.
  ward: {
    shifts: [["m", "ช", "เช้า", "M", "Morning", 8, 16], ["e", "บ", "บ่าย", "E", "Evening", 16, 24], ["n", "ด", "ดึก", "N", "Night", 0, 8]],
    rules: { rest: 11, dayHours: 12, weekHours: 52, run: 6, nights: 3, longRun: 3, weekendsOff: 1 }, max: 22, need: { m: [5, 3], e: [3, 3], n: [3, 3] }, tag: ["หัวหน้าเวร", "Shift leader"], tagNeed: { m: 1, e: 1, n: 1 }, size: 16,
  },
  shop: {
    shifts: [["a", "ป", "เปิดร้าน", "O", "Opening", 9, 17], ["c", "ค", "ปิดร้าน", "C", "Closing", 14, 22]],
    rules: { rest: 11, dayHours: 8, weekHours: 48, run: 6, weekendsOff: null }, max: 26, need: { a: [2, 3], c: [2, 3] }, tag: ["ผู้ดูแลร้าน", "Supervisor"], tagNeed: { a: 1, c: 1 }, size: 8,
  },
  guard: {
    shifts: [["d", "ก", "กลางวัน", "D", "Day", 7, 19], ["n", "ค", "กลางคืน", "N", "Night", 19, 31]],
    rules: { rest: 11, dayHours: 12, weekHours: 72, run: 6, afterNight: 24 }, max: 26, need: { d: [3, 3], n: [3, 3] }, tag: ["หัวหน้าชุด", "Team leader"], tagNeed: { d: 1, n: 1 }, size: 9,
  },
};
const NICK = "แก้ว นุ่น ฝน มุก ปอ หญิง ต้น ใบเฟิร์น อ้อม บีม จอย ก้อย ส้ม แนน ปลา กิ๊ฟ เมย์ โอ๊ต".split(" "), NICK_EN = "Ann Ben Cara Dan Eve Finn Gail Hugo Iris Jack Kate Leo Maya Nick Olga Paul Rose Sam".split(" ");

/** A team of one kind; `names` or made-up ones. */
function newTeam(kind, lang, names) {
  const K = KINDS[kind], th = lang === "th", sample = !names, list = names || (th ? NICK : NICK_EN).slice(0, K.size);
  const people = list.map((name, i) => ({ id: `p${i + 1}`, name, tags: sample && i < Math.ceil(list.length * 0.45) ? ["t1"] : [], not: [], max: K.max, min: null, share: 100 }));
  const row = (id, shift, week, end, more) => ({ id, shift, over: 0, n: [week, week, week, week, week, end, end, end], ...more }), use = K.shifts.map((s) => s[0]);
  // Without knowing who is who, nobody is a leader yet, and the amounts fit the number of people.
  const scale = sample ? 1 : Math.min(1, list.length / K.size), amount = (n) => Math.max(1, Math.round(n * scale));
  return {
    name: "", sample, kind, shifts: K.shifts.map(([id, st, nt, se, ne, a, b]) => ({ id, short: th ? st : se, name: th ? nt : ne, from: a * 60, to: b * 60 })), tags: [{ id: "t1", name: K.tag[th ? 0 : 1] }], people,
    need: [...use.map((q) => row(`n${q}`, q, amount(K.need[q][0]), amount(K.need[q][1]))), ...(sample ? use.map((q) => row(`t${q}`, q, K.tagNeed[q], K.tagNeed[q], { tag: "t1" })) : [])],
    rules: { rest: null, dayHours: null, weekHours: null, run: null, nights: null, longRun: null, weekendsOff: null, daysOff: null, afterNight: null, ...K.rules, apart: [], together: [] }, fair: { all: true, night: true, free: true },
  };
}
/** Leave, wishes and holidays for a made-up month. `hard`: more people away than the team can bear. */
function sampleMonth(team, hard) {
  const cells = {}, id = (i) => team.people[i % team.people.length].id, off = (i, d, n) => { for (let k = 0; k < n; k++) cells[`${id(i)}:${d + k}`] = { leave: true }; }, wish = (i, d, what) => (cells[`${id(i)}:${d}`] ||= { wish: what });
  off(2, 10, 3); off(7, 20, 2); off(11, 4, 1);
  wish(1, 13, null); wish(4, 13, null); wish(5, 23, null); wish(9, 8, "m"); wish(12, 16, null); wish(0, 27, null); wish(3, 5, null); wish(14, 29, null);
  if (hard) { off(0, 11, 5); off(1, 12, 4); off(3, 11, 4); off(4, 12, 3); off(5, 11, 5); off(6, 13, 2); }
  return { cells, special: {}, holidays: [0], more: {} };
}
if (typeof module !== "undefined") module.exports = { KINDS, newTeam, sampleMonth };
