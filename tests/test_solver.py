#!/usr/bin/env python3
"""The solver and the checker against HiGHS, a well-known solver made by others.
usage: test_solver.py [number of random problems]"""
import ctypes as C
import random
import sys
import time
import unittest
from pathlib import Path

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import lil_matrix

ROOT = Path(__file__).resolve().parent.parent
S, K = (C.CDLL(str(ROOT / f"build/{n}.so")) for n in ("solver", "checker"))
S.w_proof.restype = C.POINTER(C.c_int)
S.w_steps.restype = C.c_double
MANY = int(sys.argv.pop(1)) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 1500


def own(n, rules, claims=(), prove=True):
    """rules: (b, [(literal, coefficient)]) meaning sum >= b; literal 2v is v, 2v+1 is not v."""
    S.w_reset()
    S.w_prove(int(prove))
    for _ in range(n):
        S.w_var()
    for b, terms in rules:
        S.w_begin(b)
        for l, a in terms:
            S.w_term(l, a)
        S.w_end(0)
    for c in claims:
        S.w_assume(c)
    r = S.w_solve(10 ** 9)
    if r == 1:
        return True, [S.w_value(v) for v in range(n)]
    assert r == 0, r
    return False, [S.w_core_at(i) for i in range(S.w_core_size())]


def accepted(rules, core, spoil=None):
    K.c_reset()
    for b, terms in rules:
        K.c_begin(b)
        for l, a in terms:
            K.c_term(l, a)
        K.c_end()
    size, p = S.w_proof_size(), S.w_proof()
    proof = (C.c_int * max(1, size))(*p[:size])
    if spoil:
        spoil(proof, size)
    return K.c_check(proof, size, (C.c_int * max(1, len(core)))(*core), len(core)) == 0


def holds(rules, values):
    return all(sum(a for l, a in t if values[l >> 1] != (l & 1)) >= b for b, t in rules)


def highs(n, rules, claims=(), cost=None):
    A, low = lil_matrix((max(1, len(rules)), n)), np.full(max(1, len(rules)), -np.inf)
    for i, (b, terms) in enumerate(rules):
        low[i] = b
        for l, a in terms:
            A[i, l >> 1] += -a if l & 1 else a
            low[i] -= a if l & 1 else 0
    lo, hi = np.zeros(n), np.ones(n)
    for c in claims:
        if c & 1:
            hi[c >> 1] = 0
        else:
            lo[c >> 1] = 1
    if (lo > hi).any():
        return None
    r = milp(np.zeros(n) if cost is None else cost, integrality=np.ones(n), bounds=Bounds(lo, hi), constraints=LinearConstraint(A.tocsr(), low, np.inf))
    return r


def random_problem(rng, n=None):
    n = n or rng.randint(3, 28)
    rules = []
    for _ in range(rng.randint(1, int(n * rng.choice([1, 2, 4])))):
        vs = rng.sample(range(n), rng.randint(1, min(n, rng.choice([2, 3, 6, 12]))))
        big = rng.choice([1, 1, 3, 9])
        t = [(2 * v + rng.randint(0, 1), rng.randint(1, big)) for v in vs]
        total = sum(a for _, a in t)
        rules.append((rng.randint(1, max(1, int(total * rng.choice([.4, .6, .9])))), t))
    return n, rules


