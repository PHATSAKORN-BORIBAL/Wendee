"use strict";
// The page: keeps the team and its months, draws the roster, asks the worker.

const $ = (id) => document.getElementById(id), KEY = "wendee";
function el(tag, props = {}, ...kids) { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (v === undefined) continue; else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false)); return e; }
/** Replaces what is in `box`; leaves out nothings. */
const fill = (box, ...kids) => box.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
const copyOf = (x) => JSON.parse(JSON.stringify(x));

// ---- What is kept --------------------------------------------------------------------------
/** team: people, shifts, needs, rules. months: "2027-01" -> what was entered and planned. */
let S = null, T = TEXT.th, lang = "th", undoList = [];
const monthKey = (y, m) => `${y}-${String(m).padStart(2, "0")}`, keyParts = (k) => k.split("-").map(Number);
const step = (k, n) => { const [y, m] = keyParts(k), t = y * 12 + m - 1 + n; return monthKey(Math.floor(t / 12), t % 12 + 1); };
const daysIn = (k) => { const [y, m] = keyParts(k); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
const emptyMonth = () => ({ cells: {}, special: {}, outside: {}, holidays: [], more: {}, roster: null });
const month = (k = S.at) => (S.months[k] ||= emptyMonth());

let keepTimer = 0;
function keep() { clearTimeout(keepTimer); keepTimer = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...S, lang })); } catch { /* private window: works without */ } }, 250); }
/** Before every change by hand. */
function snapshot() { halt(); undoList.push(JSON.stringify(S)); if (undoList.length > 20) undoList.shift(); $("undo").hidden = false; }
$("undo").onclick = () => { halt(); S = JSON.parse(undoList.pop()); $("undo").hidden = !undoList.length; marks = new Set(); news = null; keep(); drawAll(); };

/** The month before, if it was planned here, tells how the last days were worked. */
function lastDays(k = S.at) {
  const old = S.months[step(k, -1)], n = daysIn(step(k, -1)), typed = month(k).before || {}, out = {};
  for (const p of S.team.people) { const r = old && old.roster && old.roster[p.id]; out[p.id] = r ? Array.from({ length: 7 }, (_, i) => r[n - 7 + i][0] ?? null) : typed[p.id] || Array(7).fill(null); }
  return out;
}
/** Shifts, nights and weekend shifts of up to three months before. */
function pastShare(k = S.at) {
  const out = {};
  for (let n = 1; n <= 3; n++) { const q = step(k, -n), m = S.months[q]; if (m && m.roster) for (const [p, c] of Object.entries(counts(problem(q, true), m.roster))) { const o = (out[p] ||= { all: 0, night: 0, free: 0 }); o.all += c.all; o.night += c.night; o.free += c.free; } }
  return out;
}
/** What the engine and the check work on. */
function problem(k = S.at, plain = false) {
  const m = month(k), t = S.team, days = daysIn(k), special = {};
  const P = { v: 1, ...t, start: `${k}-01`, days, cells: m.cells, holidays: m.holidays, before: {}, people: t.people.map((p) => ({ ...p, max: p.max == null ? null : p.max + (m.more[p.id] || 0) })) };
  P.special = m.special;
  if (plain) return P;
  for (const row of t.need) for (let d = 0; d < days; d++) { const o = m.outside[`${row.id}:${d}`]; if (o || m.special[`${row.id}:${d}`] !== undefined) special[`${row.id}:${d}`] = Math.max(0, needOn(P, row, d) - (o || 0)); }
  P.special = special; P.before = lastDays(k); P.past = pastShare(k);
  return P;
}
const nightShift = (s) => s.night ?? isNight(s);
function counts(P, roster) {
  const by = Object.fromEntries(P.shifts.map((s) => [s.id, s])), out = {};
  for (const p of P.people) { const c = out[p.id] = { all: 0, night: 0, free: 0, hours: 0 }; (roster[p.id] || []).forEach((day, d) => day.forEach((q) => { const s = by[q]; if (!s) return; c.all++; c.hours += minutes(s) / 60; if (nightShift(s)) c.night++; if (freeDay(P, d)) c.free++; })); }
  return out;
}
const toGrid = (roster) => { const at = Object.fromEntries(S.team.shifts.map((s, i) => [s.id, i])), D = daysIn(S.at); return S.team.people.map((p) => Array.from({ length: D }, (_, d) => { const q = ((roster[p.id] || [])[d] || []).map((x) => at[x]).filter((x) => x !== undefined); return q.length > 1 ? q : q.length ? q[0] : null; })); };
const fromGrid = (P, grid) => Object.fromEntries(P.people.map((p, i) => [p.id, grid[i].map((c) => (c === null ? [] : [c].flat()).map((k) => P.shifts[k].id))]));

// ---- The worker ----------------------------------------------------------------------------
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
let modules = null, worker = null, job = null, jobs = 0;
async function ready() { return modules ||= Promise.all(Object.entries(DATA.wasm).map(async ([n, b]) => [n, await WebAssembly.compile(bytes(b))])).then(Object.fromEntries); }
function startWorker() {
  const code = `${$("logic").textContent}\nlet run = null; onmessage = (e) => { if (e.data.modules) run = serve(e.data.modules, (m) => postMessage(m)); else run(e.data); };`;
  const w = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  w.onmessage = (e) => hear(e.data);
  w.onerror = (e) => { e.preventDefault(); if (job) { const j = job; stopJob(); j.fail("crash"); } };
  return w;
}
const hear = (m) => { if (!job || m.id !== job.id) return; if (m.error) { const j = job; stopJob(); j.fail(m.error); } else if ("done" in m) { const j = job; job = null; j.end(m.done); } else job.step(m); };
/** One question at a time. step(message) while it works; resolves with the answer or null if stopped. */
async function ask(question, onStep = () => {}) {
  stopJob();
  const id = ++jobs, mods = await ready();
  if (id !== jobs) return null;
  return new Promise((resolve) => {
    job = { id, step: onStep, end: resolve, stop: () => resolve(null), fail: (why) => { console.warn(why); toast(T.crash); resolve(null); } };
    try { if (!worker) { worker = startWorker(); worker.postMessage({ modules: mods }); } worker.postMessage({ id, ...question }); }
    catch { worker = null; setTimeout(() => serve(mods, hear)({ id, ...question }), 50); }      // no workers here: the page waits
  });
}
function stopJob() { jobs++; if (!job) return; const j = job; job = null; if (worker) { worker.terminate(); worker = null; } j.stop(); }

// ---- Planning ------------------------------------------------------------------------------
let draft = null, news = null, marks = new Set(), busy = false, turn = 0;
/** Gives up what is being calculated: a roster that is just being made is kept as it is now, and
 *  an answer that still comes is ignored. */
