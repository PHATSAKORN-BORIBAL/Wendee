/* Wendee's solver: decides whether yes/no questions with counting rules can all be satisfied.
 *
 * A rule says: a1*l1 + a2*l2 + ... >= b, where every l is a yes/no question or its opposite
 * and every a is a positive whole number. "At least 3 of these 12 people" is such a rule, so
 * is "if this rule is switched on, then ...".
 *
 * Method: conflict driven clause learning, as in modern SAT solvers. It guesses, follows the
 * consequences, and turns every dead end into a new rule (a clause) that prevents it forever.
 * If the dead end does not depend on any guess, there is no solution, and the learned clauses,
 * written down in order, are a proof that a much simpler program (core/checker.c) can follow.
 *
 * No C library: the same file runs in the browser (WebAssembly) and in the tests. */

typedef unsigned char u8;
typedef long long i64;
#define EXPORT __attribute__((visibility("default")))

#ifndef MEMORY
#define MEMORY (8 << 20)
#endif
enum { VARS = 40000, LITS = 2 * VARS, ROOM = MEMORY, PROOF = 5 << 20 };
#define NEG(l) ((l) ^ 1)
#define VAR(l) ((l) >> 1)

/* ---- Memory: one long array of numbers ------------------------------------------------ */
static int halves[2][ROOM], *room = halves[0], used, broken;

/* A growing list of numbers inside room[]. Old copies are left behind until tidy(). */
typedef struct { int at, n, cap; } list;
static void push(list *l, int v) {
  if (l->n == l->cap) {
    int cap = l->cap ? 2 * l->cap : 4;
    if (used + cap > ROOM) { broken = 1; return; }
    for (int i = 0; i < l->n; i++) room[used + i] = room[l->at + i];
    l->at = used; l->cap = cap; used += cap;
  }
  room[l->at + l->n++] = v;
}

/* Counting rule: room[r] = number of terms, +1 its number, +2 slack, +3 b, +4 largest a, then
 * l, a, l, a ... with the a in falling order. slack = (sum of a over terms that are not yet
 * false) - b. */
#define TERMS(r) room[r]
#define SLACK(r) room[(r) + 2]
#define BOUND(r) room[(r) + 3]
#define LARGEST(r) room[(r) + 4]
#define TERM(r, i) room[(r) + 5 + 2 * (i)]
#define COEF(r, i) room[(r) + 6 + 2 * (i)]
/* Clause: room[c] = size, +1 its number, +2 quality (levels it connects; 0 = part of the
 * problem), +3 last use, then its literals. The first two are watched. */
#define SIZE(c) room[c]
#define LBD(c) room[(c) + 2]
#define USED(c) room[(c) + 3]
#define LIT(c, i) room[(c) + 4 + (i)]
/* Rules and learned clauses are numbered in the order in which they appeared, for the proof. */
#define NUMBER(x) room[(x) + 1]

static int nvars;
static signed char value[LITS];                  /* 1 true, -1 false, 0 open */
static int level[VARS], place[VARS], reason[VARS]; /* reason: 0 none, c > 0 clause, -r rule */
static u8 phase[VARS], seen[VARS];
static u8 best[VARS], aim[VARS];                   /* answers of the longest trails without a conflict */
static int nbest, naim, wander, turns; static i64 turn_at; static unsigned dice;
static int trail[VARS], ntrail, head, starts[VARS + 1], depth;
static list watch[LITS], where[LITS];            /* where: rule, coefficient, ... for a literal */
static list learnt, given, rules;
static int assumed[LITS], nassumed, core[LITS], ncore;
static int proof[PROOF], nproof, proving, numbers, hints[2 * LITS], nhints;
static int fact[VARS], settled, hopeless;         /* fact: the step that proved a final answer */
static i64 conflicts, steps, decisions;
static int impossible, cleanup;

/* ---- Which question next: the one that caused the most trouble lately ----------------- */
static double activity[VARS], bump;
static int heap[VARS], at[VARS], nheap;
static void up(int i) {
  int v = heap[i];
  while (i && activity[heap[(i - 1) / 2]] < activity[v]) { heap[i] = heap[(i - 1) / 2]; at[heap[i]] = i; i = (i - 1) / 2; }
  heap[i] = v; at[v] = i;
}
static void down(int i) {
  int v = heap[i];
  for (int k; (k = 2 * i + 1) < nheap; i = k) {
    if (k + 1 < nheap && activity[heap[k + 1]] > activity[heap[k]]) k++;
    if (activity[heap[k]] <= activity[v]) break;
    heap[i] = heap[k]; at[heap[i]] = i;
  }
  heap[i] = v; at[v] = i;
}
static void enter(int v) { if (at[v] < 0) { heap[nheap] = v; at[v] = nheap; up(nheap++); } }
static void trouble(int v) {
  if ((activity[v] += bump) > 1e100) { for (int i = 0; i < nvars; i++) activity[i] *= 1e-100; bump *= 1e-100; }
  if (at[v] >= 0) up(at[v]);
}