class Solver(unittest.TestCase):
    def test_same_answer_as_highs(self):
        yes = no = 0
        for seed in range(MANY):
            rng = random.Random(seed)
            n, rules = random_problem(rng)
            claims = [2 * v + rng.randint(0, 1) for v in rng.sample(range(n), rng.randint(0, 3))]
            ok, x = own(n, rules, claims)
            r = highs(n, rules, claims)
            self.assertEqual(ok, r is not None and r.status == 0, seed)
            if ok:
                yes += 1
                self.assertTrue(holds(rules, x), seed)
                self.assertTrue(all(x[c >> 1] != (c & 1) for c in claims), seed)
            else:
                no += 1
                self.assertTrue(set(x) <= set(claims), seed)
                self.assertTrue(accepted(rules, x), f"proof {seed}")
                r = highs(n, rules, x)
                self.assertTrue(r is None or r.status == 2, f"core {seed}")
        print(f"\n{MANY} random problems: {yes} possible, {no} impossible, all as HiGHS says, all proofs accepted")
        self.assertGreater(min(yes, no), MANY // 6)

    def test_best_value_as_highs(self):
        for seed in range(MANY // 10):
            rng = random.Random(10 ** 6 + seed)
            n, rules = random_problem(rng, 16)
            cost = [rng.randint(0, 9) for _ in range(n)]
            r = highs(n, rules, cost=np.array(cost, float))
            best = None
            ok, x = own(n, rules, prove=False)
            total = sum(cost)
            S.w_begin(0)
            while ok:
                best = sum(c for c, v in zip(cost, x) if v)
                extra = rules + [(total - best + 1, [(2 * v + 1, c) for v, c in enumerate(cost) if c])]
                ok, x = own(n, extra)
            self.assertEqual(best, None if r.status else round(r.fun), seed)

    def test_tightening_a_rule(self):
        """Raising b step by step in one run must agree with starting anew each time."""
        for seed in range(150):
            rng = random.Random(2 * 10 ** 6 + seed)
            n, rules = random_problem(rng, 18)
            goal = [(2 * v + rng.randint(0, 1), rng.randint(1, 5)) for v in range(n)]
            S.w_reset()
            for _ in range(n):
                S.w_var()
            for b, t in rules:
                S.w_begin(b)
                [S.w_term(l, a) for l, a in t]
                S.w_end(0)
            S.w_begin(1)
            [S.w_term(l, a) for l, a in goal]
            handle, b, reached = S.w_end(1), 1, 0
            while S.w_solve(10 ** 9) == 1:
                x = [S.w_value(v) for v in range(n)]
                self.assertTrue(holds(rules, x))
                reached = sum(a for l, a in goal if x[l >> 1] != (l & 1))
                if reached == sum(a for _, a in goal):
                    break
                S.w_tighten(handle, reached + 1 - b)
                b = reached + 1
            if reached:
                self.assertTrue(own(n, rules + [(reached, goal)])[0])
            self.assertFalse(own(n, rules + [(reached + 1, goal)])[0])

    def test_hard_impossible_problem(self):
        """n+1 pigeons, n holes: quick with counting rules only if learning works."""
        n = 7
        rules = [(1, [(2 * (p * n + h), 1) for h in range(n)]) for p in range(n + 1)] + [(n, [(2 * (p * n + h) + 1, 1) for p in range(n + 1)]) for h in range(n)]
        t = time.time()
        ok, core = own((n + 1) * n, rules)
        self.assertFalse(ok)
        self.assertTrue(accepted(rules, core))
        print(f"\npigeons: {S.w_conflicts()} conflicts, {time.time() - t:.1f} s")

    def test_checker_rejects_false_proofs(self):
        caught = tried = 0
        for seed in range(400):
            rng = random.Random(3 * 10 ** 6 + seed)
            n, rules = random_problem(rng, 14)
            ok, x = own(n, rules)
            if ok:
                S.w_reset()
                self.assertFalse(accepted(rules, []), "a possible problem was called impossible without any proof")
                continue
            size, p = S.w_proof_size(), S.w_proof()
            for _ in range(6):                          # damage a good proof in one place
                proof = (C.c_int * size)(*p[:size])
                i = rng.randrange(size)
                proof[i] = rng.choice([proof[i] ^ 1, proof[i] + 1, rng.randint(0, 40), 0])
                K.c_reset()
                for b, terms in rules + [(1, [(2 * n, 1)])]:      # numbers shift: every step now names a wrong rule
                    K.c_begin(b)
                    [K.c_term(l, a) for l, a in terms]
                    K.c_end()
                tried += 1
                caught += K.c_check(proof, size, (C.c_int * 1)(), 0) != 0
        self.assertGreater(tried, 500)
        self.assertGreater(caught, tried * 0.9)          # sometimes the damaged proof is still a good one

    def test_little_memory(self):
        """With 1/60 of the memory the solver has to tidy up all the time. Same answers?"""
        global S
        roomy, tight = S, C.CDLL(str(ROOT / "build/solver_small.so"))
        tight.w_proof.restype = C.POINTER(C.c_int)
        n, used = 7, 0
        rules = [(1, [(2 * (p * n + h), 1) for h in range(n)]) for p in range(n + 1)] + [(n, [(2 * (p * n + h) + 1, 1) for p in range(n + 1)]) for h in range(n)]
        try:
            S = tight
            ok, core = own((n + 1) * n, rules)
            self.assertFalse(ok)
            self.assertTrue(accepted(rules, core))
            self.assertGreater(S.w_tidied(), 3)
            for seed in range(MANY // 10):
                rng = random.Random(4 * 10 ** 6 + seed)
                m, more = random_problem(rng)
                S = tight; a = own(m, more)
                S = roomy; b = own(m, more)
                self.assertEqual(a[0], b[0], seed)
        finally:
            S = roomy

    def test_sums_of_rules(self):
        """The checker adds rules up itself; every solution of the rules obeys the sum."""
        for seed in range(MANY // 5):
            rng = random.Random(5 * 10 ** 6 + seed)
            n, rules = random_problem(rng, 12)
            parts = [(rng.randrange(len(rules)), rng.randint(1, 9)) for _ in range(rng.randint(1, 6))]
            K.c_reset()
            for b, terms in rules:
                K.c_begin(b)
                [K.c_term(l, a) for l, a in terms]
                K.c_end()
            K.c_sum_begin()
            [K.c_sum_add(r + 1, f) for r, f in parts]
            K.c_sum_end()
            # the same sum by hand: is it broken by all answers? Then the checker must accept it as a proof.
            column, need = [0] * n, 0
            for r, f in parts:
                need += rules[r][0] * f
                for l, a in rules[r][1]:
                    if l & 1: need -= a * f; column[l >> 1] -= a * f
                    else: column[l >> 1] += a * f
            never = sum(max(0, c) for c in column) < need
            proof = (C.c_int * 3)(0, 1, len(rules) + 1)
            self.assertEqual(K.c_check(proof, 3, (C.c_int * 1)(), 0) == 0, never, seed)

    def test_huge_numbers_are_refused(self):
        K.c_reset()
        K.c_begin(1); K.c_term(0, 2 ** 29); K.c_end()
        K.c_sum_begin(); K.c_sum_add(1, 2 ** 29); K.c_sum_add(1, 2 ** 29); K.c_sum_end()
        self.assertNotEqual(K.c_check((C.c_int * 3)(0, 1, 2), 3, (C.c_int * 1)(), 0), 0)


if __name__ == "__main__":
    unittest.main()