function halt() { if (busy && draft) month().roster = fromGrid(draft.P, draft.grid); turn++; stopJob(); setBusy(false); draft = null; }
const setBusy = (on, stoppable = false) => { busy = on; $("make").hidden = on; $("stop").hidden = !on; $("stop").textContent = stoppable ? T.stop : T.cancel; document.body.classList.toggle("busy", on); };
async function plan(ms = 9000, like = null) {
  halt();
  const P = problem(), t0 = Date.now(), mine = turn;
  marks = new Set(); draft = null; news = { kind: "work", text: T.working }; setBusy(true); drawNews();
  const r = await ask({ task: "make", P, ms, like }, ({ step: s }) => {
    draft = { P, grid: s.grid }; news = { kind: "work", text: T.workingFound }; setBusy(true, true); paint(); drawNews();
  });
  if (mine !== turn) return;
  setBusy(false);
  const grid = r ? r.grid : draft && draft.grid;
  draft = null;
  if (grid) {
    month().roster = fromGrid(P, grid);
    news = { kind: "good", proven: r && r.proven, checked: r && r.checked }; keep();
  } else if (!r) news = null;
  else if (r.state === "impossible" && r.why && r.why.groups.length) { news = { kind: "never", why: r.why, ways: [], P }; month().roster = null; keep(); paint(); drawNews(); showNews(); findWays(P, news); return; }
  else news = { kind: "unknown", seconds: Math.round((Date.now() - t0) / 1000), ms };
  paint(); drawNews();
}
async function findWays(P, mine) {
  const kinds = ["people", "need", ...(P.people.some((p) => p.max != null) ? ["max"] : []), ...(Object.values(P.cells).some((c) => c.leave) ? ["leave"] : []), ...(Object.values(P.cells).some((c) => !c.leave && c.lock !== undefined) ? ["lock"] : [])];
  mine.wait = true; drawNews();
  await ask({ task: "ways", P, kinds, ms: 9000 }, ({ way }) => { mine.ways.push(way); if (news === mine) drawNews(); });
  mine.wait = false; if (news === mine) drawNews();
}
/** Makes the roster obey the rules again with the fewest changes. */
async function mend(from, own = null) {
  halt();
  const old = copyOf(month().roster), P = problem(), mine = turn;
  marks = new Set(); news = { kind: "work", text: T.workingFix }; setBusy(true); drawNews();
  const r = await ask({ task: "repair", P, old: toGrid(old), from, ms: 9000 });
  if (mine !== turn) return;
  setBusy(false);
  if (!r) { news = null; paint(); drawNews(); return; }
  if (r.state !== "done") { news = { kind: "text", text: T.noFix }; paint(); drawNews(); return; }
  month().roster = fromGrid(P, r.grid);
  const gaps = complaints(P, month().roster).filter((c) => c.kind === "need"), empty = places(P, month().roster);
  for (const c of gaps) month().outside[`${c.row}:${c.day}`] = (month().outside[`${c.row}:${c.day}`] || 0) + c.short;
  const list = [], who = new Set();
  for (const p of P.people) for (let d = 0; d < P.days; d++) { const a = (old[p.id] || [])[d] || [], b = month().roster[p.id][d]; if (a.join() === b.join()) continue; marks.add(`${p.id}:${d}`); if (own && own.has(`${p.id}:${d}`)) continue; who.add(p.name); list.push([p.name, d + 1, dayText(a), dayText(b)]); }
  news = { kind: "fixed", list, who: who.size, proven: r.proven, checked: r.checked, gaps: empty.map(placeName) };
  keep(); paint(); drawNews(); showNews();
}
const dayText = (ids) => ids.length ? ids.map((q) => (S.team.shifts.find((s) => s.id === q) || {}).name).join("+") : T.cell.none;
const showNews = () => { const b = $("news").getBoundingClientRect(); if (b.top < 0 || b.top > innerHeight - 160) $("news").scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
$("make").onclick = () => { snapshot(); plan(); };
$("stop").onclick = () => stopJob();
const today = () => { const n = new Date(), k = monthKey(n.getFullYear(), n.getMonth() + 1); return k === S.at ? n.getDate() - 1 : k > S.at ? daysIn(S.at) : 0; };
const firstOpen = () => Math.min(today(), daysIn(S.at) - 1);

// ---- News above the roster -----------------------------------------------------------------
function drawNews() {
  const box = $("news"), P = problem(), m = month();
  let n = news;
  box.className = "";
  if (n && n.kind === "work") { box.className = "work"; fill(box, el("p", {}, el("span", { className: "dots", ariaHidden: "true" }, el("i"), el("i"), el("i")), n.text)); return; }
  if (n && n.kind === "never") return drawNever(n);
  if (n && n.kind === "unknown") { box.className = "bad"; fill(box, el("p", {}, T.unknown(n.seconds)), el("p", { className: "row" }, el("button", { onclick: () => plan(n.ms * 4) }, T.longer))); return; }
  if (n && n.kind === "text") { box.className = "bad"; fill(box, el("p", {}, n.text)); return; }
  if (!m.roster) { fill(box, el("p", {}, T.empty)); return; }
  const wrong = complaints(P, m.roster);
  if (wrong.length) {
    const names = Object.fromEntries(P.people.map((p) => [p.id, p.name]));
    const text = (c) => T.bad[c.kind](c, c.row ? rowName(P.need.find((r) => r.id === c.row)) : names[c.person], names[c.other]);
    box.className = "bad";
    fill(box, el("p", {}, el("b", {}, T.broken(wrong.length))), el("ul", {}, wrong.slice(0, 6).map((c) => el("li", {}, text(c))), wrong.length > 6 ? el("li", {}, T.brokenMore(wrong.length - 6)) : null), el("p", { className: "row" }, el("button", { className: "main", onclick: () => { snapshot(); mend(firstOpen()); } }, T.fixIt)));
    return;
  }
  if (n && n.kind === "fixed") {
    const say = n.list.map(([p, d, a, b]) => `${p} ${T.date(d, weekday(P, d - 1))}: ${a} → ${b}`);
    box.className = "good";
    fill(box, el("p", {}, el("b", {}, T.fixed(n.list.length, n.who, "").replace(/: $/, ""))), say.length ? el("ul", {}, say.slice(0, 12).map((t) => el("li", {}, t)), say.length > 12 ? el("li", {}, T.brokenMore(say.length - 12)) : null) : null, n.gaps.length ? el("p", { className: "warn" }, `${T.gapsLeft(n.gaps.length)}: ${n.gaps.join(", ")}`) : null, n.proven ? el("p", {}, n.checked ? badge(T.fewest) : T.fewestSays) : null, say.length ? el("p", { className: "row" }, el("button", { onclick: () => copyText(`${T.exports.title} ${monthName()}\n${say.join("\n")}`) }, T.copyChange)) : null);
    return;
  }
  const c = Object.values(counts(P, m.roster)), whole = P.people.map((p, i) => [p, c[i]]).filter(([p]) => (p.share ?? 100) === 100 && !(p.not || []).length).map((q) => q[1]), wide = (k) => whole.length ? Math.max(...whole.map((q) => q[k])) - Math.min(...whole.map((q) => q[k])) : 0;
  let asked = 0, given = 0;
  for (const p of P.people) for (let d = 0; d < P.days; d++) { const q = cellOf(P, p, d); if (q.wish !== undefined && !q.leave && q.lock === undefined) { asked++; if (granted(m.roster, p, d, q.wish)) given++; } }
  const outside = Object.keys(m.outside).length ? places(problem(S.at, true), m.roster).length : 0;
  box.className = "good";
  fill(box, el("p", { className: "facts" }, el("b", {}, T.good), ...[...T.spread(wide("all"), P.shifts.some(nightShift) ? wide("night") : null, wide("free")), asked ? T.wishes(given, asked) : null].filter(Boolean).map((t) => el("span", {}, t))), outside ? el("p", { className: "warn" }, T.gapsLeft(outside)) : null, n && n.kind === "good" ? el("p", { className: "row" }, n.proven ? n.checked ? badge(T.best) : T.bestSays : el("button", { onclick: () => plan(25000, toGrid(m.roster)) }, T.better)) : null);
}
const badge = (text) => el("span", { className: "badge" }, tick(), text);
function tick() { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); const p = document.createElementNS(s.namespaceURI, "path"); p.setAttribute("d", "M5 13l5 5L19 7"); s.append(p); return s; }
const granted = (roster, p, d, w) => { const q = (roster[p.id] || [])[d] || []; return w === null ? !q.length : q.includes(w); };
const rowName = (row) => { const s = S.team.shifts.find((q) => q.id === row.shift), t = row.tag && S.team.tags.find((q) => q.id === row.tag); return `${s ? s.name : "?"}${t ? ` (${t.name})` : ""}`; };

