#!/usr/bin/env python3
"""The same question (all rules, same prices) for the app's engine and for HiGHS, a good
general solver, with its usual settings. Writes results/compare.json. About 20 minutes.
usage: compare.py [seconds for the app] [seconds for HiGHS]"""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix

ROOT = Path(__file__).resolve().parent.parent
OWN, OTHER = (int(a) for a in (sys.argv[1:] + ["10", "60"][len(sys.argv) - 1:]))
rows = []
for size in (10, 15, 25, 40):
    for seed in (1, 2, 3):
        with tempfile.TemporaryDirectory() as folder:
            subprocess.run(["node", ROOT / "tools/export.js", str(size), str(seed), str(OWN * 1000), f"{folder}/q.json"], check=True)
            q = json.loads(Path(f"{folder}/q.json").read_text())
        n, R, C, V, need = q["nvars"], [], [], [], []
        for b, terms in q["rules"]:
            for l, a in terms:
                if l & 1:
                    b, a = b - a, -a
                R.append(len(need)); C.append(l >> 1); V.append(a)
            need.append(b)
        cost, low = np.zeros(n), np.zeros(n)
        for v, c in q["costs"]:
            cost[v] = c
        low[q["on"]] = 1
        t = time.time()
        r = milp(cost, constraints=LinearConstraint(coo_matrix((V, (R, C)), shape=(len(need), n)).tocsr(), need, np.inf), integrality=np.ones(n), bounds=Bounds(low, 1), options={"time_limit": OTHER})
        rows.append({"size": size, "seed": seed, "own": q["own"], "highs": {"cost": None if r.fun is None else round(r.fun), "low": None if r.mip_dual_bound is None else max(0, round(r.mip_dual_bound, 1)), "seconds": round(time.time() - t, 1), "proven": r.status == 0}})
        print(json.dumps(rows[-1]), flush=True)
(ROOT / "results").mkdir(exist_ok=True)
(ROOT / "results/compare.json").write_text(json.dumps({"own seconds": OWN, "highs seconds": OTHER, "scipy": scipy.__version__, "rows": rows}, indent=1))