/* ---- Building a problem ------------------------------------------------------------------ */
EXPORT void w_reset(void) {
  nvars = ntrail = head = depth = nassumed = ncore = nproof = proving = broken = nheap = 0;
  used = 1; bump = 1; conflicts = steps = decisions = 0; impossible = 0; cleanup = 4000; numbers = nhints = settled = hopeless = 0; wander = 0; dice = 1;
  learnt = given = rules = (list){0, 0, 0};
}
EXPORT int w_var(void) {
  if (nvars == VARS) { broken = 1; return 0; }
  int v = nvars++;
  value[2 * v] = value[2 * v + 1] = 0; level[v] = reason[v] = fact[v] = 0; phase[v] = seen[v] = 0; activity[v] = 0; at[v] = -1;
  watch[2 * v] = watch[2 * v + 1] = where[2 * v] = where[2 * v + 1] = (list){0, 0, 0};
  enter(v);
  return v;
}
static void set(int l, int why) {
  int v = VAR(l);
  value[l] = 1; value[NEG(l)] = -1; level[v] = depth; place[v] = ntrail; reason[v] = why; trail[ntrail++] = l;
}
static void back(int to) {
  if (depth <= to) return;
  for (int i = ntrail - 1; i >= starts[to]; i--) {
    int l = trail[i], v = VAR(l);
    if (i < head) { list w = where[NEG(l)]; for (int k = 0; k < w.n; k += 2) SLACK(room[w.at + k]) += room[w.at + k + 1]; }
    value[l] = value[NEG(l)] = 0; phase[v] = !(l & 1); reason[v] = 0;
    enter(v);
  }
  ntrail = head = starts[to]; depth = to;
}
static int attach(const int *l, int n, int lbd) {     /* gets the number that was given last */
  int c = used;
  if (used + n + 4 > ROOM) { broken = 1; return 0; }
  used += n + 4;
  SIZE(c) = n; NUMBER(c) = numbers; LBD(c) = lbd; USED(c) = 0;
  for (int i = 0; i < n; i++) LIT(c, i) = l[i];
  push(&watch[l[0]], c); push(&watch[l[0]], l[1]);
  push(&watch[l[1]], c); push(&watch[l[1]], l[0]);
  return c;
}

