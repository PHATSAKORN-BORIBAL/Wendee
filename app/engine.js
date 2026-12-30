"use strict";
// Drives the solver and the checker (core/*.c in WebAssembly): finds a roster, improves it,
// explains why there is none, looks for the smallest way out, repairs.

// What to try to do without first when looking for a small clash: what is hardest to understand.
const RANK = { max: 0, min: 1, over: 2, weekHours: 3, weekendsOff: 3, daysOff: 3, run: 4, nights: 4, longRun: 4, afterNight: 4, dayHours: 4, apart: 5, together: 5, rest: 6, lock: 7, leave: 8, need: 9 };

/** `wasm`: {solver, checker, bound} as compiled modules. */
function makeEngine(wasm, M) {
  const s = new WebAssembly.Instance(wasm.solver, {}).exports;
  let c = null, L = null;
  const clock = () => performance.now();

  /** Loads a problem. All groups are switched on by assumption when solving. */
  function load(B, prove = false) {
    s.w_reset(); s.w_prove(prove ? 1 : 0);
    for (let i = 0; i < B.nvars; i++) s.w_var();
    for (const [b, t] of B.rules) { s.w_begin(b); for (const [l, a] of t) s.w_term(l, a); s.w_end(0); }
  }
  const allOn = (B) => B.groups.map((g) => 2 * g.on);
  function solve(claims, conflicts, mayOverflow = false) {
    s.w_clear();
    for (const l of claims) s.w_assume(l);
    const r = s.w_solve(conflicts);
    if (r === -2 && !mayOverflow) throw new Error("out of memory");
    return r;
  }
  const core = () => Array.from({ length: s.w_core_size() }, (_, i) => s.w_core_at(i));
  const values = (B) => Uint8Array.from({ length: B.nvars }, (_, v) => s.w_value(v));
  /** Solves with small portions of work until an answer or the time is over (null). */
  function solveUntil(claims, end, portion = 3000) { for (;;) { const r = solve(claims, portion); if (r >= 0) return r; if (clock() > end) return null; } }

  const grid = (B, val, D) => B.people.map((_, i) => Array.from({ length: D }, (_, d) => { const o = []; B.x[i][d].forEach((v, k) => { if (v >= 0 && val[v]) o.push(k); }); return o.length > 1 ? o : o.length ? o[0] : null; }));
  const price = (B, val) => B.costs.reduce((sum, k) => sum + (val[k.v] ? k.cost : 0), 0);

  /** Looks for a sum of rules that shows: impossible, or not cheaper than some amount (core/bound.c).
   *  Returns the amount proven, in whole numbers, and how often each rule is taken: exact, whatever
   *  the search did. `stop`: a proof of this amount is enough. `off`: switches of groups to do without. */
  function bound(B, end, stop = Infinity, off = new Set()) {
    L ||= new WebAssembly.Instance(wasm.bound, {}).exports;
    const on = new Set(B.groups.map((g) => g.on)), [from, to, v0, v1] = B.helped, rows = [], name = new Int32Array(B.nvars).fill(-1), cost = [];
    let cols = 0;
    for (let v = 0; v < B.nvars; v++) if (!on.has(v) && !(v >= v0 && v < v1)) name[v] = cols++;
    L.l_reset(cols);
    B.rules.forEach(([b, t], r) => {
      if (r >= from && r < to) return;                 // counting ahead adds nothing here
      const o = [];
      if (off.size && t.some(([l]) => off.has(l >> 1))) return;
      for (let [l, a] of t) { if (l & 1) { b -= a; a = -a; } if (on.has(l >> 1)) b -= a; else o.push([name[l >> 1], a]); }
      for (const [v, a] of o) L.l_term(v, a);
      L.l_row(b); rows.push([r, b, o]);
    });
    if (!L.l_ok()) return { value: 0, parts: [] };
    for (const k of B.costs) { L.l_cost(name[k.v], k.cost); cost[name[k.v]] = k.cost; }
    L.l_begin();
    let best = { value: 0, parts: [] }, seen = 0, same = 0;
    const free = !B.costs.length;
    while (clock() < end && best.value < stop) {
      const w = L.l_run(200, free ? 1e-4 : 1e15);
      if (!(w > 1e-4)) { if (++same > (free ? 40 : 20)) break; continue; }
      if (w > seen + 1e-3 * Math.max(1, seen) || free) {
        const f = rows.map((_, i) => L.l_factor(i)), most = Math.max(...f);
        for (const F of [1, 2, 4, 10, 30, 100, 300, 1000, 1e4, 1e5]) {
          const scale = free ? F / most : F, at = new Float64Array(cols), parts = [];
          let sum = 0;
          rows.forEach(([r, b, o], i) => { const m = Math.round(f[i] * scale); if (m) { parts.push([r, m]); sum += m * b; for (const [v, a] of o) at[v] += m * a; } });
          let size = Math.abs(sum);
          for (let v = 0; v < cols; v++) { const q = at[v] - (cost[v] || 0) * (free ? 0 : F); size += Math.abs(at[v]); if (q > 0) sum -= q; }
          if (size > 2 ** 29) break;
          const value = free ? (sum > 0 ? Infinity : 0) : Math.ceil(sum / F);
          if (value > best.value) best = { value, parts, F: free ? 0 : F };
          if (free && value) break;
        }
        same = w > seen + 1e-3 * Math.max(1, seen) ? 0 : same + 1; seen = Math.max(seen, w);
      } else if (++same > 6) break;
    }
    best.lean = Float64Array.from(name, (j) => j < 0 ? 0 : L.l_answer(j));
    return best;
  }
  /** Has the checker add up such a sum. For costs it is told that somebody claims to need only
   *  value - 1, and must find that impossible. */
  function checkSum(B, found, value = found.value) {
    const groups = new Map(B.groups.map((g) => [g.on, g])), claims = new Set(), rules = [], sum = [];
    for (const [r, m] of found.parts) { for (const [l] of B.rules[r][1]) if (groups.has(l >> 1)) claims.add(l ^ (l & 1)); rules.push({ rule: B.rules[r] }); sum.push([rules.length, m]); }
    if (found.F) { const total = B.costs.reduce((q, k) => q + k.cost, 0); rules.push({ rule: [total - (value - 1), B.costs.map((k) => [2 * k.v + 1, k.cost])] }); sum.push([rules.length, found.F]); }
    rules.push({ parts: sum });
    const all = [...claims];
    return check(rules, Int32Array.from([all.length, ...all.map((l) => l ^ 1), 1, rules.length]), all) === 0;
  }
  /** Leaves groups out of an impossible sum as long as it stays impossible. */
  function shrink(B, parts) {
    const owner = new Map(B.groups.map((g, i) => [g.on, i])), by = new Map(), at = new Map();
    let sum = 0;
    const add = (r, m, dir) => { let [b, t] = B.rules[r]; let gain = 0; for (let [l, a] of t) { if (l & 1) { b -= a; a = -a; } const v = l >> 1; if (owner.has(v)) { b -= a; continue; } const was = at.get(v) || 0, now = was + dir * m * a; at.set(v, now); gain -= Math.max(0, now) - Math.max(0, was); } sum += dir * m * b + gain; };
    for (const [r, m] of parts) { const s1 = B.rules[r][1].find(([l]) => owner.has(l >> 1)), g = s1 ? owner.get(s1[0] >> 1) : -1; by.set(g, [...(by.get(g) || []), [r, m]]); add(r, m, 1); }
    const size = (g) => by.get(g).reduce((q, [, m]) => q + m, 0);
    for (const g of [...by.keys()].filter((q) => q >= 0).sort((p, q) => RANK[B.groups[p].kind] - RANK[B.groups[q].kind] || size(p) - size(q))) {
      for (const [r, m] of by.get(g)) add(r, m, -1);
      if (sum > 0) by.delete(g); else for (const [r, m] of by.get(g)) add(r, m, 1);
    }
    return { groups: [...by.keys()].filter((g) => g >= 0), parts: [...by.values()].flat() };
  }

  /** Claims that keep the roster `best` except for some days or some people. */
  function part(B, best, D, size, random) {
    const byDays = random() < 0.6, n = byDays ? D : B.people.length, claims = [];
    const len = Math.min(n, Math.max(2, Math.round(n * size * (0.6 + 0.8 * random())))), a = Math.floor(random() * (n - len + 1)), pick = byDays ? null : new Set([...Array(n).keys()].map((i) => [random(), i]).sort((p, q) => p[0] - q[0]).slice(0, len).map((p) => p[1]));
    B.x.forEach((row, i) => { if (pick && pick.has(i)) return; row.forEach((day, d) => { if (byDays && d >= a && d < a + len) return; day.forEach((v) => { if (v >= 0) claims.push(2 * v + (best[v] ? 0 : 1)); }); }); });
    return claims;
  }

  /** For repairs: thinks again about a few people, one of them somebody whose days have changed,
   *  over some days. `size` 0.08 .. 0.9 */
  function partOfChanges(B, best, like, from, D, size, random) {
    const changed = B.x.map((row, i) => row.some((day, d) => d >= from && day.some((v, k) => v >= 0 && best[v] !== ([like[i][d]].flat().includes(k) ? 1 : 0)))), claims = [];
    const some = changed.map((c, i) => c ? i : -1).filter((i) => i >= 0), n = B.people.length, pick = new Set();
    const many = Math.max(3, Math.round(n * size * (0.7 + random())));
    while (some.length && pick.size < Math.min(many * 0.6, some.length)) pick.add(some[Math.floor(random() * some.length)]);
    while (pick.size < Math.min(n, many)) pick.add(Math.floor(random() * n));
    const all = random() < 0.4, len = all ? D : Math.max(4, Math.round((D - from) * (0.3 + 0.5 * random()))), a = all ? 0 : from + Math.floor(random() * Math.max(1, D - from - len + 1));
    B.x.forEach((row, i) => row.forEach((day, d) => { if (pick.has(i) && d >= a && d < a + len) return; day.forEach((v) => { if (v >= 0) claims.push(2 * v + (best[v] ? 0 : 1)); }); }));
    return claims;
  }

  /** The best roster found by `end`. tell({grid, cost}) after every improvement. */
  function improve(P, B, end, tell = () => {}, random = Math.random) {
    const on = allOn(B), D = P.days;
    // Begin with the wish that nothing has to be paid: that leads to good rosters early.
    for (const k of B.costs) s.w_like(k.v, 1 + k.cost / 10);
    let r = solveUntil(on, end);
    if (r !== 1) return { state: r === 0 ? "impossible" : "unknown", core: r === 0 ? core() : null };
    let best = values(B), cost = price(B, best), proven = false;
    const total = B.costs.reduce((sum, k) => sum + k.cost, 0);
    tell({ grid: grid(B, best, D), cost });
    s.w_begin(total - cost + 1);
    for (const k of B.costs) s.w_term(2 * k.v + 1, k.cost);
    const goal = s.w_end(1);
    const better = () => {                          // take over what the solver has just found
      best = values(B);
      const now = price(B, best);
      s.w_tighten(goal, cost - now); cost = now;
      tell({ grid: grid(B, best, D), cost });
    };
    // Ask for the ideal straight away, the most important wishes first: "nobody has a night
    // more than others, is that possible?" If not, the solver names wishes that clash, and
    // the cheapest of them is given up.
    const LEVELS = [(k) => k.kind === "fair" && k.cost >= 100, (k) => k.kind === "fair" && k.cost >= 12, (k) => k.kind === "fair", (k) => k.kind === "wish", (k) => k.kind === "lonely", () => true];
    const kept = new Set(), given = new Set(), byLiteral = new Map(B.costs.map((k) => [2 * k.v + 1, k]));
    for (const level of LEVELS) {
      let ask = B.costs.filter((k) => level(k) && !kept.has(k) && !given.has(k)), patience = 6, budget = 5000;
      while (ask.length && clock() < end) {
        for (let v = 0; v < B.nvars; v++) s.w_phase(v, best[v]);
        for (const k of B.costs) s.w_phase(k.v, 0);
        const wishes = [...on, ...[...kept, ...ask].map((k) => 2 * k.v + 1)];
        s.w_wander(1); r = -1;
        for (let done = 0; r === -1 && done < budget && clock() < end; done += 5000) r = solve(wishes, 5000);
        s.w_wander(0);
        if (r === 1) { if (price(B, values(B)) < cost) better(); for (const k of ask) kept.add(k); break; }
        if (r === 0) {
          const clash = core().map((l) => byLiteral.get(l)).filter(Boolean);
          if (!clash.length) break;                  // cannot be better than what we have
          const least = Math.min(...clash.map((k) => k.cost)), k = clash.find((q) => q.cost === least);
          given.add(k); kept.delete(k); ask = ask.filter((q) => q !== k);
        } else if (budget < 20000) budget *= 4;       // look longer before asking for less
        else if (--patience > 0) ask = ask.filter(() => random() < 0.6);
        else break;
      }
    }
    let size = 0.22, failed = 0, full = 2000;
    while (clock() < end && cost > 0) {
      const whole = failed > 0 && failed % 12 === 0, claims = [...on];
      if (!whole) {                                   // keep most of the roster, think again about a part
        claims.push(...part(B, best, D, size, random));
      }
      for (let v = 0; v < B.nvars; v++) s.w_phase(v, best[v]);
      for (const k of B.costs) s.w_phase(k.v, 0);
      r = solve(claims, whole ? full : 1500);
      if (r === 1) {
        better(); failed = 0;
      } else {
        failed++;
        if (whole && r === 0) { proven = true; break; }
        if (whole) full = Math.min(60000, full * 1.6);
        if (r === 0) size = Math.min(0.9, size * 1.04); else size = Math.max(0.08, size * 0.96);
      }
    }
    return { state: "done", grid: grid(B, best, D), cost, proven: proven || cost === 0, paid: B.costs.filter((k) => best[k.v]) };
  }

  /** Asks for a roster in which nothing has to be paid for. As long as that is impossible, the
   *  solver names wishes that clash, and one of them is given up. Ends with 1 (found) or null. */
  function giveUp(B, on, end, random) {
    const byLiteral = new Map(B.costs.map((k) => [2 * k.v + 1, k])), ask = new Set(B.costs.filter((k) => k.kind !== "changed")), moved = new Map();
    let patience = 20;
    while (clock() < end) {
      const r = solve([...on, ...[...ask].map((k) => 2 * k.v + 1)], 3000);
      if (r === 1) return 1;
      if (r === 0) {
        const clash = core().map((l) => byLiteral.get(l)).filter(Boolean);
        if (!clash.length) return 0;
        const least = Math.min(...clash.map((k) => k.cost)), can = clash.filter((k) => k.cost === least), before = can.filter((k) => moved.has(k.person)), from = before.length ? before : can, k = from[Math.floor(random() * from.length)];
        ask.delete(k); moved.set(k.person, true);
      } else if (--patience < 0) return null;
      else { const rest = [...ask]; for (let i = 0; i < 1 + rest.length * 0.02; i++) ask.delete(rest[Math.floor(random() * rest.length)]); }
    }
    return null;
  }

  /** For prices that are all equal: climbs from below. Nothing may be paid at first. Every time that
   *  is impossible, the solver names payments of which at least one is necessary; they join the set
   *  `open`, of which one more may be made. The first roster found is the cheapest.
   *  Returns {low, found}; nothing cheaper than `low` exists. `trace` tells how it went. */
  function climb(B, on, floor, end) {
    const byLiteral = new Map(B.costs.map((k) => [2 * k.v + 1, k])), unit = B.costs[0].cost, open = new Set(floor >= 8 ? B.costs : []), trace = [];
    let low = floor >= 8 ? floor : 0;
    while (clock() < end) {
      const closed = B.costs.filter((k) => !open.has(k)).map((k) => 2 * k.v + 1), claims = [...on, ...closed];
      let sw = -1;
      if (open.size > low) {
        sw = s.w_var(); s.w_begin(open.size - low);
        for (const k of open) s.w_term(2 * k.v + 1, 1);
        s.w_term(2 * sw + 1, open.size - low); s.w_end(0); claims.push(2 * sw);
      }
      let r = -1;
      while (r === -1 && clock() < end) r = solve(claims, 3000);
      if (r === 1) return { low: low * unit, found: true, trace };
      if (r !== 0) break;
      let clash = core();
      for (let k = 0; k < 4 && clash.length > 3; k++) { if (solve(clash, 1000) !== 0) break; const less = core(); if (less.length >= clash.length) break; clash = less; }
      const more = clash.map((l) => byLiteral.get(l)).filter(Boolean);
      if (!more.length && !clash.includes(2 * sw)) return { low: Infinity, found: false, trace };
      trace.push({ open: [...open], more, low });
      for (const k of more) open.add(k);
      low++;
    }
    return { low: low * unit, found: false, trace };
  }

  /** The cheapest solution, proven if time allows. For problems whose costs are few kinds of
   *  equal size (ways out, repairs). */
  function cheapest(P, B, end, tell = () => {}, random = Math.random, like = null, from = 0) {
    const on = allOn(B), D = P.days, floor = bound(B, Math.min(end, clock() + 3000));
    if (floor.lean) for (let v = 0; v < B.nvars; v++) s.w_phase(v, floor.lean[v] > 0.5 ? 1 : 0);
    for (const k of B.costs) s.w_phase(k.v, 1);        // begin by paying for everything
    let r = null, under = null;
    if (!like && B.costs.length && B.costs.every((k) => k.cost === B.costs[0].cost)) {
      for (const k of B.costs) s.w_phase(k.v, 0);
      under = climb(B, on, floor.value / B.costs[0].cost, clock() + (end - clock()) * 0.6);
      if (under.found) { const best = values(B); return { state: "done", grid: grid(B, best, D), cost: price(B, best), proven: true, low: price(B, best), floor, trace: under.trace, paid: [...B.costs, ...B.marks].filter((k) => best[k.v]) }; }
      if (under.low === Infinity) return { state: "impossible" };
      for (const k of B.costs) s.w_phase(k.v, 1);
    }
    if (like) {                                        // or begin with a roster that is nearly right
      B.x.forEach((row, i) => row.forEach((day, d) => day.forEach((v, k) => { if (v >= 0) s.w_phase(v, like[i] && [like[i][d]].flat().includes(k) ? 1 : 0); })));
      for (const k of B.costs) s.w_phase(k.v, 0);
      r = giveUp(B, on, Math.min(end, clock() + (end - clock()) * 0.4), random);
    }
    if (r === null) { s.w_wander(1); r = solveUntil(on, end); s.w_wander(0); }
    if (r !== 1) return { state: r === 0 ? "impossible" : "unknown" };
    let best = values(B), cost = price(B, best), low = Math.max(floor.value, under ? under.low : 0);
    const total = B.costs.reduce((sum, k) => sum + k.cost, 0);
    s.w_begin(total - cost + 1);
    for (const k of B.costs) s.w_term(2 * k.v + 1, k.cost);
    const goal = s.w_end(1), better = () => { best = values(B); const now = price(B, best); s.w_tighten(goal, cost - now); cost = now; tell(cost); };
    tell(cost);
    const phases = () => { for (let v = 0; v < B.nvars; v++) s.w_phase(v, best[v]); for (const k of B.costs) s.w_phase(k.v, 0); };
    let size = 0.3, whole = 1500, miss = 0;
    while (cost > low && clock() < end) {
      // the whole question: is there anything cheaper?
      phases();
      r = solve(on, whole);
      if (r === 1) { better(); miss = 0; continue; }
      if (r === 0) { low = cost; break; }
      whole = Math.min(200000, whole * 1.5);
      // a part of the roster again
      for (let k = 0; k < 6 && clock() < end; k++) {
        const claims = [...on, ...(like && k % 4 ? partOfChanges(B, best, like, from, D, size, random) : part(B, best, D, size, random))];
        phases();
        r = solve(claims, 1500);
        if (r === 1) { better(); miss = 0; } else { miss++; if (r === 0) size = Math.min(0.9, size * 1.04); else size = Math.max(0.08, size * 0.96); }
      }
    }
    return { state: "done", grid: grid(B, best, D), cost, proven: cost <= low, low, floor, paid: [...B.costs, ...B.marks].filter((k) => best[k.v]) };
  }

  /** A smallest set of groups that clash: without any one of them the rest would be possible. */
  function reasons(B, first, end) {
    const byOn = new Map(B.groups.map((g, i) => [g.on, i]));
    // Only these groups are switched on, all others are switched off.
    const only = (list) => { const on = new Set(list); return B.groups.map((g, i) => 2 * g.on + (on.has(i) ? 0 : 1)); };
    let left = first.map((l) => byOn.get(l >> 1)).filter((i) => i !== undefined);
    // try to do without what is hardest to understand first
    const order = [...left].sort((a, b) => RANK[B.groups[a].kind] - RANK[B.groups[b].kind]);
    let sharp = true;
    const needed = new Set();
    for (const g of order) {
      if (!left.includes(g) || needed.has(g)) continue;
      const rest = left.filter((i) => i !== g), r = clock() < end ? solve(only(rest), 30000) : -1;
      if (r === 0) { const k = new Set(core().map((l) => byOn.get(l >> 1))); left = rest.filter((i) => k.has(i) || needed.has(i)); } else { needed.add(g); if (r < 0) sharp = false; }
    }
    return { groups: left, sharp };
  }

  /** Solves again with only these groups, writes down every step, and has the checker follow.
   *  Several tries, because a short proof is a matter of luck. `claimed`: one more rule, which
   *  somebody claims can be obeyed too. */
  function prove(B, chosen, end, random = Math.random, claimed = null) {
    const claims = chosen.map((i) => 2 * B.groups[i].on), used = new Set(chosen.map((i) => B.groups[i].on)), off = new Set(B.groups.filter((g) => !used.has(g.on)).map((g) => 2 * g.on + 1));
    // Rules of groups that are switched off have nothing to say and are left out.
    const derived = new Map(B.sums.map(([r, parts]) => [r, parts])), number = new Map(), rules = [];
    B.rules.forEach(([b, t], r) => {
      if (derived.has(r)) { const parts = derived.get(r).filter(([q]) => number.has(q)); rules.push({ rule: M.addRules(rules.map((q) => q.rule), parts.map(([q, f]) => [number.get(q) - 1, f])), parts: parts.map(([q, f]) => [number.get(q), f]) }); }
      else if (!t.some(([l]) => off.has(l))) rules.push({ rule: [b, t] }); else return;
      number.set(r, rules.length);
    });
    if (claimed) rules.push({ rule: claimed });
    let best = null;
    for (let turn = 0; turn < 8 && (turn === 0 || clock() < end) && !(best && best.steps < 40); turn++) {
      s.w_reset(); s.w_prove(1);
      for (let i = 0; i < B.nvars; i++) s.w_var();
      for (const { rule: [b, t] } of rules) { s.w_begin(b); for (const [l, a] of t) s.w_term(l, a); s.w_end(0); }
      if (turn) for (let v = 0; v < B.nvars; v++) s.w_like(v, random());
      let r = -1;
      const limit = best ? 2 * best.conflicts + 50 : 150000;
      for (let done = 0; r === -1 && done < limit && clock() < end; done += 3000) r = solve(claims, Math.min(3000, limit), true);
      if (r === 1) return { ok: false, why: "possible" };
      if (r !== 0) continue;
      const all = new Int32Array(s.memory.buffer, s.w_proof(), s.w_proof_size()).slice(), short = shorten(all, rules.length);
      if (!best || short.steps < best.steps) best = { ...short, conflicts: s.w_conflicts() };
    }
    if (!best) return { ok: false, why: "time" };
    return { ok: check(rules, best.proof, claims) === 0, steps: best.steps, rules: rules.length, proof: best.proof };
  }
  /** Keeps only the steps that the last one needs, directly or indirectly. */
  function shorten(all, given) {
    const at = [], keep = [];
    for (let i = 0; i < all.length; i += all[i] + all[i + all[i] + 1] + 2) at.push(i);
    keep[at.length - 1] = true;
    for (let k = at.length - 1; k >= 0; k--) if (keep[k]) { const n = all[at[k]], h = all[at[k] + n + 1]; for (let q = 0; q < h; q++) { const from = all[at[k] + n + 2 + q] - given - 1; if (from >= 0) keep[from] = true; } }
    const out = [], renamed = [];
    let steps = 0;
    at.forEach((i, k) => {
      if (!keep[k]) return;
      const n = all[i], h = all[i + n + 1];
      renamed[k] = given + ++steps;
      for (let q = 0; q < n + 2; q++) out.push(all[i + q]);
      for (let q = 0; q < h; q++) { const r = all[i + n + 2 + q]; out.push(r <= given ? r : renamed[r - given - 1]); }
    });
    return { proof: Int32Array.from(out), steps };
  }
  /** 0 if the checker accepts the proof. Sums of rules are added up by the checker itself. */
  function check(rules, proof, claims) {
    c ||= new WebAssembly.Instance(wasm.checker, {}).exports;
    c.c_reset();
    for (const q of rules) {
      if (q.parts) { c.c_sum_begin(); for (const [r, f] of q.parts) c.c_sum_add(r, f); c.c_sum_end(); }
      else { c.c_begin(q.rule[0]); for (const [l, a] of q.rule[1]) c.c_term(l, a); c.c_end(); }
    }
    if (proof.length + claims.length > c.c_room()) return -1;
    const at = c.c_buffer();
    new Int32Array(c.memory.buffer, at, proof.length).set(proof);
    new Int32Array(c.memory.buffer, at + 4 * proof.length, claims.length).set(claims);
    return c.c_check(at, proof.length, at + 4 * proof.length, claims.length);
  }
  /** Does the checker agree that nothing cheaper than `cost` exists? */
  function certify(B, cost, floor, end, random) {
    if (cost <= 0) return true;
    if (floor && floor.value >= cost && checkSum(B, floor, cost)) return true;
    if (clock() > end) return false;
    const total = B.costs.reduce((q, k) => q + k.cost, 0);
    return prove(B, B.groups.map((_, i) => i), end, random, [total - (cost - 1), B.costs.map((k) => [2 * k.v + 1, k.cost])]).ok;
  }
  /** Does the checker agree that P is impossible? */
  function refuted(P, ms) {
    const B = M.build(P, { goal: "" }), end = clock() + ms, sum = bound(B, clock() + ms / 2);
    return sum.value ? checkSum(B, sum) : prove(B, B.groups.map((_, i) => i), end).ok;
  }

  // ---- What the app asks for ------------------------------------------------------------------

  /** A roster, or the reasons why there is none.
   *  tell({grid, cost}) after every better roster. */
  function make(P, ms, tell, random, like = null) {
    const B = M.build(P), end = clock() + ms;
    load(B); s.w_wander(1);
    if (like) B.x.forEach((row, i) => row.forEach((day, d) => day.forEach((v, k) => { if (v >= 0) s.w_phase(v, like[i] && [like[i][d]].flat().includes(k) ? 1 : 0); })));
    let r = solveUntil(allOn(B), Math.min(end, clock() + 400));
    if (r === null) { if (bound(M.build(P, { goal: "" }), Math.min(end, clock() + 2500)).value) r = 0; else r = solveUntil(allOn(B), end); }
    s.w_wander(0);
    if (r === null) return { state: "unknown" };
    if (r === 0) return { state: "impossible", why: why(P, clock() + 8000, random) };
    const best = improve(P, B, Math.max(end, clock() + 300), tell, random);
    if (best.state === "done") {
      const floor = best.cost ? bound(B, clock() + 1500) : null;
      best.low = floor ? floor.value : 0; best.proven ||= best.cost <= best.low;
      best.checked = best.proven && certify(B, best.cost, floor, clock() + 1500, random);
    }
    return best;
  }

  /** Which rules clash, as few as possible, and whether the checker agrees. Two ways of looking
   *  for them: a sum of rules, and a search; the shorter answer wins. */
  function why(P, end, random = Math.random) {
    const B = M.build(P, { goal: "" }), left = (part) => clock() + (end - clock()) * part, found = [];
    let sum = bound(B, left(0.3));
    // Do without whole kinds of rules if possible: "too few people" is easier to understand than
    // the same with 40 days of leave thrown in.
    const off = new Set(), owner = new Map(B.groups.map((g) => [g.on, g]));
    if (sum.value) for (const kind of ["min", "over", "weekendsOff", "daysOff", "afterNight", "longRun", "nights", "run", "apart", "together", "weekHours", "dayHours", "lock", "leave", "max", "rest"]) {
      if (!sum.parts.some(([r]) => B.rules[r][1].some(([l]) => owner.get(l >> 1)?.kind === kind))) continue;
      const more = new Set([...off, ...B.groups.filter((g) => g.kind === kind).map((g) => g.on)]), again = bound(B, Math.min(left(0.6), clock() + 500), Infinity, more);
      if (again.value) { sum = again; for (const v of more) off.add(v); }
    }
    if (sum.value) { const cut = shrink(B, sum.parts); found.push({ groups: cut.groups, parts: cut.parts }); }
    load(B); s.w_wander(1);
    const r = solveUntil(allOn(B), sum.value ? Math.min(left(0.3), clock() + 700) : left(0.6)); s.w_wander(0);
    if (r === 1) return null;
    if (r === 0 && !(sum.value && core().length > 60)) found.push(reasons(B, core(), left(0.5)));
    if (sum.value && found[0].groups.length < 80) { const again = reasons(B, found[0].groups.map((g) => 2 * B.groups[g].on), left(0.5)); if (again.groups.length < found[0].groups.length) found.push(again); else found[0].sharp = again.sharp; }
    if (!found.length) return { groups: [], sharp: false, proof: { ok: false, why: "time" } };
    found.sort((a, b) => a.groups.length - b.groups.length);
    for (const f of found) {
      f.proof = f.parts ? { ok: checkSum(B, { parts: f.parts, F: 0 }), steps: 1, rules: f.parts.length } : prove(B, f.groups, Math.max(end, clock() + 1500), random);
      if (f.proof.ok) return { groups: f.groups.map((g) => B.groups[g]), sharp: !!f.sharp, proof: f.proof };
    }
    return { groups: found[0].groups.map((g) => B.groups[g]), sharp: !!found[0].sharp, proof: found[0].proof };
  }

  /** The smallest change of one kind that makes a roster possible: need (places left empty), max
   *  (shifts beyond somebody's limit), leave (days of leave given up), lock, or people (more of
   *  them). `low` is what has been proven to be necessary. */
  function wayOut(P, kind, ms, random) {
    const end = clock() + ms;
    if (kind === "people") {
      let low = 1;
      for (let n = 1; n <= 40; n++) {
        const B = M.build(P, { extra: n, goal: "" });
        if (bound(B, Math.min(end, clock() + 1200)).value) { low = n + 1; continue; }
        load(B); s.w_wander(1);
        const r = solveUntil(allOn(B), Math.min(end, clock() + Math.max(1500, ms / 4)));
        s.w_wander(0);
        if (r === 1) { const g = grid(B, values(B), P.days); return { kind, state: "done", cost: n, low, proven: low === n, checked: low === n && refuted({ ...P, people: [...P.people, ...M.build(P, { extra: n - 1, goal: "" }).people.slice(P.people.length)] }, 2500), grid: g }; }
        if (r === 0 && low === n) low = n + 1;
        if (clock() > end) break;
      }
      return { kind, state: "unknown", low };
    }
    const B = M.build(P, { ease: { [kind]: 1 }, goal: "" });
    load(B);
    const w = cheapest(P, B, end, () => {}, random);
    if (w.state === "done") w.checked = w.proven && certify(B, w.cost, w.floor, clock() + 3000, random);
    delete w.floor; delete w.trace;
    return { kind, ...w };
  }

  /** Changes a roster that everybody knows as little as possible, from day `from` on. If nobody can
   *  step in, places stay empty rather than breaking a rule. */
  function repair(P, old, from, ms, random) {
    const end = clock() + ms;
    for (const ease of [{}, { need: 4000 }]) {
      const B = M.build(P, { goal: "near", near: old, from, ease });
      load(B);
      const w = cheapest(P, B, ease.need ? end : clock() + ms * 0.7, () => {}, random, old, from);
      if (w.state === "done") { const checked = w.proven && certify(B, w.cost, w.floor, clock() + 1500, random); delete w.floor; return { checked, ...w, gaps: w.paid.filter((k) => k.kind === "need" && k.cost), changes: w.paid.filter((k) => k.kind === "change").length }; }
    }
    return { state: "impossible" };
  }
  const possible = (P, ms) => {
    const B = M.build(P, { goal: "" }), end = clock() + ms;
    if (bound(B, Math.min(end, clock() + 1000)).value) return 0;
    load(B); s.w_wander(1); const r = solveUntil(allOn(B), end); s.w_wander(0);
    return r;
  };
  /** Which single rule, loosened by one notch, would be enough? Only rules that are customs: hours
   *  of work and rest are the law's. tell({rule, from, to}) */
  function loosen(P, ms, tell) {
    const R = P.rules, tries = [["run", R.run && R.run < 6 ? R.run + 1 : 0], ["nights", R.nights ? R.nights + 1 : 0], ["weekendsOff", R.weekendsOff ? R.weekendsOff - 1 || null : 0], ["daysOff", R.daysOff ? R.daysOff - 1 || null : 0], ["afterNight", R.afterNight ? null : 0]].filter(([, to]) => to !== 0);
    for (const [rule, to] of tries) if (possible({ ...P, rules: { ...R, [rule]: to } }, ms / tries.length) === 1) tell({ kind: "rule", rule, from: R[rule], to, state: "done", cost: 1 });
  }
  /** The smallest team that could do the work if everybody could do everything, without leave. */
  function smallest(P, ms) {
    const end = clock() + ms, max = M.usualMax(P) ?? P.days, tags = (P.tags || []).map((t) => t.id);
    const team = (n) => ({ ...P, people: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, name: "", tags, not: [], max })), cells: {}, before: {}, past: {}, rules: { ...P.rules, apart: [], together: [] } });
    const work = P.need.filter((r) => !r.tag).reduce((q, r) => { for (let d = 0; d < P.days; d++) q += M.needOn(P, r, d); return q; }, 0);
    let sure = true;
    for (let n = Math.max(1, Math.ceil(work / Math.max(1, max))); n < 150; n++) {      // fewer: not enough hands, whatever the rules
      const r = possible(team(n), Math.max(1200, Math.min(end - clock(), ms / 3)));
      if (r === 1) { const least = Math.ceil(work / Math.max(1, max)); return { n, proven: sure, checked: sure && (n <= least || refuted(team(n - 1), 3000)) }; }
      if (r === null) { sure = false; if (clock() > end) return null; }
    }
    return null;
  }
  return { make, why, wayOut, repair, loosen, smallest, s, load, solve, solveUntil, improve, cheapest, reasons, prove, check, bound, checkSum, shrink, core, values, grid, allOn, clock };
}
if (typeof module !== "undefined") module.exports = { makeEngine };
