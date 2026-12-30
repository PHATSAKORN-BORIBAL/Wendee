"use strict";
// Turns a team, its needs and its rules into yes/no questions with counting rules.
//
// The main questions are "does person p work shift s on day d?". Every rule belongs to a group
// that a person understands ("three people on the night of the 5th", "Kaew's rest between
// shifts"), and every group has a switch, so that the solver can say which groups clash.

/** Days since 1970 for "2027-01-31"; no time zones involved. */
const dayNumber = (iso) => { const [y, m, d] = iso.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
/** 0 Monday ... 6 Sunday */
const weekday = (P, d) => (((dayNumber(P.start) + d + 3) % 7) + 7) % 7;
const minutes = (s) => s.to - s.from;
/** Touches the deep night (0:00 to 5:00) for three hours or more. */
const isNight = (s) => { let n = 0; for (const k of [0, 1440, 2880]) n = Math.max(n, Math.min(s.to, k + 300) - Math.max(s.from, k)); return n >= 180; };
/** Column of the needs table: 0 Monday ... 6 Sunday, 7 holiday. */
const kindOfDay = (P, d) => (P.holidays || []).includes(d) ? 7 : weekday(P, d);
const freeDay = (P, d) => kindOfDay(P, d) >= 5;
const cellOf = (P, p, d) => (P.cells || {})[`${p.id}:${d}`] || {};
const canDo = (p, s) => !p.not || !p.not.includes(s.id);
/** How many people a row of the needs table asks for on day d. */
function needOn(P, row, d) { const special = (P.special || {})[`${row.id}:${d}`]; return special !== undefined ? special : row.n[kindOfDay(P, d)]; }

/** The limit of shifts that is usual in this team: the middle one. null: most have none. */
const usualMax = (P) => { const l = P.people.map((p) => p.max ?? Infinity).sort((a, b) => a - b), m = l[l.length >> 1]; return Number.isFinite(m) ? m : null; };

/** Builds the problem. `ease` makes some groups negotiable for a price:
 *  {kind: price}, kinds: need, max, leave, lock. `goal`: "nice" or "near" (stay close to `near`). */
function build(P, { ease = {}, goal = "nice", near = null, from = 0, extra = 0 } = {}) {
  const people = [...P.people, ...Array.from({ length: extra }, (_, i) => ({ id: `+${i}`, name: `+${i + 1}`, tags: (P.tags || []).map((t) => t.id), max: usualMax(P), extra: true }))];
  const S = P.shifts, D = P.days, R = P.rules, night = S.map((s) => s.night ?? isNight(s));
  let nvars = 0;
  const rules = [], groups = [], costs = [], sums = [], marks = [];
  const fresh = () => nvars++;
  const yes = (v) => 2 * v, no = (v) => 2 * v + 1;
  /** terms: [literal or 0/1, coefficient]; sum >= b. Returns the number of the rule. */
  function rule(b, terms, group) {
    const t = [];
    for (const [l, a] of terms) { if (l === false || l === null) continue; if (l === true) b -= a; else t.push([l, a]); }
    // 8-hour shifts and 52 hours: that is 6 shifts, not six and a half
    let g = 0;
    for (const [, a] of t) { let p = Math.abs(a), q = g; while (q) [p, q] = [q, p % q]; g = p; }
    if (g > 1) { for (const q of t) q[1] /= g; b = Math.ceil(b / g); }
    if (group !== undefined && b > 0) t.push([no(groups[group].on), b]);
    // a rule in which negative terms could still break it needs a switch that covers them too
    if (group !== undefined) { const low = t.reduce((s, [l, a]) => s + (l === no(groups[group].on) ? 0 : Math.min(0, a)), 0); if (low < 0) { const k = t.findIndex(([l]) => l === no(groups[group].on)), more = Math.max(0, b) - low; if (k >= 0) t[k][1] = more; else t.push([no(groups[group].on), more]); } }
    rules.push([b, t]);
    return rules.length - 1;
  }
  const group = (kind, info) => { groups.push({ kind, ...info, on: fresh() }); return groups.length - 1; };
  /** n equal prices to pay one after the other, so that it does not matter which ones are paid. */
  const several = (n, cost, info) => { const v = Array.from({ length: n }, () => pay(cost, info)); for (let j = 1; j < n; j++) rule(0, [[yes(v[j - 1]), 1], [yes(v[j]), -1]]); return v.map((q) => [yes(q), 1]); };
  const pay = (cost, info) => { const v = fresh(); costs.push({ v, cost, ...info }); return v; };

  // ---- Who works what ----
  const x = people.map((p) => Array.from({ length: D }, () => S.map((s) => (canDo(p, s) ? fresh() : -1))));
  const shiftIndex = Object.fromEntries(S.map((s, i) => [s.id, i]));
  const past = (p, d) => { const b = (P.before || {})[p.id], id = b && b[b.length + d]; return id ? shiftIndex[id] : -1; };
  /** Does person i work shift s on day d? A literal, or a fact for days before the month. */
  const at = (i, d, s) => d < 0 ? past(people[i], d) === s : d >= D || x[i][d][s] < 0 ? false : yes(x[i][d][s]);
  const works = people.map((p, i) => Array.from({ length: D }, (_, d) => {
    const v = fresh(), own = S.map((_, s) => at(i, d, s)).filter((l) => l !== false);
    rule(0, [...own.map((l) => [l, 1]), [yes(v), -1]]);
    for (const l of own) rule(0, [[yes(v), 1], [l, -1]]);
    return v;
  }));
  const busy = (i, d) => d < 0 ? past(people[i], d) >= 0 : d >= D ? false : yes(works[i][d]);
  const free = (l) => (typeof l === "boolean" ? !l : l ^ 1);

  // ---- Needs ----
  // With `ease.need` a place may stay empty: somebody from outside comes. That person may also be
  // the leader who is missing, so a gap in a row with a tag costs nothing if the same shift has a
  // gap in the row for everybody.
  const plainRow = Object.fromEntries(P.need.filter((row) => !row.tag).map((row) => [row.shift, row])), open = {};
  const needs = P.need.map((row) => Array.from({ length: D }, (_, d) => {
    const n = needOn(P, row, d), s = shiftIndex[row.shift], who = people.map((p, i) => i).filter((i) => !row.tag || (people[i].tags || []).includes(row.tag));
    const terms = who.map((i) => [at(i, d, s), 1]).filter(([l]) => l !== false);
    let least = -1;
    if (n > 0) {
      const g = group("need", { row: row.id, shift: row.shift, tag: row.tag || null, day: d, n, able: terms.length });
      const info = { kind: "need", row: row.id, shift: row.shift, tag: row.tag || null, day: d }, plain = row.tag && plainRow[row.shift] && needOn(P, plainRow[row.shift], d) >= n;
      const gaps = !ease.need ? [] : plain ? Array.from({ length: n }, () => { const v = fresh(); marks.push({ v, cost: 0, ...info }); return [yes(v), 1]; }) : several(n, ease.need, info);
      if (ease.need) (open[`${row.shift}:${d}`] ||= []).push({ plain, tag: row.tag, gaps });
      least = rule(n, [...terms, ...gaps], g);
      // more people than can do it at all: say so in numbers instead of making it unsolvable twice
      if (rules[least][1].length === 1 && !ease.need) rules[least] = [1, [[no(groups[g].on), 1]]];
    }
    if (!row.tag && (row.over || 0) >= 0 && terms.length > n + (row.over || 0)) rule(-(n + (row.over || 0)), terms.map(([l, a]) => [l, -a]), group("over", { row: row.id, shift: row.shift, day: d, n: n + (row.over || 0) }));
    return least;
  }));

  for (const rows of Object.values(open)) { const all = rows.find((q) => !q.tag); for (const q of rows) if (q.plain) rule(0, [...all.gaps, ...q.gaps.map(([l]) => [l, -1])]); }

  // ---- Rules for every person ----
  const long = S.map((s) => minutes(s) >= 720), weeks = [], hours = new Map(), most = new Map();
  for (let d = -weekday(P, 0); d < D; d += 7) weeks.push(d);
  const restOf = [];
  people.forEach((p, i) => {
    const lim = { ...R, ...(p.rules || {}) }, once = {};
    const G = (kind, info = {}) => (once[kind + (info.week ?? "_")] ??= group(kind, { person: p.id, ...info }));
    // Rest: at the start of every shift, no other one may be running or just over.
    const slots = [];
    for (let d = -2; d < D; d++) S.forEach((s, k) => { if (at(i, d, k) !== false) slots.push({ d, k, from: d * 1440 + s.from, to: d * 1440 + s.to }); });
    for (const a of slots) {
      const clash = slots.filter((b) => b.from <= a.from && (b !== a) && a.from < b.to + lim.rest * 60 && (b.from < a.from || b.k < a.k));
      if (clash.length && (a.d >= 0 || clash.some((b) => b.d >= 0))) rule(-1, [a, ...clash].map((b) => [at(i, b.d, b.k), -1]), G("rest"));
      if (lim.afterNight && !night[a.k]) for (const b of slots) if (night[b.k] && b.to <= a.from && a.from < b.to + lim.afterNight * 60 && a.from >= b.to + lim.rest * 60 && a.d >= 0) rule(-1, [[at(i, a.d, a.k), -1], [at(i, b.d, b.k), -1]], G("afterNight"));
    }
    // Hours on one day, if two shifts on a day are possible at all.
    if (lim.dayHours && S.some((s, a) => S.some((t, b) => a !== b && t.from >= s.to + lim.rest * 60 && minutes(s) + minutes(t) > lim.dayHours * 60)) || S.some((s) => minutes(s) > lim.dayHours * 60))
      for (let d = 0; d < D; d++) rule(-lim.dayHours * 60, S.map((s, k) => [at(i, d, k), -minutes(s)]), G("dayHours"));
    weeks.forEach((w) => {
      if (!lim.weekHours) return;
      const t = [];
      for (let d = w; d < Math.min(D, w + 7); d++) S.forEach((s, k) => { const l = at(i, d, k); if (l !== false) t.push([l, -minutes(s)]); });
// What was worked before the month cannot be changed: if it was too much, nothing may be added.
      const old = -t.reduce((s, [l, a]) => s + (l === true ? a : 0), 0), top = Math.max(lim.weekHours * 60, old);
      if (-t.reduce((s, [, a]) => s + a, 0) > top) hours.set(`${i}:${w}`, rule(-top, t, G("weekHours", { week: w })));
    });
    const windows = (n, kind, per) => { if (n) for (let d = -n; d + n < D; d++) { const t = []; for (let k = d; k <= d + n; k++) t.push(...per(k)); if (t.some(([l]) => typeof l === "number")) rule(-n, t, G(kind)); } };
    windows(lim.run, "run", (d) => [[busy(i, d), -1]]);
    windows(lim.nights, "nights", (d) => S.map((_, k) => (night[k] ? [at(i, d, k), -1] : null)).filter(Boolean));
    windows(lim.longRun, "longRun", (d) => S.map((_, k) => (long[k] ? [at(i, d, k), -1] : null)).filter(Boolean));
    if (lim.weekendsOff) {
      const o = weeks.map((w) => [w + 5, w + 6]).filter(([a, b]) => a >= 0 && b < D).map(([a, b]) => { const v = fresh(); for (const d of [a, b]) rule(0, [[free(busy(i, d)), 1], [yes(v), -1]]); return [yes(v), 1]; });
      rule(Math.min(lim.weekendsOff, o.length), o, G("weekendsOff"));
    }
    const every = [];
    for (let d = 0; d < D; d++) S.forEach((_, k) => { const l = at(i, d, k); if (l !== false) every.push([l, 1]); });
    if (p.max !== undefined && p.max !== null) {
      const more = ease.max ? several(Math.min(12, D - p.max), ease.max, { kind: "max", person: p.id }) : [];
      most.set(i, rule(-p.max, [...every.map(([l]) => [l, -1]), ...more], G("max", { n: p.max })));
    }
    if (p.min) rule(p.min, every, G("min", { n: p.min }));
    if (lim.daysOff) rule(-(D - lim.daysOff), Array.from({ length: D }, (_, d) => [busy(i, d), -1]), G("daysOff"));
    restOf[i] = once.rest_;
    if (p.extra) return;
    // ---- What was said about single days ----
    for (let d = 0; d < D; d++) {
      const c = cellOf(P, p, d);
      if (c.leave) {
        const g = group("leave", { person: p.id, day: d }), give = ease.leave ? [[yes(pay(ease.leave, { kind: "leave", person: p.id, day: d })), 1]] : [];
        rule(0, [[yes(works[i][d]), -1], ...give], g);
      } else if (c.lock !== undefined) {
        const g = group("lock", { person: p.id, day: d, shift: c.lock }), give = ease.lock ? [[yes(pay(ease.lock, { kind: "lock", person: p.id, day: d })), 1]] : [];
        if (c.lock === null) rule(0, [[yes(works[i][d]), -1], ...give], g); else rule(1, [[at(i, d, shiftIndex[c.lock]), 1], ...give], g);
      }
    }
  });
  const index = Object.fromEntries(people.map((p, i) => [p.id, i]));
  for (const [kind, list] of [["apart", R.apart || []], ["together", R.together || []]])
    for (const [a, b] of list) {
      const i = index[a], k = index[b];
      if (i === undefined || k === undefined) continue;
      const g = group(kind, { person: a, other: b });
      for (let d = 0; d < D; d++) S.forEach((_, s) => { const l = at(i, d, s), m = at(k, d, s); if (l === false) return; if (kind === "apart") { if (m !== false) rule(-1, [[l, -1], [m, -1]], g); } else rule(0, [[m, 1], [l, -1]], g); });
    }

  // ---- Counting ahead ----
  const plainRules = rules.length, plainQuestions = nvars;
  // How often everybody works per week and in all, as questions of their own: k[j] means "at
  // least j + 1 times". They forbid nothing new, but let the solver see at once that 40 shifts
  // do not fit into 6 people. `only` is the group that makes `most` true, if it is not a plain fact.
  const count = (terms, most, only) => {
    const k = Array.from({ length: most }, fresh), n = terms.length;
    const up = rule(0, [...terms.map(([l]) => [l, -1]), ...k.map((v) => [yes(v), 1])], n > most ? only : undefined), down = rule(0, [...terms, ...k.map((v) => [yes(v), -1])]), order = [];
    for (let j = 1; j < most; j++) order.push(rule(0, [[yes(k[j - 1]), 1], [yes(k[j]), -1]]));
    k.forEach((v, j) => { rule(0, [...terms, [yes(v), -(j + 1)]]); if (n > j) rule(-j, [...terms.map(([l]) => [l, -1]), [yes(v), n - j]]); });
    return { k, up, down, order };
  };
  /** Adds up rules that are already there: true by itself, and checked by adding again. */
  const derive = (parts) => { rules.push(addRules(rules, parts)); sums.push([rules.length - 1, parts]); return rules.length - 1; };
  /** `limit` is a rule that says: `most` at the most. In terms of the counter c: not k[most]. */
  const cap = (limit, chain, c, most, weight = 1) => { if (most < c.k.length) derive([[limit, 1], ...chain.map((r) => [r, weight]), ...c.order.slice(0, most).map((r, j) => [r, weight * (j + 1)])]); };
  // at most one shift a day, because of the rest in between
  const single = people.map((p, i) => { const rest = (p.rules && p.rules.rest) ?? R.rest ?? 0; return restOf[i] !== undefined && !S.some((s, a) => S.some((t, b) => a !== b && t.from >= s.to + rest * 60)); });
  const unit = S.map(minutes).reduce((p, q) => { while (q) [p, q] = [q, p % q]; return p; }, 0);
  const equal = S.every((s) => minutes(s) === minutes(S[0])) ? minutes(S[0]) : 0, plain = P.need.map((row, r) => [row, r]).filter(([row]) => !row.tag);
  const weekly = people.map((p, i) => weeks.map((w) => {
    const t = [];
    for (let d = Math.max(0, w); d < Math.min(D, w + 7); d++) S.forEach((_, k) => { const l = at(i, d, k); if (l !== false) t.push([l, 1]); });
    if (!t.length) return null;
    const c = single[i] ? count(t, Math.min(t.length, Math.min(D, w + 7) - Math.max(0, w)), restOf[i]) : count(t, t.length), h = hours.get(`${i}:${w}`);
    if (h !== undefined && equal && w >= 0) cap(h, [c.down], c, Math.floor({ ...R, ...(p.rules || {}) }.weekHours * 60 / equal));
    return c;
  }));
  const monthly = people.map((p, i) => {
    const own = weekly[i].filter(Boolean), t = own.flatMap((c) => c.k.map((v) => [yes(v), 1]));
    if (!t.length) return null;
    const c = count(t, t.length);
    if (most.has(i)) cap(most.get(i), [c.down, ...own.map((q) => q.down)], c, p.max);
    return c;
  });
  // All that is asked for, against all that people can do; for everybody and for each tag.
  for (const tag of [null, ...new Set(P.need.map((row) => row.tag).filter(Boolean))]) {
    const own = people.map((_, i) => i).filter((i) => !tag || (people[i].tags || []).includes(tag)), rows = P.need.map((row, r) => [row, r]).filter(([row]) => (row.tag || null) === tag);
    const asked = (w, weight) => rows.flatMap(([row, r]) => { const o = []; for (let d = Math.max(0, w); d < Math.min(D, w + 7); d++) if (needs[r][d] >= 0) o.push([needs[r][d], weight(row)]); return o; });
    const total = weeks.map((w, k) => { const parts = asked(w, () => 1); return parts.length ? derive([...parts, ...own.map((i) => weekly[i][k]).filter(Boolean).map((c) => [c.up, 1])]) : -1; }).filter((r) => r >= 0);
    if (!total.length) continue;
    derive([...total.map((r) => [r, 1]), ...own.map((i) => monthly[i]).filter(Boolean).map((c) => [c.up, 1])]);
    if (own.every((i) => most.has(i))) derive([...weeks.flatMap((w) => asked(w, () => 1)), ...own.map((i) => [most.get(i), 1])]);
    weeks.forEach((w) => { const parts = asked(w, (row) => minutes(S[shiftIndex[row.shift]]) / unit), h = own.map((i) => hours.get(`${i}:${w}`)); if (parts.length && h.every((q) => q !== undefined)) derive([...parts, ...h.map((q) => [q, 1])]); });
  }

  const helped = [plainRules, rules.length, plainQuestions, nvars];
  // ---- What makes a roster nice ----
  if (goal === "nice") niceness();
  // Stay close to a roster that people already know: pay for every changed day, and a little for
  // every wish that was granted before and for every person who has to change anything. Days
  // before `from` are over.
  if (goal === "near") people.forEach((p, i) => {
    const who = pay(1, { kind: "changed", person: p.id });
    for (let d = 0; d < D; d++) {
      const was = [near[i] ? near[i][d] : null].flat(), v = d < from ? null : pay(100, { kind: "change", person: p.id, day: d }), wish = p.extra ? {} : cellOf(P, p, d);
      if (v !== null && wish.wish !== undefined && !wish.leave && wish.lock === undefined) {
        const l = wish.wish === null ? busy(i, d) ^ 1 : at(i, d, shiftIndex[wish.wish]);
        if (wish.wish === null ? !was.some((s) => s !== null) : was.includes(shiftIndex[wish.wish])) rule(1, [[l, 1], [yes(pay(4, { kind: "wish", person: p.id, day: d })), 1]]);
      }
      if (v !== null) rule(0, [[yes(who), 1], [yes(v), -1]]);
      S.forEach((_, s) => { const l = at(i, d, s), had = was.includes(s); if (l !== false) rule(had ? 1 : 0, [[l, had ? 1 : -1], ...(v === null ? [] : [[yes(v), 1]])]); });
    }
  });

  function niceness() {
    const share = people.map((p) => (p.share ?? 100) / 100);
    const fair = (kind, take, price) => {
      const total = plain.reduce((sum, [row]) => { for (let d = 0; d < D; d++) if (take(shiftIndex[row.shift], d)) sum += needOn(P, row, d); return sum; }, 0);
      const mine = people.map((p, i) => { const t = []; for (let d = 0; d < D; d++) S.forEach((_, s) => { const l = at(i, d, s); if (l !== false && take(s, d)) t.push([l, 1]); }); return t; });
      const all = mine.reduce((sum, t, i) => sum + (t.length && !people[i].extra ? share[i] : 0), 0);
      if (!total || !all) return;
      // Who had more last month gets less now. Whoever was not there counts as average.
      const known = people.map((p) => P.past && P.past[p.id] ? P.past[p.id][kind] : null), old = known.filter((v) => v !== null), mean = old.length ? old.reduce((q, v) => q + v, 0) / old.length : 0;
      const before = known.map((v, i) => (v ?? mean * share[i])), sumBefore = mine.reduce((q, t, i) => q + (t.length && !people[i].extra ? before[i] : 0), 0);
      mine.forEach((t, i) => {
        if (!t.length || people[i].extra) return;
        const aim = Math.max(0, (total + sumBefore) * share[i] / all - before[i]), high = Math.ceil(aim - 1e-9), low = Math.floor(aim + 1e-9), info = { kind: "fair", what: kind, person: people[i].id };
        const steps = (dir) => [1, 3, 6].map((f) => [yes(pay(price * f, { ...info, dir })), 1]).concat([[yes(pay(price * 30, { ...info, dir })), 40]]);
        rule(-high, [...t.map(([l]) => [l, -1]), ...steps(1)]);
        if (low > 0) rule(low, [...t, ...steps(-1)]);
      });
    };
    const F = P.fair || { all: true, night: true, free: true };
    if (F.all) fair("all", () => true, 4);
    if (F.night) fair("night", (s) => night[s], 6);
    if (F.free) fair("free", (s, d) => freeDay(P, d), 5);
    people.forEach((p, i) => {
      for (let d = 0; d < D; d++) {
        const c = cellOf(P, p, d);
        if (c.wish !== undefined && !c.leave && c.lock === undefined) {
          const v = pay(8, { kind: "wish", person: p.id, day: d, wish: c.wish });
          if (c.wish === null) rule(0, [[yes(v), 1], [yes(works[i][d]), -1]]); else rule(1, [[yes(v), 1], [at(i, d, shiftIndex[c.wish]), 1]]);
        }
        if (d + 1 >= D) continue;
        // a single day between two days off, a single day off between two shifts
        const a = busy(i, d - 1), b = busy(i, d), e = busy(i, d + 1);
        if (d > 0 || P.before) { rule(1, [[free(b), 1], [a, 1], [e, 1], [yes(pay(2, { kind: "lonely", person: p.id, day: d })), 1]]); rule(1, [[b, 1], [free(a), 1], [free(e), 1], [yes(pay(1, { kind: "shortRest", person: p.id, day: d })), 1]]); }
        // tomorrow earlier than today
        const back = []; S.forEach((s, m) => S.forEach((t, n) => { if (t.from < s.from && at(i, d, m) !== false && at(i, d + 1, n) !== false) back.push([at(i, d, m), at(i, d + 1, n)]); }));
        if (back.length) { const v = pay(1, { kind: "backwards", person: p.id, day: d }); for (const [l, m] of back) rule(-1, [[l, -1], [m, -1], [yes(v), 1]]); }
      }
    });
  }
  return { people, nvars, rules, groups, costs, marks, sums, x, works, helped };
}

/** Adds up rules (number, factor), putting equal questions together. */
function addRules(rules, parts) {
  let b = 0;
  const a = new Map();                                // question -> coefficient of "yes"
  for (const [r, f] of parts) {
    b += rules[r][0] * f;
    for (const [l, c] of rules[r][1]) { if (l & 1) b -= c * f; a.set(l >> 1, (a.get(l >> 1) || 0) + (l & 1 ? -c * f : c * f)); }
  }
  return [b, [...a].filter(([, c]) => c).map(([v, c]) => [2 * v, c])];
}
if (typeof module !== "undefined") module.exports = { build, addRules, usualMax, dayNumber, weekday, minutes, isNight, kindOfDay, freeDay, cellOf, canDo, needOn };