static int pending[2 * LITS], npending, need;
EXPORT void w_begin(int b) { npending = 0; need = b; }
EXPORT void w_term(int l, int a) {
  if (a < 0) { a = -a; need += a; l = NEG(l); }       /* a*x = -a + a*(not x) */
  if (a && npending < 2 * LITS - 2) { pending[npending++] = l; pending[npending++] = a; }
}
/** Adds sum >= b. `later`: b will be raised with w_tighten, for which a handle is returned. */
EXPORT int w_end(int later) {
  back(0);
  numbers++;
  /* what is already decided for good does not need to be watched; a proof, however, has to
     start from the rules as they were given */
  int n = 0, sum = 0;
  for (int i = 0; i < npending; i += 2) {
    int l = pending[i], a = pending[i + 1];
    if (proving) { pending[n++] = l; pending[n++] = a; }
    else if (value[l] > 0) need -= a;
    else if (value[l] == 0) { pending[n++] = l; pending[n++] = a; }
  }
  npending = n; n /= 2;
  if (need <= 0 && !later) return 0;
  for (int i = 0; i < n; i++) { if (pending[2 * i + 1] > need && !later) pending[2 * i + 1] = need; sum += pending[2 * i + 1]; }
  if (sum < need) { impossible = 1; hopeless = numbers; return 0; }
  int clause = n > 1 && !later;
  for (int i = 0; i < n; i++) if (pending[2 * i + 1] < need) clause = 0;
  if (n == 1 && !later && !proving) { if (!value[pending[0]]) set(pending[0], 0); return 0; }
  if (clause) {
    static int l[LITS];
    for (int i = 0; i < n; i++) l[i] = pending[2 * i];
    push(&given, attach(l, n, 0));
    return 0;
  }
  /* falling coefficients; equal ones are the usual case */
  for (int i = 1; i < n; i++)
    for (int k = i; k && pending[2 * k + 1] > pending[2 * k - 1]; k--)
      for (int j = 0; j < 2; j++) { int t = pending[2 * k + j]; pending[2 * k + j] = pending[2 * k - 2 + j]; pending[2 * k - 2 + j] = t; }
  int r = used;
  if (used + 2 * n + 5 > ROOM) { broken = 1; return 0; }
  used += 2 * n + 5;
  TERMS(r) = n; NUMBER(r) = numbers; SLACK(r) = sum - need; BOUND(r) = need; LARGEST(r) = n ? pending[1] : 0;
  for (int i = 0; i < n; i++) {
    TERM(r, i) = pending[2 * i]; COEF(r, i) = pending[2 * i + 1];
    push(&where[pending[2 * i]], r); push(&where[pending[2 * i]], pending[2 * i + 1]);
  }
  push(&rules, r);
  if (broken) return 0;
  if (SLACK(r) < LARGEST(r))
    for (int i = 0; i < n && COEF(r, i) > SLACK(r); i++) if (!value[TERM(r, i)]) set(TERM(r, i), -r);
  return rules.n;
}
/** Raises b of a rule by `more`. */
EXPORT void w_tighten(int handle, int more) {
  back(0);
  if (!handle || broken) return;
  int r = room[rules.at + handle - 1];
  BOUND(r) += more; SLACK(r) -= more;
  if (SLACK(r) < 0) { impossible = 1; return; }
  for (int i = 0; i < TERMS(r) && COEF(r, i) > SLACK(r); i++) if (!value[TERM(r, i)]) set(TERM(r, i), -r);
}
/* ---- Consequences -------------------------------------------------------------------------- */
/** Follows all consequences. Returns 0, or the clause / rule that cannot be satisfied. */
static int follow(void) {
  while (head < ntrail) {
    int l = trail[head++], f = NEG(l);
    /* counting rules in which f has just become false */
    list w = where[f];
    int bad = 0;
    for (int k = 0; k < w.n; k += 2) {
      int r = room[w.at + k];
      SLACK(r) -= room[w.at + k + 1];
      if (SLACK(r) < 0) { if (!bad) bad = r; }
      else if (!bad && SLACK(r) < LARGEST(r))
        for (int i = 0; i < TERMS(r) && COEF(r, i) > SLACK(r); i++) { int t = TERM(r, i); if (!value[t]) set(t, -r); }
    }
    steps += w.n / 2;
    if (bad) return -bad;
    /* clauses that watch f */
    list *ws = &watch[f];
    int keep = 0;
    for (int k = 0; k < ws->n; k += 2) {
      int c = room[ws->at + k], other = room[ws->at + k + 1];
      if (value[other] > 0) { room[ws->at + keep++] = c; room[ws->at + keep++] = other; continue; }
      if (LIT(c, 0) == f) { LIT(c, 0) = LIT(c, 1); LIT(c, 1) = f; }
      int first = LIT(c, 0), found = 0;
      if (value[first] <= 0)
        for (int i = 2; i < SIZE(c); i++) if (value[LIT(c, i)] >= 0) {
          LIT(c, 1) = LIT(c, i); LIT(c, i) = f;
          push(&watch[LIT(c, 1)], c); push(&watch[LIT(c, 1)], first);
          found = 1;
          break;
        }
      if (found) continue;
      room[ws->at + keep++] = c; room[ws->at + keep++] = first;
      if (value[first] > 0) continue;
      if (value[first] < 0) {
        for (k += 2; k < ws->n; k += 2) { room[ws->at + keep++] = room[ws->at + k]; room[ws->at + keep++] = room[ws->at + k + 1]; }
        ws->n = keep;
        return c;
      }
      set(first, c);
    }
    steps += ws->n / 2;
    ws->n = keep;
  }
  return 0;
}

