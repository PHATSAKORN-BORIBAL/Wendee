"""Compares the app with a second translation of the same problems (other_way.py) and HiGHS.
usage: python3 tests/test_answers.py [number of teams] [first]"""
import collections, json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import other_way as O

HERE = os.path.dirname(os.path.abspath(__file__))
count = int(sys.argv[1]) if len(sys.argv) > 1 else 120
first = int(sys.argv[2]) if len(sys.argv) > 2 else 0
seen, bad = collections.Counter(), []

def check(ok, what, P, more=""):
    seen[what] += 1
    if not ok: bad.append((what, P["name"], more)); print("DIFFERENT:", what, P["name"], more)

def only(P, groups):
    """The team with just the rules that are said to clash; everything else is forgotten."""
    has = lambda kind, **k: any(g["kind"] == kind and all(g.get(q) == v for q, v in k.items()) for g in groups)
    Q = json.loads(json.dumps(P))
    Q["special"], T = {}, O.Team(P)
    for row in Q["need"]:
        for d in range(P["days"]): Q["special"][f"{row['id']}:{d}"] = T.asked(row, d) if has("need", row=row["id"], day=d) or has("over", row=row["id"], day=d) else 0
        if not has("over", row=row["id"]): row["over"] = -1
    for p in Q["people"]:
        for name in ("max", "min"):
            if not has(name, person=p["id"]): p.pop(name, None)
        rules = {**P["rules"], **(p.get("rules") or {})}
        p["rules"] = {k: rules.get(k) if has(k, person=p["id"]) else None for k in ("dayHours", "weekHours", "run", "nights", "longRun", "weekendsOff", "daysOff", "afterNight")}
        p["rules"]["rest"] = rules.get("rest") if has("rest", person=p["id"]) or has("afterNight", person=p["id"]) else -48
    for cell in list(Q["cells"]):
        i, d = cell.split(":")
        if not has("leave" if Q["cells"][cell].get("leave") else "lock", person=i, day=int(d)): del Q["cells"][cell]
    for kind in ("apart", "together"): Q["rules"][kind] = [q for q in P["rules"].get(kind) or [] if has(kind, person=q[0], other=q[1])]
    return Q

job = subprocess.Popen(["node", os.path.join(HERE, "answers.js"), str(first), str(first + count)], stdout=subprocess.PIPE, text=True)
for line in job.stdout:
    a = json.loads(line); P = a["P"]
    state, _, roster = O.programme(P)
    check(a["possible"] == (1 if state == "ok" else 0), "possible or not", P, f"app {a['possible']}, HiGHS {state}")
    seen["possible" if state == "ok" else "impossible"] += 1
    if state == "ok": check(not a["sum"], "no sum of rules against a possible roster", P)
    elif a["sum"]: seen["impossible, shown by one sum"] += 1
    for name in ("first", "nice"):
        if a.get(name): check(not O.complaints(P, a[name]), "roster obeys every rule", P, O.complaints(P, a[name])[:3])
    if "why" in a:
        check(a["why"]["ok"], "proof accepted by the checker", P)
        groups = a["why"]["groups"]
        check(O.programme(only(P, groups))[0] == "impossible", "the named rules alone are impossible", P, sorted({g["kind"] for g in groups}))
        if a["why"]["sharp"] and not {g["kind"] for g in groups} & {"over", "weekHours", "afterNight"}:   # these are named per person or row only
            k = len(P["name"]) * 31 % len(groups)
            check(O.programme(only(P, groups[:k] + groups[k + 1:]))[0] == "ok", "without one of them it would be possible", P, groups[k])
        for kind, how in (("need", {"gaps": 1}), ("max", {"extra": 1}), ("leave", {"unleave": 1})):
            w = a["ways"][kind]; s, v, _ = O.programme(P, **how)
            if w["state"] == "unknown" or s == "time": seen["not decided in time"] += 1; continue
            if s == "impossible" or w["state"] == "impossible": check(s == "impossible" and w["state"] == "impossible", f"way out: {kind}", P, f"app {w['state']} HiGHS {s}"); continue
            check(w["cost"] == v if w["proven"] else w["low"] <= v <= w["cost"], f"way out: {kind}", P, f"app {w['cost']} HiGHS {v}")
            left = collections.Counter(c[0] for c in O.complaints(P, w["grid"]))
            check(not (set(left) - {kind}), f"way out breaks nothing else: {kind}", P, left)
        w = a["ways"]["people"]
        if w["state"] == "done":
            limits = sorted(float("inf") if p.get("max") is None else p["max"] for p in P["people"]); usual = limits[len(limits) // 2]
            more = lambda n: {**P, "people": P["people"] + [{"id": f"new{k}", "tags": [t["id"] for t in P["tags"]], **({} if usual == float("inf") else {"max": usual})} for k in range(n)]}
            check(O.programme(more(w["cost"]))[0] == "ok", "so many more people are enough", P, w["cost"])
            if w["proven"]: check(O.programme(more(w["cost"] - 1))[0] == "impossible", "one less is not enough", P, w["cost"])
    if a.get("sick") and a["sick"]["state"] == "done" and a["sick"]["gaps"] == 0:
        q = json.loads(json.dumps(P)); q["cells"][f"{a['sick']['person']}:{a['sick']['day']}"] = {"leave": True}
        s, v, _ = O.programme(q, near=a["nice"], start=a["sick"]["day"])
        check(not O.complaints(q, a["sick"]["grid"]), "repaired roster obeys every rule", P, O.complaints(q, a["sick"]["grid"])[:3])
        if s == "ok": check(a["sick"]["changes"] == v if a["sick"]["proven"] else a["sick"]["changes"] >= v, "fewest changes", P, f"app {a['sick']['changes']} HiGHS {v}")
# The two ways of counting a roster, on random rosters full of mistakes.
for line in subprocess.run(["node", os.path.join(HERE, "count.js"), str(first), str(first + 10 * count)], capture_output=True, text=True, check=True).stdout.splitlines():
    a = json.loads(line); P = a["P"]
    ours = {(c["kind"], c.get("row") or c.get("person"), c["day"]) for c in a["found"] if c["kind"] != "weekHours"}
    theirs = {(c[0], c[1], c[2] if len(c) > 2 else None) for c in O.complaints(P, a["roster"]) if c[0] != "weekHours"}
    check(ours == theirs, "random roster counted alike", P, list(ours ^ theirs)[:4])
    monday = O.Team(P).first.weekday()
    ours = {(c["person"], c["day"] - (c["day"] + monday) % 7) for c in a["found"] if c["kind"] == "weekHours"}
    check(ours == {c[1:] for c in O.complaints(P, a["roster"]) if c[0] == "weekHours"}, "weeks counted alike", P)
job.wait()
check(job.returncode == 0, "the app ran to the end", {"name": "-"})
for k, v in seen.items(): print(f"{v:6d}  {k}")
print("OK" if not bad else f"{len(bad)} DIFFERENCES")
sys.exit(bool(bad))