function drawNever(n) {
  const P = n.P, said = explain(P, n.why.groups, T.why), name = Object.fromEntries(P.people.map((p) => [p.id, p.name])), ways = n.ways;
  $("news").className = "never";
  const doable = ways.filter((w) => w.state === "done"), not = ways.filter((w) => w.state === "impossible" && T.noWay[w.kind]);
  const line = (w) => {
    const n = w.kind === "need" ? places(P, fromGrid(P, w.grid)).length : w.cost;
    const title = w.kind === "rule" ? T.way.rule(T.rules[w.rule][0], w.from, w.to) : T.way[w.kind](n);
    return el("li", {}, el("div", {}, el("b", {}, title), wayText(P, w, name) ? el("p", {}, wayText(P, w, name)) : null, w.kind === "rule" ? null : w.checked ? el("p", {}, badge(T.least)) : el("p", { className: "small" }, w.proven ? T.solverSays : T.atLeast(w.low))), el("button", { onclick: () => take(P, w) }, T.use));
  };
  fill($("news"),
    el("h3", {}, T.impossible), el("p", { className: "why" }, said.head), el("ul", {}, said.points.map((t) => el("li", {}, t))), el("p", {}, n.why.proof.ok ? badge(T.proven(n.why.proof.steps)) : el("span", { className: "warn" }, T.notProven)),
    el("h3", {}, T.ways), el("ul", { className: "ways" }, doable.map(line)), n.wait ? el("p", { className: "small" }, el("span", { className: "dots", ariaHidden: "true" }, el("i"), el("i"), el("i")), T.wayWait) : null, not.length ? el("p", { className: "small" }, not.map((w) => T.noWay[w.kind]).join("  ")) : null);
}
/** The places that somebody from outside must fill: one entry per person, with the role if that is missing too. */
function places(P, roster) {
  const short = complaints(P, roster).filter((c) => c.kind === "need"), out = [];
  for (const c of short.filter((q) => !q.tag)) { const roles = short.filter((q) => q.tag && q.shift === c.shift && q.day === c.day); for (let k = 0; k < c.short; k++) out.push({ day: c.day, shift: c.shift, tags: roles.filter((q) => q.short > k).map((q) => q.tag) }); }
  for (const c of short.filter((q) => q.tag)) for (let k = short.filter((q) => !q.tag && q.shift === c.shift && q.day === c.day).reduce((s, q) => s + q.short, 0); k < c.short; k++) out.push({ day: c.day, shift: c.shift, tags: [c.tag] });
  return out.sort((a, b) => a.day - b.day);
}
const placeName = (q) => T.onDay(`${S.team.shifts.find((s) => s.id === q.shift).name}${q.tags.length ? ` (${q.tags.map((t) => S.team.tags.find((g) => g.id === t).name).join(", ")})` : ""}`, q.day + 1, 1);
function wayText(P, w, name) {
  const by = (key) => { const o = new Map(); for (const k of w.paid || []) if (k.kind === w.kind) o.set(k[key], [...(o.get(k[key]) || []), k]); return [...o]; }, cut = (l) => l.length > 10 ? [...l.slice(0, 10), T.brokenMore(l.length - 10)] : l;
  if (w.kind === "people") return T.newKnows(usualMax(P));
  if (w.kind === "max") return cut(by("person").map(([p, l]) => T.plus(name[p], l.length))).join(", ");
  if (w.kind === "leave" || w.kind === "lock") return `${T.askFirst}: ${cut(by("person").map(([p, l]) => `${name[p]} ${l.map((k) => k.day + 1).sort((a, b) => a - b).join(", ")}`)).join("; ")}`;
  if (w.kind === "need") return cut(places(P, fromGrid(P, w.grid)).map(placeName)).join(", ");
  return "";
}
function take(P, w) {
  snapshot();
  const m = month(), t = S.team;
  if (w.kind === "people") for (let k = 1; k <= w.cost; k++) { const max = usualMax(S.team); t.people.push({ id: newId("p", t.people), name: T.newPerson(k), tags: t.tags.map((q) => q.id), not: [], max, min: null, share: 100 }); }
  if (w.kind === "max") for (const k of w.paid) m.more[k.person] = (m.more[k.person] || 0) + 1;
  if (w.kind === "leave" || w.kind === "lock") for (const k of w.paid) delete m.cells[`${k.person}:${k.day}`];
  if (w.kind === "need") for (const c of complaints(P, fromGrid(P, w.grid))) if (c.kind === "need") m.outside[`${c.row}:${c.day}`] = (m.outside[`${c.row}:${c.day}`] || 0) + c.short;
  if (w.kind === "rule") t.rules[w.rule] = w.to;
  toast(T.wayUsed); drawGrid(); plan();
}
const newId = (a, list) => { let n = list.length + 1; while (list.some((q) => q.id === `${a}${n}`)) n++; return `${a}${n}`; };

// ---- The roster ----------------------------------------------------------------------------
/** Every shift gets the colour of the sky when it begins; [background, ink] for up to 3 alike. */
const SKY = { morning: [["#bfe4ff", "#0a3452"], ["#8fcdf7", "#062a45"], ["#d9f1ec", "#0c3f36"]], noon: [["#ffe27a", "#4a3700"], ["#fff0b3", "#4a3700"], ["#f7cf3f", "#3f2f00"]], evening: [["#ffb27d", "#552200"], ["#ffcfab", "#552200"], ["#f59a62", "#411a00"]], night: [["#25306f", "#ffffff"], ["#4a58a8", "#ffffff"], ["#141a45", "#ffffff"]] };
function skies(shifts) { const used = {}; return Object.fromEntries(shifts.map((s) => { const h = s.from / 60 % 24, sky = nightShift(s) || h >= 19 || h < 4 ? "night" : h < 10.5 ? "morning" : h < 15 ? "noon" : "evening"; used[sky] = (used[sky] ?? -1) + 1; return [s.id, SKY[sky][used[sky] % 3]]; })); }
let shown = {}, focusAt = null, withLast = false;
const monthName = (k = S.at) => T.month(...keyParts(k));