/* ---- Learning -------------------------------------------------------------------------------- */
static int why[LITS], nwhy;
/** The false literals that explain why `l` had to be true (l = -1: why there is a conflict). */
static void explain(int from, int l) {
  nwhy = 0;
  if (nhints < LITS) hints[nhints++] = NUMBER(from > 0 ? from : -from);
  if (from > 0) {
    USED(from) = (int)conflicts;
    for (int i = 0; i < SIZE(from); i++) if (LIT(from, i) != l) why[nwhy++] = LIT(from, i);
    return;
  }
  int r = -from, sum = 0, own = 0, before = l < 0 ? ntrail : place[VAR(l)];
  for (int i = 0; i < TERMS(r); i++) { sum += COEF(r, i); if (TERM(r, i) == l) own = COEF(r, i); }
  /* enough false terms so that the rest cannot reach b (without l) */
  int enough = sum - BOUND(r) - own;
  for (int i = 0; i < TERMS(r) && enough >= 0; i++) {
    int t = TERM(r, i);
    if (t != l && value[t] < 0 && place[VAR(t)] < before) { why[nwhy++] = t; enough -= COEF(r, i); }
  }
}
static int out[LITS], nout;
/** Writes down a step: the clause, and the numbers of all rules it was drawn from. */
static void log_clause(const int *l, int n) {
  numbers++;
  if (!proving) return;
  if (nproof + n + nhints + 2 > PROOF) { broken = 1; return; }
  proof[nproof++] = n;
  for (int i = 0; i < n; i++) proof[nproof++] = l[i];
  proof[nproof++] = nhints;
  while (nhints) proof[nproof++] = hints[--nhints];
}
/** An answer that is final can be used as evidence: remember which step proved it. */
static void use(int v) { if (proving && nhints < LITS) hints[nhints++] = fact[v]; }
/** Writes a step for every answer that has become final since the last time. */
static void settle(void) {
  if (!proving) return;
  for (int end = depth ? starts[0] : ntrail; settled < end; settled++) {
    int l = trail[settled], v = VAR(l);
    if (fact[v] || !reason[v]) continue;
    nhints = 0;
    explain(reason[v], l);
    for (int k = 0; k < nwhy; k++) use(VAR(why[k]));
    log_clause(&l, 1);
    fact[v] = numbers;
  }
}
static int stamp[VARS + 1], stamps;
/** Turns a conflict into a clause out[], out[0] being the literal that flips. */
static int learn(int from) {
  int open = 0, l = -1, i = ntrail - 1, deepest = 0;
  static int touched[VARS]; int ntouched = 0;
  nout = 1;
  do {
    explain(from, l);
    for (int k = 0; k < nwhy; k++) {
      int v = VAR(why[k]);
      if (!level[v]) use(v);
      if (seen[v] || !level[v]) continue;
      seen[v] = 1; touched[ntouched++] = v;
      trouble(v);
      if (level[v] == depth) open++; else out[nout++] = why[k];
    }
    while (!seen[VAR(trail[i])]) i--;
    l = trail[i--];
    from = reason[VAR(l)];
    open--;
  } while (open > 0);
  out[0] = NEG(l);
  /* leave out what follows from the rest */
  int keep = 1;
  for (int k = 1; k < nout; k++) {
    int v = VAR(out[k]), needed = !reason[v];
    if (!needed) {
      int before = nhints;
      explain(reason[v], NEG(out[k]));
      for (int j = 0; j < nwhy && !needed; j++) { int w = VAR(why[j]); if (!level[w]) use(w); else if (!seen[w]) needed = 1; }
      if (needed) nhints = before;
    }
    if (needed) out[keep++] = out[k];
  }
  nout = keep;
  for (int k = 0; k < ntouched; k++) seen[touched[k]] = 0;
  for (int k = 1; k < nout; k++) if (level[VAR(out[k])] > deepest) { deepest = level[VAR(out[k])]; int t = out[1]; out[1] = out[k]; out[k] = t; }
  return deepest;
}
static int quality(void) {
  int n = 0;
  stamps++;
  for (int i = 0; i < nout; i++) if (stamp[level[VAR(out[i])]] != stamps) { stamp[level[VAR(out[i])]] = stamps; n++; }
  return n;
}
/** Which assumptions cannot be true together, given that assumption `p` turned out false. */
static void blame(int p) {
  ncore = nhints = 0;
  core[ncore++] = p;
  if (!level[VAR(p)]) { use(VAR(p)); return; }
  seen[VAR(p)] = 1;
  for (int i = ntrail - 1; i >= starts[0]; i--) {
    int v = VAR(trail[i]);
    if (!seen[v]) continue;
    seen[v] = 0;
    if (!reason[v]) { if (trail[i] != NEG(p)) core[ncore++] = trail[i]; else core[ncore++] = trail[i]; continue; }
    explain(reason[v], trail[i]);
    for (int k = 0; k < nwhy; k++) { if (level[VAR(why[k])]) seen[VAR(why[k])] = 1; else use(VAR(why[k])); }
  }
}
/** Throws away the half of the learned clauses that was least useful. */
static void forget(void) {
  int kept = 0, limit = 0, count[64] = {0}, n = learnt.n;
  for (int i = 0; i < n; i++) { int q = LBD(room[learnt.at + i]); count[q > 63 ? 63 : q]++; }
  for (int sum = 0; limit < 63 && sum < n / 2; limit++) sum += count[limit];
  for (int i = 0; i < n; i++) {
    int c = room[learnt.at + i], locked = value[LIT(c, 0)] > 0 && reason[VAR(LIT(c, 0))] == c;
    if (LBD(c) <= 2 || locked || (LBD(c) < limit && (int)conflicts - USED(c) < 20000)) room[learnt.at + kept++] = c;
    else SIZE(c) = -SIZE(c);
  }
  learnt.n = kept;
  for (int l = 0; l < 2 * nvars; l++) {
    int k = 0;
    for (int i = 0; i < watch[l].n; i += 2) { int c = room[watch[l].at + i]; if (SIZE(c) > 0) { room[watch[l].at + k++] = c; room[watch[l].at + k++] = room[watch[l].at + i + 1]; } }
    watch[l].n = k;
  }
}

