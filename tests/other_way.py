"""A second, separate translation of a roster problem, written from docs/RULES and not from
app/model.js: one integer programme for the solver HiGHS (scipy), and a plain checker that counts
the finished roster. Used to find out whether the app and this file ever disagree."""
import datetime, sys, json
import numpy as np
from scipy.optimize import milp, LinearConstraint, Bounds
from scipy.sparse import coo_matrix


class Team:
    def __init__(self, P):
        self.P, self.days = P, P["days"]
        self.first = datetime.date.fromisoformat(P["start"])
        self.shifts = {s["id"]: s for s in P["shifts"]}

    def date(self, d): return self.first + datetime.timedelta(days=d)
    def night(self, s):
        if s.get("night") is not None: return s["night"]
        # at least three of the hours between midnight and five, on any one night
        return max(sum(1 for m in range(s["from"], s["to"]) if k * 1440 <= m < k * 1440 + 300) for k in range(3)) >= 180
    def asked(self, row, d):
        special = self.P.get("special") or {}
        if f"{row['id']}:{d}" in special: return special[f"{row['id']}:{d}"]
        return row["n"][7 if d in (self.P.get("holidays") or []) else self.date(d).weekday()]
    def rule(self, p, name): return {**self.P["rules"], **(p.get("rules") or {})}.get(name)
    def cell(self, p, d): return (self.P.get("cells") or {}).get(f"{p['id']}:{d}", {})
    def before(self, p, d):
        b = (self.P.get("before") or {}).get(p["id"]) or []
        return b[len(b) + d] if -len(b) <= d < 0 else None


def complaints(P, roster):
    """roster[p][d]: list of shift ids. Every broken rule as a tuple (kind, ...)."""
    T, out = Team(P), []
    for row in P["need"]:
        for d in range(T.days):
            n = T.asked(row, d)
            have = sum(row["shift"] in roster[i][d] for i, p in enumerate(P["people"]) if not row.get("tag") or row["tag"] in (p.get("tags") or []))
            if have < n: out.append(("need", row["id"], d, n - have))
            if not row.get("tag") and (row.get("over") or 0) >= 0 and have > n + (row.get("over") or 0): out.append(("over", row["id"], d))
    names = {p["id"]: i for i, p in enumerate(P["people"])}
    for i, p in enumerate(P["people"]):
        r = lambda name: T.rule(p, name)
        def on(d): return roster[i][d] if d >= 0 else [q for q in [T.before(p, d)] if q]
        work = sorted((d * 1440 + T.shifts[q]["from"], d * 1440 + T.shifts[q]["to"], q, d) for d in range(-7, T.days) for q in on(d))
        for k, a in enumerate(work):
            for b in work[k + 1:]:
                if b[3] < 0: continue
                gap = (b[0] - a[1]) / 60
                if gap < (r("rest") or 0): out.append(("rest", p["id"], b[3]))
                elif r("afterNight") and T.night(T.shifts[a[2]]) and not T.night(T.shifts[b[2]]) and gap < r("afterNight"): out.append(("afterNight", p["id"], b[3]))
        long = lambda q: T.shifts[q]["to"] - T.shifts[q]["from"]
        for d in range(T.days):
            if r("dayHours") and sum(map(long, on(d))) > r("dayHours") * 60: out.append(("dayHours", p["id"], d))
            if any(q in (p.get("not") or []) for q in on(d)): out.append(("not", p["id"], d))
            c = T.cell(p, d)
            if c.get("leave") and on(d): out.append(("leave", p["id"], d))
            elif not c.get("leave") and "lock" in c and (on(d) != [] if c["lock"] is None else c["lock"] not in on(d)): out.append(("lock", p["id"], d))
        monday = -T.first.weekday()
        while monday < T.days:
            old = sum(long(q) for d in range(monday, 0) for q in on(d))   # cannot be changed any more
            if r("weekHours") and sum(long(q) for d in range(monday, min(T.days, monday + 7)) for q in on(d)) > max(old, r("weekHours") * 60): out.append(("weekHours", p["id"], monday))
            monday += 7
        for name, hit in (("run", lambda q: True), ("nights", lambda q: T.night(T.shifts[q])), ("longRun", lambda q: long(q) >= 720)):
            if not r(name): continue
            row = 0
            for d in range(-7, T.days):
                row = row + 1 if any(hit(q) for q in on(d)) else 0
                if row > r(name) and d >= 0: out.append((name, p["id"], d))
        ends = [d for d in range(T.days - 1) if T.date(d).weekday() == 5]
        if r("weekendsOff") and sum(not on(d) and not on(d + 1) for d in ends) < min(r("weekendsOff"), len(ends)): out.append(("weekendsOff", p["id"]))
        n, busy = sum(len(on(d)) for d in range(T.days)), sum(bool(on(d)) for d in range(T.days))
        if p.get("max") is not None and n > p["max"]: out.append(("max", p["id"]))
        if p.get("min") and n < p["min"]: out.append(("min", p["id"]))
        if r("daysOff") and T.days - busy < r("daysOff"): out.append(("daysOff", p["id"]))
    for kind in ("apart", "together"):
        for a, b in P["rules"].get(kind) or []:
            if a not in names or b not in names: continue
            for d in range(T.days):
                A, B = set(roster[names[a]][d]), set(roster[names[b]][d])
                if (A & B) if kind == "apart" else (A - B): out.append((kind, a, d))
    return out