function drawGrid() {
  const P = problem(), D = P.days, first = withLast ? -7 : 0, days = Array.from({ length: D - first }, (_, i) => i + first), hasNight = P.shifts.some(nightShift), date = new Date(), now = S.at === monthKey(date.getFullYear(), date.getMonth() + 1) ? date.getDate() - 1 : -9;
  const kind = (d) => d < 0 ? " past" : freeDay(P, d) ? kindOfDay(P, d) === 7 ? " holiday" : " end" : "";
  const prevDays = daysIn(step(S.at, -1));
  const head = el("thead", {}, el("tr", {}, el("th", { className: "who", scope: "col" }, T.person), days.map((d) => d < 0 ? el("th", { className: "day past", scope: "col" }, el("small", {}, T.days[((weekday(P, 0) + d) % 7 + 7) % 7]), String(prevDays + d + 1)) : el("th", { className: `day${kind(d)}${d === now ? " today" : ""}`, scope: "col" }, el("button", { "data-day": d, ariaLabel: T.date(d + 1, weekday(P, d)) }, el("small", {}, T.days[weekday(P, d)]), String(d + 1)))), el("th", { className: "sum", scope: "col" }, T.sum), hasNight ? el("th", { className: "sum", scope: "col" }, T.nights) : null, el("th", { className: "sum", scope: "col" }, T.ends)));
  const body = el("tbody", {}, P.people.map((p, i) => el("tr", {}, el("th", { className: "who", scope: "row" }, el("button", { "data-who": p.id }, p.name)), days.map((d) => el("td", { className: `c${kind(d)}`, id: `c${i}_${d}`, tabIndex: -1, "data-p": i, "data-d": d })), el("td", { className: "sum", id: `s${i}_all` }), hasNight ? el("td", { className: "sum", id: `s${i}_night` }) : null, el("td", { className: "sum", id: `s${i}_free` }))));
  const foot = el("tfoot", {}, P.need.map((row, r) => el("tr", {}, el("th", { className: "who", scope: "row" }, rowName(row)), days.map((d) => el("td", { className: `n${kind(d)}`, id: `n${r}_${d}` })), el("td", { className: "sum", colSpan: hasNight ? 3 : 2 }))));
  $("grid").replaceChildren(head, body, foot);
  $("month").textContent = monthName(); $("lastWeek").setAttribute("aria-pressed", withLast);
  $("prev").ariaLabel = T.before; $("next").ariaLabel = T.after;
  const sky = skies(P.shifts);
  $("legend").replaceChildren(...P.shifts.map((s) => el("span", {}, chip(s, sky), `${s.name} ${clock(s.from)}–${clock(s.to)}`)), el("span", {}, el("i", { className: "off" }, lang === "th" ? "ลา" : "L"), T.cell.leave), el("span", {}, el("b", { className: "wish" }), T.wishYes), el("span", {}, el("b", { className: "unwish" }), T.wishNo), el("span", {}, el("b", { className: "pin" }), T.cell.pinned));
  shown = {}; focusAt ||= [0, 0];
  paint();
}
const chip = (s, sky) => { const i = el("i", {}, s.short); [i.style.background, i.style.color] = sky[s.id]; return i; };
const clock = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Fills in the boxes; only touches those that have changed. */
function paint() {
  const P = problem(), m = month(), roster = draft ? fromGrid(draft.P, draft.grid) : m.roster, sky = skies(P.shifts), by = Object.fromEntries(P.shifts.map((s) => [s.id, s])), last = P.before;
  const wrong = roster && !busy ? complaints(P, roster) : [], bad = new Set(wrong.filter((c) => c.person && c.day !== null).map((c) => `${c.person}:${c.day}`)), badWho = new Set(wrong.filter((c) => c.person && c.day === null).map((c) => c.person));
  const set = (id, key, write) => { if (shown[id] === key) return; const e = $(id); if (e) { shown[id] = key; write(e); } };
  const total = roster ? counts(P, roster) : null;
  P.people.forEach((p, i) => {
    for (let d = withLast ? -7 : 0; d < P.days; d++) {
      const c = d < 0 ? {} : cellOf(P, p, d), ids = d < 0 ? [last[p.id][7 + d]].filter((q) => q && by[q]) : roster ? ((roster[p.id] || [])[d] || []).filter((q) => by[q]) : c.lock ? [c.lock].filter((q) => by[q]) : [];
      const at = `${p.id}:${d}`, wish = c.wish === undefined || c.leave || c.lock !== undefined ? "" : !roster ? "open" : granted(roster, p, d, c.wish) ? "yes" : "no";
      const key = [ids, c.leave ? "L" : "", c.lock !== undefined ? "P" : "", wish, c.wish, bad.has(at), marks.has(at)].join("|");
      set(`c${i}_${d}`, key, (e) => {
        e.replaceChildren(...(ids.length ? ids.map((q) => chip(by[q], sky)) : c.leave ? [el("i", { className: "off" }, lang === "th" ? "ลา" : "L")] : wish === "open" ? [el("i", { className: "ask" }, c.wish === null ? "×" : (by[c.wish] || {}).short || "?")] : []));
        e.classList.toggle("two", ids.length > 1); e.classList.toggle("pin", c.lock !== undefined && !c.leave); e.classList.toggle("wish", wish === "yes"); e.classList.toggle("unwish", wish === "no"); e.classList.toggle("bad", bad.has(at)); e.classList.toggle("new", marks.has(at));
        e.ariaLabel = d < 0 ? `${p.name} ${dayText(ids)}` : [p.name, T.date(d + 1, weekday(P, d)), ids.length ? dayText(ids) : c.leave ? T.cell.leave : roster ? T.cell.none : "", c.lock !== undefined && !c.leave ? T.cell.pinned : "", c.wish !== undefined ? c.wish === null ? T.cell.wishOff : T.cell.wishFor((by[c.wish] || {}).name) : ""].filter(Boolean).join(", ");
      });
    }
    for (const k of ["all", "night", "free"]) set(`s${i}_${k}`, `${total ? total[p.id][k] : ""}${badWho.has(p.id)}`, (e) => { e.textContent = total ? total[p.id][k] : ""; e.classList.toggle("bad", k === "all" && badWho.has(p.id)); });
  });
  P.need.forEach((row, r) => { for (let d = 0; d < P.days; d++) {
    const out = m.outside[`${row.id}:${d}`] || 0, n = needOn(P, row, d) + out, have = roster ? P.people.filter((p) => (!row.tag || (p.tags || []).includes(row.tag)) && ((roster[p.id] || [])[d] || []).includes(row.shift)).length : null;
    set(`n${r}_${d}`, `${have}/${n}/${out}`, (e) => { e.textContent = have === null ? n || "" : have === n || (row.tag && have > n) ? have || "" : `${have}/${n}`; e.className = e.className.replace(/ (low|ok|out)\b/g, "") + (have === null ? "" : have + out < n ? " low" : out ? " out" : " ok"); });
  } });
  $("make").textContent = m.roster ? T.again : T.make;
  const f = $(`c${focusAt[0]}_${focusAt[1]}`) || $("c0_0"); if (f) f.tabIndex = 0;
}
$("grid").onclick = (e) => {
  const c = e.target.closest("td.c"), day = e.target.closest("[data-day]"), who = e.target.closest("[data-who]");
  if (busy) return;
  if (c) { moveTo(+c.dataset.p, +c.dataset.d); cellBox(S.team.people[+c.dataset.p], +c.dataset.d, c); } else if (day) dayBox(+day.dataset.day, day); else if (who) personBox(S.team.people.find((p) => p.id === who.dataset.who), who);
};
function moveTo(i, d) { const old = $(`c${focusAt[0]}_${focusAt[1]}`); if (old) old.tabIndex = -1; focusAt = [i, d]; const e = $(`c${i}_${d}`); if (e) { e.tabIndex = 0; e.focus(); } }
$("grid").onkeydown = (e) => {
  const c = e.target.closest("td.c"); if (!c) return;
  const go = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
  if (go) { e.preventDefault(); moveTo(Math.max(0, Math.min(S.team.people.length - 1, focusAt[0] + go[0])), Math.max(withLast ? -7 : 0, Math.min(daysIn(S.at) - 1, focusAt[1] + go[1]))); } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); c.click(); }
};
$("prev").onclick = () => goMonth(-1); $("next").onclick = () => goMonth(1);
function goMonth(n) { halt(); S.at = step(S.at, n); month(); news = null; marks = new Set(); keep(); drawAll(); }
$("lastWeek").onclick = () => { withLast = !withLast; drawGrid(); };