/** Copies everything that is still needed into the other half of the memory. */
static int *old, *new_;
static int move(int from, int size) {
  if (old[from] < 0) return -old[from];            /* has been moved before */
  int to = used;
  for (int i = 0; i < size; i++) new_[to + i] = old[from + i];
  used += size; old[from] = -to;
  return to;
}
static void move_list(list *l) {
  int cap = l->n + l->n / 4 + 2;
  for (int i = 0; i < l->n; i++) new_[used + i] = old[l->at + i];
  l->at = used; l->cap = cap; used += cap;
}
static int tidied;
static void tidy(void) {
  tidied++;
  old = room; new_ = room == halves[0] ? halves[1] : halves[0];
  used = 1;
  for (int i = 0; i < rules.n; i++) { int r = old[rules.at + i]; old[rules.at + i] = move(r, 2 * old[r] + 5); }
  for (int i = 0; i < given.n; i++) { int c = old[given.at + i]; old[given.at + i] = move(c, old[c] + 4); }
  for (int i = 0; i < learnt.n; i++) { int c = old[learnt.at + i]; old[learnt.at + i] = move(c, old[c] + 4); }
  move_list(&rules); move_list(&given); move_list(&learnt);
  for (int l = 0; l < 2 * nvars; l++) {
    for (int i = 0; i < where[l].n; i += 2) old[where[l].at + i] = -old[old[where[l].at + i]];
    for (int i = 0; i < watch[l].n; i += 2) old[watch[l].at + i] = -old[old[watch[l].at + i]];
    move_list(&where[l]); move_list(&watch[l]);
  }
  for (int v = 0; v < nvars; v++) if (reason[v]) reason[v] = reason[v] > 0 ? -old[reason[v]] : old[-reason[v]];
  room = new_;
}

/** The proof ends with the assumptions that clash. */
static void last_step(void) {
  if (!proving) return;
  for (int i = 0; i < ncore; i++) out[i] = NEG(core[i]);
  log_clause(out, ncore);
}

/* ---- The search ------------------------------------------------------------------------------- */
static i64 luby(i64 i) {                           /* 1 1 2 1 1 2 4 1 1 2 ... */
  i64 k = 1;
  while (k < i + 1) k = 2 * k + 1;
  while (k - 1 != i) { k = (k - 1) / 2; i %= k; }
  return (k + 1) / 2;
}
/** Remembers the answers so far if there have never been so many without a conflict. */
static void remember(int n) {
  if (n > naim) { naim = n; for (int i = 0; i < n; i++) aim[VAR(trail[i])] = 2 | !(trail[i] & 1); }
  if (n > nbest) { nbest = n; for (int i = 0; i < n; i++) best[VAR(trail[i])] = !(trail[i] & 1); }
}
/** From time to time the search starts from other first guesses: the best ones so far, all no,
 *  or the best ones with some changed at random. */