def programme(P, gaps=False, extra=False, near=None, start=0, limit=60, unleave=False):
    """(state, value, roster). State: "ok" (best value proven), "impossible", "time"."""
    T = Team(P); rows, cols, vals, low, high, cost = [], [], [], [], [], []
    ids, people = list(T.shifts), P["people"]
    def var(c=0): cost.append(c); return len(cost) - 1
    x = {(i, d, q): var() for i in range(len(people)) for d in range(T.days) for q in ids}
    ub = {}
    def rule(terms, lo, hi):
        for v, a in terms: rows.append(len(low)); cols.append(v); vals.append(a)
        low.append(lo); high.append(hi)
    inf, outside, later = np.inf, {}, []
    for row in P["need"]:
        for d in range(T.days):
            n, who = T.asked(row, d), [x[i, d, row["shift"]] for i, p in enumerate(people) if not row.get("tag") or row["tag"] in (p.get("tags") or [])]
            t = [(v, 1) for v in who]
            if gaps and n:   # somebody from outside, who may also have the tag
                full = [r for r in P["need"] if not r.get("tag") and r["shift"] == row["shift"]]
                free = row.get("tag") and full and T.asked(full[-1], d) >= n
                g = var(0 if free else gaps); ub[g] = n; t.append((g, 1)); outside[row["id"], d] = g
                if free: later.append((g, full[-1]["id"], d))
            if n: rule(t, n, inf)
            if not row.get("tag") and (row.get("over") or 0) >= 0: rule([(v, 1) for v in who], -inf, n + (row.get("over") or 0))
    for g, row, d in later: rule([(outside[row, d], 1), (g, -1)], 0, inf)
    long = lambda q: T.shifts[q]["to"] - T.shifts[q]["from"]
    for i, p in enumerate(people):
        r = lambda name: T.rule(p, name)
        def on(d, q): return (x[i, d, q], 1) if d >= 0 else (None, int(T.before(p, d) == q))
        def limited(items, most):   # items: (day, shift, weight)
            t, m = [], most
            for d, q, w in items:
                v, one = on(d, q)
                if v is None: m -= one * w
                else: t.append((v, w))
            if t: rule(t, -inf, m)
        for q in p.get("not") or []:
            for d in range(T.days): ub[x[i, d, q]] = 0
        slot = sorted((d * 1440 + T.shifts[q]["from"], d * 1440 + T.shifts[q]["to"], q, d) for d in range(-3, T.days) for q in ids)
        for k, a in enumerate(slot):
            for b in slot[k + 1:]:
                gap = (b[0] - a[1]) / 60
                if gap >= max(r("rest") or 0, r("afterNight") or 0): continue
                if b[3] < 0: continue
                if gap < (r("rest") or 0) or (r("afterNight") and T.night(T.shifts[a[2]]) and not T.night(T.shifts[b[2]]) and gap < r("afterNight")): limited([(a[3], a[2], 1), (b[3], b[2], 1)], 1)
        w = [var() for _ in range(T.days)]
        for d in range(T.days):
            if r("dayHours"): limited([(d, q, long(q)) for q in ids], r("dayHours") * 60)
            for q in ids: rule([(w[d], 1), (x[i, d, q], -1)], 0, inf)
            rule([(w[d], 1)] + [(x[i, d, q], -1) for q in ids], -inf, 0)
            c = T.cell(p, d)
            if c.get("leave"):
                if unleave: rule([(w[d], 1), (var(unleave), -1)], -inf, 0)
                else: ub[w[d]] = 0
            elif "lock" in c:
                if c["lock"] is None: ub[w[d]] = 0
                else: rule([(x[i, d, c["lock"]], 1)], 1, 1)
        monday = -T.first.weekday()
        while monday < T.days:
            old = sum(long(T.before(p, d)) for d in range(monday, 0) if T.before(p, d))
            if r("weekHours"): limited([(d, q, long(q)) for d in range(monday, min(T.days, monday + 7)) for q in ids], max(old, r("weekHours") * 60))
            monday += 7
        for name, hit in (("nights", lambda q: T.night(T.shifts[q])), ("longRun", lambda q: long(q) >= 720)):
            kind = [q for q in ids if hit(q)]
            if r(name) and kind:
                for d in range(-r(name), T.days - r(name)): limited([(e, q, 1) for e in range(d, d + r(name) + 1) for q in kind], r(name))
        if r("run"):
            for d in range(-r("run"), T.days - r("run")):
                old = sum(T.before(p, e) is not None for e in range(d, 0)); rule([(w[e], 1) for e in range(max(d, 0), d + r("run") + 1)], -inf, r("run") - old)
        ends = [d for d in range(T.days - 1) if T.date(d).weekday() == 5]
        if r("weekendsOff") and ends:
            f = []
            for d in ends: v = var(); f.append((v, 1)); rule([(v, 1), (w[d], 1)], -inf, 1); rule([(v, 1), (w[d + 1], 1)], -inf, 1)
            rule(f, min(len(ends), r("weekendsOff")), inf)
        every = [(x[i, d, q], 1) for d in range(T.days) for q in ids]
        if p.get("max") is not None:
            if extra: v = var(extra); ub[v] = 12; rule(every + [(v, -1)], -inf, p["max"])
            else: rule(every, -inf, p["max"])
        if p.get("min"): rule(every, p["min"], inf)
        if r("daysOff"): rule([(v, 1) for v in w], -inf, T.days - r("daysOff"))
        if near is not None:
            for d in range(T.days):
                same = [(x[i, d, q], 1 if q in near[i][d] else -1) for q in ids]
                c = None if d < start else var(1)
                for q in ids:
                    was = q in near[i][d]
                    if c is None: rule([(x[i, d, q], 1)], int(was), int(was))
                    elif was: rule([(x[i, d, q], 1), (c, 1)], 1, inf)
                    else: rule([(x[i, d, q], 1), (c, -1)], -inf, 0)
    names = {p["id"]: i for i, p in enumerate(people)}
    for kind in ("apart", "together"):
        for a, b in P["rules"].get(kind) or []:
            if a in names and b in names:
                for d in range(T.days):
                    for q in ids:
                        A, B = x[names[a], d, q], x[names[b], d, q]
                        rule([(A, 1), (B, 1)] if kind == "apart" else [(A, 1), (B, -1)], -inf, 1 if kind == "apart" else 0)
    n = len(cost); upper = np.ones(n)
    for v, u in ub.items(): upper[v] = u
    A = coo_matrix((vals, (rows, cols)), shape=(len(low), n)).tocsr()
    res = milp(np.array(cost, float), constraints=LinearConstraint(A, low, high), integrality=np.ones(n), bounds=Bounds(0, upper), options={"time_limit": limit})
    if res.status == 2: return "impossible", None, None
    if res.x is None: return "time", None, None
    roster = [[[q for q in ids if res.x[x[i, d, q]] > 0.5] for d in range(T.days)] for i in range(len(people))]
    return ("ok" if res.status == 0 else "time"), round(res.fun), roster