// ---- Boxes to enter things -----------------------------------------------------------------
function openBox(near, ...kids) {
  const b = $("box");
  b.replaceChildren(el("button", { className: "shut", ariaLabel: T.cell.close, onclick: () => b.close() }, cross()), ...kids.flat().filter(Boolean));
  b.style.cssText = "";
  if (!b.open) b.showModal();
  if (near && innerWidth > 700) { const r = near.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight; b.style.margin = 0; b.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2))}px`; b.style.top = `${r.bottom + h + 14 < innerHeight ? r.bottom + 8 : Math.max(12, r.top - h - 8)}px`; }
}
function cross() { const s = tick(); s.firstChild.setAttribute("d", "M6 6l12 12M18 6L6 18"); return s; }
$("box").onclick = (e) => { if (e.target === $("box")) $("box").close(); };
$("box").onclose = () => { const e = $(`c${focusAt[0]}_${focusAt[1]}`); if (e && location.hash !== "#team") e.focus({ preventScroll: true }); };
const press = (label, on, go, more = {}) => el("button", { ariaPressed: String(on), onclick: go, ...more }, label);

function cellBox(p, d, near) {
  const P = problem(), key = `${p.id}:${d}`, m = month(), c = m.cells[key] || {}, sky = skies(P.shifts);
  if (d < 0) {                                        // the end of last month, if it was not planned here
    const old = S.months[step(S.at, -1)]; if (old && old.roster) return;
    const put = (q) => { m.before ||= {}; (m.before[p.id] ||= Array(7).fill(null))[7 + d] = q; keep(); paint(); $("box").close(); };
    openBox(near, el("h3", {}, p.name), el("p", { className: "picks" }, P.shifts.map((s) => press([chip(s, sky), s.name], lastDays()[p.id][7 + d] === s.id, () => put(s.id))), press(T.cell.none, !lastDays()[p.id][7 + d], () => put(null))));
    return;
  }
  const put = (next) => {
    snapshot();
    if (next) m.cells[key] = next; else delete m.cells[key];
    if (m.roster && next && next.lock !== undefined) (m.roster[p.id] ||= Array.from({ length: P.days }, () => []))[d] = next.lock === null ? [] : [next.lock];
    marks = new Set(); news = null;
    keep(); paint(); drawNews(); $("box").close();
  };
  const can = P.shifts.filter((s) => canDo(p, s)), had = m.roster && m.roster[p.id] && m.roster[p.id][d];
  const sick = (n) => { snapshot(); const own = new Set(); for (let e = d; e < Math.min(P.days, d + n); e++) { m.cells[`${p.id}:${e}`] = { leave: true }; own.add(`${p.id}:${e}`); } $("box").close(); mend(d, own); };
  openBox(near, el("h3", {}, `${p.name}, ${T.date(d + 1, weekday(P, d))}`),
    el("h4", {}, T.cell.assign), el("p", { className: "picks" }, can.map((s) => press([chip(s, sky), s.name], !c.leave && c.lock === s.id, () => put({ lock: s.id }))), press(T.cell.off, !c.leave && c.lock === null, () => put({ lock: null }))),
    el("h4", {}, T.cell.ask), el("p", { className: "picks" }, press(T.cell.leave, !!c.leave, () => put({ leave: true })), press(T.cell.wishOff, c.wish === null, () => put({ wish: null })), can.map((s) => press(T.cell.wishFor(s.name), c.wish === s.id, () => put({ wish: s.id })))),
    Object.keys(c).length ? el("p", {}, el("button", { className: "quiet", onclick: () => put(null) }, T.cell.clear)) : null,
    had ? [el("h4", {}, T.cell.sick), el("p", { className: "small" }, T.cell.sickText), el("p", { className: "picks" }, [1, 2, 3, 5, 7].map((n) => el("button", { onclick: () => sick(n) }, T.cell.dayCount(n))))] : null);
}
function dayBox(d, near) {
  const P = problem(), m = month();
  const table = S.team.need.map((row) => {
    const key = `${row.id}:${d}`, input = el("input", { type: "number", min: 0, max: 99, value: m.special[key] ?? row.n[kindOfDay(P, d)], inputMode: "numeric" });
    input.onchange = () => { snapshot(); const v = Math.max(0, Math.min(99, Math.round(+input.value || 0))); if (v === row.n[kindOfDay(problem(), d)]) delete m.special[key]; else m.special[key] = v; delete m.outside[key]; changed(); };
    return el("label", { className: "line" }, el("span", {}, rowName(row)), input);
  });
  const holiday = el("input", { type: "checkbox", checked: m.holidays.includes(d) });
  holiday.onchange = () => { snapshot(); m.holidays = holiday.checked ? [...m.holidays, d] : m.holidays.filter((q) => q !== d); changed(); drawGrid(); $("box").close(); };
  const changed = () => { news = null; keep(); paint(); drawNews(); };
  openBox(near, el("h3", {}, `${T.date(d + 1, weekday(P, d))} ${monthName()}`), el("label", { className: "tick" }, holiday, el("span", {}, T.cell.holiday)), el("h4", {}, T.cell.special), table);
}
function personBox(p, near) {
  const P = problem(), r = month().roster, c = r && counts(P, r)[p.id];
  openBox(near, el("h3", {}, p.name), c ? el("p", {}, `${T.sum} ${c.all}, ${T.nights} ${c.night}, ${T.ends} ${c.free}, ${T.hours} ${c.hours}`) : el("p", {}, T.exports.none), c ? el("p", { className: "picks" }, el("button", { onclick: () => copyText(personText(P, r, p)) }, T.cell.copyMine), el("button", { onclick: () => save(`${T.exports.file || ""}${T.file(monthName())} ${p.name}.ics`, calendar(P, r, p), "text/calendar") }, T.exports.ics)) : null);
}

// ---- Team and rules ------------------------------------------------------------------------
const touched = (again = true) => { S.team.sample = false; news = null; marks = new Set(); keep(); if (again) drawAll(); };
/** An input that writes into `obj[key]`. Empty means null. */
function number(obj, key, { min = 0, max = 99, empty = true, label } = {}) {
  const i = el("input", { type: "number", min, max, value: obj[key] ?? "", inputMode: "numeric", ariaLabel: label });
  i.onchange = () => { snapshot(); const v = i.value === "" && empty ? null : Math.max(min, Math.min(max, Math.round(+i.value || 0))); obj[key] = v; i.value = v ?? ""; touched(false); };
  return i;
}
function words(obj, key, label, max = 40) { const i = el("input", { type: "text", value: obj[key], maxLength: max, ariaLabel: label }); i.onchange = () => { snapshot(); obj[key] = i.value.trim().slice(0, max) || obj[key]; i.value = obj[key]; touched(false); }; return i; }
const toggle = (label, on, flip) => { const b = el("button", { ariaPressed: String(on) }, label); b.onclick = () => { snapshot(); on = !on; b.ariaPressed = String(on); flip(on); touched(false); }; return b; };
const removeButton = (name, go) => el("button", { className: "quiet x", ariaLabel: `${T.remove} ${name}`, title: T.remove, onclick: () => { snapshot(); go(); touched(); toast(T.removed(name), T.bringBack, () => $("undo").onclick()); } }, cross());

function drawTeam() {
  const t = S.team;
  $("people").replaceChildren(el("thead", {}, el("tr", {}, [T.person, T.tags, T.cannot, T.max, T.min, T.share, ""].map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, t.people.map((p) => {
    const share = el("select", { ariaLabel: T.share }, [100, 80, 75, 60, 50, 40, 25, 0].map((v) => el("option", { value: v, selected: (p.share ?? 100) === v }, `${v}%`)));
    share.onchange = () => { snapshot(); p.share = +share.value; touched(false); };
    const flip = (list, id) => (on) => { p[list] = on ? [...(p[list] || []), id] : p[list].filter((q) => q !== id); };
    return el("tr", {}, el("td", {}, words(p, "name", T.person)), el("td", { className: "chips" }, t.tags.map((g) => toggle(g.name, (p.tags || []).includes(g.id), flip("tags", g.id)))), el("td", { className: "chips not" }, t.shifts.map((s) => toggle(s.name, (p.not || []).includes(s.id), flip("not", s.id)))), el("td", {}, number(p, "max", { max: 62, label: T.max })), el("td", {}, number(p, "min", { max: 31, label: T.min })), el("td", {}, share), el("td", {}, removeButton(p.name, () => { t.people = t.people.filter((q) => q !== p); t.rules.apart = t.rules.apart.filter((q) => !q.includes(p.id)); t.rules.together = t.rules.together.filter((q) => !q.includes(p.id)); })));
  })));
  $("tags").replaceChildren(...t.tags.map((g) => el("span", { className: "pair" }, words(g, "name", T.tagName), removeButton(g.name, () => { t.tags = t.tags.filter((q) => q !== g); t.need = t.need.filter((r) => r.tag !== g.id); for (const p of t.people) p.tags = (p.tags || []).filter((q) => q !== g.id); }))), el("button", { onclick: () => { snapshot(); t.tags.push({ id: newId("t", t.tags), name: `${T.tagName} ${t.tags.length + 1}` }); touched(); } }, T.addTag));
  const pick = (v) => { const s = el("select", { ariaLabel: T.person }, t.people.map((p) => el("option", { value: p.id }, p.name))); if (v) s.value = v; return s; }, a = pick(t.people[0] && t.people[0].id), b = pick(t.people[1] && t.people[1].id), how = el("select", { ariaLabel: T.pairs }, el("option", { value: "apart" }, T.apart), el("option", { value: "together" }, T.together));
  const names = Object.fromEntries(t.people.map((p) => [p.id, p.name]));
  $("pairs").replaceChildren(el("ul", { className: "plain" }, ["apart", "together"].flatMap((k) => t.rules[k].map((q) => el("li", {}, T.why[k](names[q[0]], names[q[1]]), " ", removeButton(names[q[0]], () => { t.rules[k] = t.rules[k].filter((z) => z !== q); }))))), el("p", { className: "row" }, a, how, b, el("button", { onclick: () => { if (a.value === b.value) return; snapshot(); t.rules[how.value].push([a.value, b.value]); touched(); } }, T.add)));
  $("enoughOut").textContent = T.enoughHave(t.people.length);
}
$("addPerson").onclick = () => { snapshot(); addPeople([`${T.person} ${S.team.people.length + 1}`]); touched(); const i = $("people").querySelector("tbody tr:last-child input"); i.focus(); i.select(); };
const LIMIT = 80;
function addPeople(names) { const t = S.team, max = t.people.length ? t.people[t.people.length - 1].max : KINDS[t.kind || "ward"].max; for (const name of names.slice(0, LIMIT - t.people.length)) t.people.push({ id: newId("p", t.people), name, tags: [], not: [], max, min: null, share: 100 }); }
const namesIn = (text) => text.split(/[\n\r]+/).map((l) => l.split("\t")[0].replace(/^\s*\d+[.)]\s*/, "").trim().slice(0, 40)).filter(Boolean);
$("addNames").onclick = () => { const n = namesIn($("names").value); if (!n.length) return; snapshot(); addPeople(n); $("names").value = ""; $("many").open = false; touched(); };
$("enough").onclick = async () => { $("enough").disabled = true; $("enoughOut").textContent = T.wayWait; const r = await ask({ task: "smallest", P: problem(), ms: 15000 }); $("enough").disabled = false; $("enoughOut").textContent = `${r ? T.enoughDone(r.n, r.checked) : T.enoughNo}  ${T.enoughHave(S.team.people.length)}`; };

function drawRules() {
  const t = S.team, sky = skies(t.shifts);
  const time = (s, key) => { const i = el("input", { type: "time", value: clock(s[key]), ariaLabel: T[key], required: true }); i.onchange = () => { if (!i.value) { i.value = clock(s[key]); return; } snapshot(); const [h, m] = i.value.split(":").map(Number), a = key === "from" ? h * 60 + m : s.from % 1440; let b = key === "to" ? h * 60 + m : s.to % 1440; if (b <= a) b += 1440; s.from = a; s.to = b; touched(); }; return i; };
  $("shifts").replaceChildren(el("thead", {}, el("tr", {}, ["", T.letter, T.shiftName, T.from, T.to, "", ""].map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, t.shifts.map((s) => el("tr", {}, el("td", { className: "legend" }, chip(s, sky)), el("td", {}, words(s, "short", T.letter, 2)), el("td", {}, words(s, "name", T.shiftName)), el("td", {}, time(s, "from")), el("td", {}, time(s, "to")), el("td", { className: "small" }, s.to > 1440 ? T.nextDay : ""), el("td", {}, t.shifts.length > 1 ? removeButton(s.name, () => { t.shifts = t.shifts.filter((q) => q !== s); t.need = t.need.filter((r) => r.shift !== s.id); for (const p of t.people) p.not = (p.not || []).filter((q) => q !== s.id); for (const m of Object.values(S.months)) for (const [k, c] of Object.entries(m.cells)) if (c.lock === s.id || c.wish === s.id) delete m.cells[k]; }) : null)))));
  $("needs").replaceChildren(el("thead", {}, el("tr", {}, ["", ...T.dayNames, T.over, ""].map((h, i) => el("th", { scope: "col" }, i > 0 && i < 8 ? T.days[i - 1] : h)))), el("tbody", {}, t.need.map((row) => {
    const over = el("select", { ariaLabel: T.over }, [0, 1, 2, 3, 5, -1].map((v) => el("option", { value: v, selected: (row.over || 0) === v }, v < 0 ? T.overAny : String(v))));
    over.onchange = () => { snapshot(); row.over = +over.value; touched(false); };
    return el("tr", {}, el("th", { scope: "row" }, rowName(row)), row.n.map((_, i) => el("td", {}, number(row.n, i, { empty: false, label: `${rowName(row)} ${T.dayNames[i]}` }))), el("td", {}, row.tag ? "" : over), el("td", {}, row.tag ? removeButton(rowName(row), () => { t.need = t.need.filter((r) => r !== row); }) : null));
  })));
  const tag = el("select", { ariaLabel: T.tags }, t.tags.map((g) => el("option", { value: g.id }, g.name))), shift = el("select", { ariaLabel: T.shiftsTitle }, t.shifts.map((s) => el("option", { value: s.id }, s.name)));
  $("addNeed").replaceChildren(...(t.tags.length ? [T.addNeed, tag, shift, el("button", { onclick: () => { if (t.need.some((r) => r.tag === tag.value && r.shift === shift.value)) return; snapshot(); t.need.push({ id: newId("x", t.need), shift: shift.value, tag: tag.value, over: 0, n: Array(8).fill(1) }); touched(); } }, T.add)] : []));
  $("limits").replaceChildren(...Object.entries(T.rules).map(([k, [text, unit]]) => el("label", { className: "line" }, el("span", {}, text), number(t.rules, k, { min: k === "rest" ? 0 : 1, max: k === "weekHours" ? 168 : k === "afterNight" ? 96 : 31, label: text }), el("span", { className: "unit" }, unit))));
  $("fair").replaceChildren(...Object.entries(T.fair).map(([k, text]) => { const i = el("input", { type: "checkbox", checked: t.fair[k] !== false }); i.onchange = () => { snapshot(); t.fair[k] = i.checked; touched(false); }; return el("label", { className: "tick" }, i, el("span", {}, text)); }));
  $("source").textContent = T.source[t.kind] || "";
}
$("addShift").onclick = () => { snapshot(); const t = S.team, id = newId("s", t.shifts); if (t.shifts.length > 7) return; t.shifts.push({ id, short: String(t.shifts.length + 1), name: `${T.shiftsTitle} ${t.shifts.length + 1}`, from: 600, to: 1080 }); t.need.push({ id: newId("n", t.need), shift: id, over: 0, n: Array(8).fill(1) }); touched(); };

// ---- Files ---------------------------------------------------------------------------------
let platform = null;                              // inside claude.ai, downloads go through the viewer
if (self.claude && claude.use) claude.use("downloads").then((d) => { platform = d; }, () => {});
async function save(name, data, type) {
  const file = name.replace(/[\\/:*?"<>|]/g, " ").trim();
  if (platform) { try { await platform.save({ filename: file, data: new Blob([data], { type }) }); toast(T.saved); return true; } catch { toast(T.notSaved); return false; } }
  const url = URL.createObjectURL(new Blob([data], { type })), a = el("a", { href: url, download: file });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
let toastTimer = 0;
function toast(text, action, run) {
  $("toast").replaceChildren(text); $("toast").hidden = false;
  if (action) $("toast").append(" ", el("button", { className: "quiet", onclick: () => { $("toast").hidden = true; run(); } }, action));
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $("toast").hidden = true; }, action ? 8000 : 4000);
}
async function copyText(text) { try { await navigator.clipboard.writeText(text); toast(T.copied); } catch { const a = el("textarea", { value: text }); ($("box").open ? $("box") : document.body).append(a); a.select(); const ok = document.execCommand("copy"); a.remove(); toast(ok ? T.copied : T.notCopied); } }

const personText = (P, r, p) => `${p.name} (${monthName()}): ${r[p.id].map((q, d) => q.length ? `${d + 1}${q.map((x) => P.shifts.find((s) => s.id === x).short).join("")}` : null).filter(Boolean).join(" ")}`;
const wholeText = (P, r) => [`${T.navRoster} ${monthName()}`, P.shifts.map((s) => `${s.short}=${s.name} ${clock(s.from)}-${clock(s.to)}`).join("  "), ...P.people.map((p) => personText(P, r, p).replace(` (${monthName()})`, ""))].join("\n");
function calendar(P, r, p) {
  const first = dayNumber(P.start), stamp = (d, m) => `${new Date((first + d) * 864e5 + m * 6e4).toISOString().slice(0, 16).replace(/[-:]/g, "")}00`, safe = (s) => s.replace(/[\\;,]/g, "\\$&").replace(/\n/g, " ");
  const events = r[p.id].flatMap((ids, d) => ids.map((q) => { const s = P.shifts.find((x) => x.id === q); return ["BEGIN:VEVENT", `UID:${P.start}-${d}-${q}-${p.id}@wendee`, `DTSTAMP:${stamp(0, 0)}Z`, `DTSTART:${stamp(d, s.from)}`, `DTEND:${stamp(d, s.to)}`, `SUMMARY:${safe(s.name)}`, "END:VEVENT"]; }));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Wendee//TH", ...events.flat(), "END:VCALENDAR", ""].join("\r\n");
}
function excel(P, r) {
  const sky = skies(P.shifts), styles = [{}, { bold: 1, size: 16 }, { bold: 1, border: 1, center: 1, fill: "#e8edf5" }, { bold: 1, border: 1, center: 1, fill: "#fbdcdc", color: "#a3121f" }, { border: 1 }, { border: 1, center: 1 }, { border: 1, center: 1, fill: "#f4f6fa" }, { border: 1, center: 1, color: "#66718a" }, { bold: 1, border: 1, center: 1 }, { border: 1, center: 1, color: "#a3121f", bold: 1 }], tint = {};
  for (const s of P.shifts) { tint[s.id] = styles.length; styles.push({ border: 1, center: 1, bold: 1, fill: sky[s.id][0], color: sky[s.id][1] }); }
  const D = P.days, end = colName(D), from = 4, to = 3 + P.people.length, total = counts(P, r), double = P.people.some((p) => r[p.id].some((q) => q.length > 1)), want = (s) => double ? `*${s.short}*` : s.short, quote = (s) => s.replace(/"/g, '""');
  const hasNight = P.shifts.some(nightShift), rows = [[{ v: `${T.navRoster} ${monthName()}`, s: 1 }], [{ v: "", s: 2 }, ...Array.from({ length: D }, (_, d) => ({ v: T.days[weekday(P, d)], s: freeDay(P, d) ? 3 : 2 })), { v: "", s: 2 }, ...(hasNight ? [{ v: "", s: 2 }] : []), { v: "", s: 2 }], [{ v: T.person, s: 2 }, ...Array.from({ length: D }, (_, d) => ({ v: d + 1, s: freeDay(P, d) ? 3 : 2 })), { v: T.sum, s: 2 }, ...(hasNight ? [{ v: T.nights, s: 2 }] : []), { v: T.ends, s: 2 }]];
  const sum = (list, at) => list.map((s) => `COUNTIF(${at},"${quote(want(s))}")`).join("+") || "0";
  P.people.forEach((p, i) => { const at = `B${from + i}:${end}${from + i}`; rows.push([{ v: p.name, s: 4 }, ...r[p.id].map((q, d) => q.length ? { v: q.map((x) => P.shifts.find((s) => s.id === x).short).join(" "), s: tint[q[0]] } : { v: cellOf(P, p, d).leave ? T.cell.leave : "", s: cellOf(P, p, d).leave ? 7 : freeDay(P, d) ? 6 : 5 }), { v: total[p.id].all, f: sum(P.shifts, at), s: 8 }, ...(hasNight ? [{ v: total[p.id].night, f: sum(P.shifts.filter(nightShift), at), s: 8 }] : []), { v: total[p.id].free, s: 8 }]); });
  for (const row of P.need) { const s = P.shifts.find((q) => q.id === row.shift); rows.push([{ v: rowName(row), s: 4 }, ...Array.from({ length: D }, (_, d) => { const col = colName(d + 1), v = P.people.filter((p) => (!row.tag || (p.tags || []).includes(row.tag)) && r[p.id][d].includes(row.shift)).length; return { v, f: row.tag ? undefined : `COUNTIF(${col}${from}:${col}${to},"${quote(want(s))}")`, s: v < needOn(P, row, d) + (month().outside[`${row.id}:${d}`] || 0) ? 9 : 5 }; })]); }
  rows.push([], P.shifts.map((s) => s).flatMap((s) => [{ v: `${s.short} = ${s.name} ${clock(s.from)}-${clock(s.to)}` }, null, null, null, null]));
  const second = [[{ v: T.person, s: 2 }, { v: T.sum, s: 2 }, ...P.shifts.map((s) => ({ v: s.name, s: 2 })), { v: T.ends, s: 2 }, { v: T.hours, s: 2 }], ...P.people.map((p) => [{ v: p.name, s: 4 }, { v: total[p.id].all, s: 8 }, ...P.shifts.map((s) => ({ v: r[p.id].flat().filter((q) => q === s.id).length, s: 5 })), { v: total[p.id].free, s: 5 }, { v: Math.round(total[p.id].hours * 10) / 10, s: 5 }])];
  return workbook([{ name: monthName(), cols: [20, ...Array(D).fill(double ? 5 : 4), 6, ...(hasNight ? [6] : []), 6], rows, freeze: [1, 3], height: 21 }, { name: T.sumSheet, cols: [22, ...Array(P.shifts.length + 3).fill(12)], rows: second, freeze: [1, 1], height: 21, long: true }], styles);
}
function picture(P, r) {
  const sky = skies(P.shifts), W = 34, H = 34, L = 170, top = 118, D = P.days, w = L + D * W + 74 + 32, h = top + P.people.length * H + 30 + P.need.length * 0, k = 2, c = el("canvas", { width: w * k, height: h * k }), g = c.getContext("2d"), font = (n, b) => { g.font = `${b ? "700 " : ""}${n}px "Leelawadee UI", Thonburi, "Noto Sans Thai", Sarabun, system-ui, sans-serif`; };
  const put = (t, x, y, color = "#16202e", align = "center", room) => { g.fillStyle = color; g.textAlign = align; g.textBaseline = "middle"; g.fillText(t, x, y, room); }, total = counts(P, r);
  g.scale(k, k); g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
  font(24, 1); put(`${T.navRoster} ${monthName()}`, 16, 28, undefined, "left");
  let x = 16; for (const s of P.shifts) { font(14, 1); g.fillStyle = sky[s.id][0]; g.fillRect(x, 48, 24, 20); put(s.short, x + 12, 58.5, sky[s.id][1]); font(14); const t = `${s.name} ${clock(s.from)}-${clock(s.to)}`; put(t, x + 31, 58.5, "#4c5870", "left"); x += 52 + g.measureText(t).width; }
  for (let d = 0; d < D; d++) { const free = freeDay(P, d), cx = L + d * W + W / 2; if (free) { g.fillStyle = "#fdeeee"; g.fillRect(L + d * W, 78, W, h - 78 - 18); } font(12); put(T.days[weekday(P, d)], cx, 90, free ? "#b3151f" : "#66718a"); font(15, 1); put(String(d + 1), cx, 107, free ? "#b3151f" : "#16202e"); }
  font(12); put(T.sum, L + D * W + 28, 107, "#66718a");
  P.people.forEach((p, i) => { const y = top + i * H; g.strokeStyle = "#dde3ec"; g.beginPath(); g.moveTo(12, y + .5); g.lineTo(w - 16, y + .5); g.stroke(); font(15, 1); put(p.name, 16, y + H / 2, undefined, "left", L - 24); r[p.id].forEach((q, d) => { const X = L + d * W; if (q.length) q.forEach((id, n) => { const s = P.shifts.find((z) => z.id === id), half = q.length > 1 ? (W - 4) / q.length : W - 4; g.fillStyle = sky[id][0]; g.fillRect(X + 2 + n * half, y + 3, half - (q.length > 1 ? 1 : 0), H - 6); font(q.length > 1 ? 12 : 16, 1); put(s.short, X + 2 + n * half + half / 2, y + H / 2, sky[id][1]); }); else if (cellOf(P, p, d).leave) { font(12); put(T.cell.leave, X + W / 2, y + H / 2, "#66718a", "center", W - 4); } }); font(15, 1); put(String(total[p.id].all), L + D * W + 28, y + H / 2); });
  return new Promise((done) => c.toBlob(done, "image/png"));
}
$("export").onclick = () => {
  const P = problem(), r = month().roster, name = T.file(monthName());
  if (!r) { toast(T.exports.none); return; }
  const who = el("select", { ariaLabel: T.exports.pick }, P.people.map((p) => el("option", { value: p.id }, p.name))), shut = (go) => async () => { await go(); $("box").close(); };
  let framed = true; try { framed = self.top !== self; } catch { /* another site around us */ }
  openBox(null, el("h3", {}, T.exports.title), el("p", { className: "picks" }, el("button", { className: "main", onclick: shut(() => save(`${name}.xlsx`, excel(P, r), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) }, T.exports.xlsx), el("button", { onclick: shut(async () => save(`${name}.png`, await picture(P, r), "image/png")) }, T.exports.png), framed ? null : el("button", { onclick: () => { $("box").close(); setTimeout(print, 100); } }, T.exports.print), el("button", { onclick: shut(() => copyText(wholeText(P, r))) }, T.exports.copy)),
    el("h4", {}, T.exports.ics), el("p", { className: "row" }, who, el("button", { onclick: shut(() => { const p = P.people.find((q) => q.id === who.value); return save(`${name} ${p.name}.ics`, calendar(P, r, p), "text/calendar"); }) }, T.exports.ics)));
};
const backup = () => save(`${T.name} ${S.at}.json`, JSON.stringify({ wendee: 1, team: S.team, months: S.months, at: S.at }, null, 1), "application/json");
$("saveFile").onclick = backup;
$("openFile").onchange = async (e) => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; let d = null; try { d = f.size < 2e7 ? clean(JSON.parse(await f.text())) : null; } catch { /* not JSON */ } if (!d) { toast(T.badFile); return; } snapshot(); S = d; news = null; keep(); drawAll(); location.hash = "#roster"; toast(T.opened); };
$("erase").onclick = () => openBox($("erase"), el("h3", {}, T.erase), el("p", {}, T.eraseSure), el("p", { className: "row" }, el("button", { className: "main", onclick: () => { halt(); try { localStorage.removeItem(KEY); } catch { /* nothing kept */ } clearTimeout(keepTimer); undoList = []; $("undo").hidden = true; $("box").close(); firstTime(); toast(T.erased); } }, T.erase), el("button", { onclick: () => $("box").close() }, T.cancel)));

/** Takes only what we know from a file; anything strange and it is not opened. */
function clean(d) {
  if (!d || !d.team || !d.months || !/^\d{4}-(0[1-9]|1[0-2])$/.test(d.at)) return null;
  const id = (v) => typeof v === "string" && /^[\w-]{1,20}$/.test(v), text = (v, n = 40) => String(v ?? "").slice(0, n), num = (v, a, b) => v === null || v === undefined || v === "" ? null : Number.isFinite(+v) ? Math.max(a, Math.min(b, Math.round(+v))) : null, t = d.team, arr = (v) => Array.isArray(v) ? v : [];
  const shifts = arr(t.shifts).filter((s) => id(s.id)).slice(0, 8).map((s) => { const from = num(s.from, 0, 1439) ?? 0; return { id: s.id, short: text(s.short, 2) || "?", name: text(s.name) || "?", from, to: Math.max(from + 15, num(s.to, 15, 2879) ?? from + 480) }; });
  const sid = new Set(shifts.map((s) => s.id)), tags = arr(t.tags).filter((g) => id(g.id)).slice(0, 12).map((g) => ({ id: g.id, name: text(g.name) || "?" })), tid = new Set(tags.map((g) => g.id));
  const people = arr(t.people).filter((p) => id(p.id)).slice(0, LIMIT).map((p) => ({ id: p.id, name: text(p.name) || "?", tags: arr(p.tags).filter((g) => tid.has(g)), not: arr(p.not).filter((s) => sid.has(s)), max: num(p.max, 0, 62), min: num(p.min, 0, 31), share: num(p.share, 0, 100) ?? 100 }));
  const pid = new Set(people.map((p) => p.id)), need = arr(t.need).filter((r) => id(r.id) && sid.has(r.shift) && (!r.tag || tid.has(r.tag))).slice(0, 60).map((r) => ({ id: r.id, shift: r.shift, ...(r.tag ? { tag: r.tag } : {}), over: num(r.over, -1, 20) ?? 0, n: Array.from({ length: 8 }, (_, i) => num(arr(r.n)[i], 0, 99) ?? 0) }));
  if (!shifts.length || !people.length || pid.size !== people.length || sid.size !== shifts.length) return null;
  const pairs = (v) => arr(v).filter((q) => Array.isArray(q) && pid.has(q[0]) && pid.has(q[1]) && q[0] !== q[1]).slice(0, 60).map((q) => [q[0], q[1]]), R = t.rules || {}, rules = { apart: pairs(R.apart), together: pairs(R.together) };
  for (const k of Object.keys(TEXT.en.rules)) rules[k] = num(R[k], 0, 168) || null;
  const rid = new Set(need.map((r) => r.id)), months = {};
  for (const [k, m] of Object.entries(d.months).slice(0, 60)) if (/^\d{4}-(0[1-9]|1[0-2])$/.test(k) && m) {
    const D = daysIn(k), o = months[k] = emptyMonth(), day = (v) => /^\d+$/.test(v) && +v < D, split = (q) => [q.slice(0, q.lastIndexOf(":")), q.slice(q.lastIndexOf(":") + 1)], sh = (v) => v === null || sid.has(v);
    for (const [q, c] of Object.entries(m.cells || {})) { const [p, e] = split(q); if (!pid.has(p) || !day(e) || !c) continue; if (c.leave) o.cells[q] = { leave: true }; else if (c.lock !== undefined && sh(c.lock)) o.cells[q] = { lock: c.lock }; else if (c.wish !== undefined && sh(c.wish)) o.cells[q] = { wish: c.wish }; }
    for (const w of ["special", "outside"]) for (const [q, v] of Object.entries(m[w] || {})) { const [r, e] = split(q); if (rid.has(r) && day(e)) o[w][q] = num(v, 0, 99) ?? 0; }
    o.holidays = arr(m.holidays).filter((e) => Number.isInteger(e) && e >= 0 && e < D);
    for (const [p, v] of Object.entries(m.more || {})) if (pid.has(p)) o.more[p] = num(v, 0, 31) ?? 0;
    if (m.before) o.before = Object.fromEntries(Object.entries(m.before).filter(([p, v]) => pid.has(p) && Array.isArray(v) && v.length === 7).map(([p, v]) => [p, v.map((s) => sid.has(s) ? s : null)]));
    if (m.roster) o.roster = Object.fromEntries(people.map((p) => [p.id, Array.from({ length: D }, (_, e) => arr(arr(m.roster[p.id])[e]).filter((s) => sid.has(s)).slice(0, 4))]));
  }
  const F = t.fair || {};
  return { team: { name: "", sample: !!t.sample, kind: KINDS[t.kind] ? t.kind : "ward", shifts, tags, people, need, rules, fair: { all: F.all !== false, night: F.night !== false, free: F.free !== false } }, months, at: d.at };
}

// ---- Beginning -----------------------------------------------------------------------------
function startBox() {
  let kind = "ward";
  const names = el("textarea", { rows: 7, placeholder: lang === "th" ? "แก้ว\nนุ่น\nฝน" : "Ann\nBen\nCara" }), warn = el("p", { className: "warn" }), kinds = el("p", { className: "picks" });
  const draw = () => kinds.replaceChildren(...Object.keys(KINDS).map((k) => press(T.kinds[k], k === kind, () => { kind = k; draw(); })));
  draw();
  openBox(null, el("h3", {}, T.startTitle), el("h4", {}, T.startKind), kinds, el("label", { className: "field" }, el("h4", {}, T.startNames), el("span", { className: "small" }, T.manyHint), names), warn, el("p", { className: "small" }, T.startText, S.team.sample ? "" : ` ${T.startWarn}`), el("p", { className: "row" }, el("button", { className: "main", onclick: () => {
    const list = namesIn(names.value).slice(0, LIMIT); if (list.length < 2) { warn.textContent = T.needNames; names.focus(); return; }
    snapshot(); S = { team: newTeam(kind, lang, list), months: {}, at: S.at }; news = null; marks = new Set(); month(); keep(); $("box").close(); location.hash = "#roster"; drawAll();
  } }, T.startGo), S.team.sample ? null : el("button", { onclick: backup }, T.keepOld)));
  names.focus();
}
$("startOwn").onclick = $("startAgain").onclick = startBox;
$("tryHard").onclick = () => { snapshot(); S.team = newTeam("ward", lang); S.months[S.at] = { ...emptyMonth(), ...sampleMonth(S.team, true) }; keep(); drawAll(); plan(); };
function firstTime() { const n = new Date(); S = { team: newTeam("ward", lang), months: {}, at: step(monthKey(n.getFullYear(), n.getMonth() + 1), 1) }; S.months[S.at] = { ...emptyMonth(), ...sampleMonth(S.team) }; news = null; drawAll(); plan(5000); }

function drawTexts() {
  document.documentElement.lang = lang; document.title = lang === "th" ? "เวรดี: จัดตารางเวรที่พิสูจน์ได้" : "Wendee: shift rosters with proof";
  for (const e of document.querySelectorAll("[data-t]")) e.textContent = T[e.dataset.t];
  $("lang").textContent = T.other; $("lang").lang = lang === "th" ? "en" : "th";
  $("how").replaceChildren(...T.how.map((t) => el("li", {}, t))); $("notes").replaceChildren(...T.limits.map((t) => el("li", {}, t)));
  $("welcome").hidden = !S.team.sample;
}
function drawAll() { drawTexts(); drawGrid(); drawNews(); drawTeam(); drawRules(); }
function view() { const v = ["roster", "team", "rules", "more"].includes(location.hash.slice(1)) ? location.hash.slice(1) : "roster"; for (const n of ["roster", "team", "rules", "more"]) $(`${n}-view`).hidden = n !== v; for (const a of document.querySelectorAll("nav a")) if (a.hash === `#${v}`) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); if (v === "roster" && S) { drawGrid(); drawNews(); } }
addEventListener("hashchange", () => { view(); scrollTo(0, 0); });
$("lang").onclick = () => { lang = lang === "th" ? "en" : "th"; T = TEXT[lang]; if (S.team.sample && !undoList.length) { halt(); keep(); firstTime(); } else { keep(); drawAll(); } };

let kept = null; try { kept = JSON.parse(localStorage.getItem(KEY)); } catch { /* nothing kept */ }
lang = kept && kept.lang ? kept.lang === "en" ? "en" : "th" : (navigator.languages || ["th"]).some((l) => l.startsWith("th")) || Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Bangkok" ? "th" : "en"; T = TEXT[lang];
view();
if (typeof WebAssembly !== "object" || !$("box").showModal) { $("news").textContent = T.tooOld; } else { S = kept && kept.team ? clean(kept) : null; if (S) { month(); drawAll(); } else firstTime(); }