static void rephase(void) {
  int kind = turns++ % 4;
  for (int v = 0; v < nvars; v++) {
    dice = dice * 1664525u + 1013904223u;
    if (kind == 1) phase[v] = best[v];
    else if (kind == 3) phase[v] = (dice >> 16) % 10 ? best[v] : !best[v];
    else phase[v] = best[v];
    aim[v] = 0;
  }
  naim = 0; nbest = 0;
  turn_at = conflicts + 3000 * (turns < 20 ? turns : 20);
}
/** Whether to change the first guesses now and then: good for finding, useless for small steps. */
EXPORT void w_wander(int on) { wander = on; turns = naim = nbest = 0; turn_at = conflicts + 3000; for (int v = 0; v < nvars; v++) aim[v] = 0; }
EXPORT void w_clear(void) { nassumed = 0; }
EXPORT void w_assume(int l) { assumed[nassumed++] = l; }
/** 1: found a solution. 0: impossible, w_core() tells which assumptions clash (none: always
 *  impossible). -1: gave up after `budget` conflicts. */
EXPORT int w_solve(int budget) {
  ncore = 0;
  back(0);
  if (impossible) { nhints = 0; if (hopeless) hints[nhints++] = hopeless; log_clause(out, 0); return 0; }
  if (broken) return -2;
  i64 stop = conflicts + budget, restart = 0, until = conflicts + 100;
  if (used > ROOM / 2) tidy();
  for (;;) {
    int from = follow();
    if (broken) return -2;
    if (from) {
      conflicts++;
      if (!depth) {
        settle();
        nhints = 0;
        explain(from, -1);
        for (int k = 0; k < nwhy; k++) use(VAR(why[k]));
        impossible = 1; last_step();
        return 0;
      }
      if (wander && depth > 0) remember(starts[depth - 1]);
      /* a conflict may lie completely on earlier levels */
      int top = 0;
      explain(from, -1);
      for (int k = 0; k < nwhy; k++) if (level[VAR(why[k])] > top) top = level[VAR(why[k])];
      back(top);
      nhints = 0;
      int to = learn(from), lbd = quality();
      log_clause(out, nout);
      back(to);
      if (nout == 1) { set(out[0], 0); fact[VAR(out[0])] = numbers; }
      else { int c = attach(out, nout, lbd < 1 ? 1 : lbd); if (broken) return -2; push(&learnt, c); USED(c) = (int)conflicts; set(out[0], c); }
      bump /= 0.95;
      if (learnt.n > cleanup) { forget(); cleanup += 500; if (used > ROOM / 2) tidy(); }
      if (used > ROOM / 4 * 3) { forget(); tidy(); }
      if (conflicts >= stop) { back(0); return -1; }
      if (wander && conflicts >= turn_at) { back(depth > nassumed ? nassumed : depth); rephase(); }
      if (conflicts >= until) { restart++; until = conflicts + (wander ? 30 : 100) * luby(restart); if (depth > nassumed) back(nassumed); }
      continue;
    }
    if (!depth) settle();
    int next = -1;
    while (depth < nassumed) {
      int l = assumed[depth];
      if (value[l] > 0) starts[depth++] = ntrail;
      else if (value[l] < 0) { blame(l); last_step(); back(0); return 0; }
      else { next = l; break; }
    }
    if (next < 0) {
      while (nheap) {
        int v = heap[0];
        heap[0] = heap[--nheap]; at[heap[0]] = 0; at[v] = -1;
        if (nheap) down(0);
        if (!value[2 * v]) { next = 2 * v + !(wander && aim[v] ? aim[v] & 1 : phase[v]); break; }
      }
      if (next < 0) return 1;                      /* everything is answered */
      decisions++;
    }
    starts[depth++] = ntrail;
    set(next, 0);
  }
}
EXPORT int w_value(int v) { return value[2 * v] > 0; }
EXPORT void w_phase(int v, int yes) { phase[v] = (u8)yes; }
EXPORT void w_like(int v, double how) { activity[v] = how * bump; if (at[v] >= 0) { up(at[v]); down(at[v]); } }
EXPORT int w_core_size(void) { return ncore; }
EXPORT int w_core_at(int i) { return core[i]; }
EXPORT void w_prove(int on) { proving = on; nproof = 0; }
EXPORT int *w_proof(void) { return proof; }
EXPORT int w_proof_size(void) { return nproof; }
EXPORT int w_conflicts(void) { return (int)conflicts; }
EXPORT double w_steps(void) { return (double)steps; }
EXPORT int w_used(void) { return used; }
EXPORT int w_tidied(void) { return tidied; }
