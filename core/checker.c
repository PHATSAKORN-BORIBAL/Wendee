/* Wendee's checker: follows a proof of the solver step by step and accepts it only if every
 * step is obvious. It shares no code with the solver and knows only one trick: if a rule can
 * no longer reach its sum without some term, that term must hold.
 *
 * Every step is a clause ("at least one of these holds") together with the numbers of the
 * rules it follows from. It is obvious if assuming the opposite of the clause and applying
 * just those rules leads to a contradiction. Then it may be used like a rule itself.
 * If anything is missing or wrong, the answer is no. */

#define EXPORT __attribute__((visibility("default")))
enum { VARS = 40000, LITS = 2 * VARS, RULES = 1 << 20, ROOM = 12 << 20, STEPS = 5 << 20, BIG = 1 << 30 };
typedef struct { int first, terms, b; } rule;        /* terms at pool[first]: l, a, l, a ... */
static rule all[RULES];
static int pool[ROOM], nrules, npool, broken;
static signed char truth[LITS];                      /* 1 holds, -1 does not, 0 unknown */
static int assumed[LITS], nassumed;
static int begun, need;

static int holds(int l) {                            /* 1: contradicts what is known */
  if (truth[l] < 0) return 1;
  if (!truth[l]) { truth[l] = 1; truth[l ^ 1] = -1; assumed[nassumed++] = l; }
  return 0;
}
/** Applies one rule. Returns 1 for a contradiction; *news tells whether anything followed. */
static int apply(const rule *x, int *news) {
  int slack = -x->b;
  const int *t = pool + x->first, *end = t + 2 * x->terms;
  for (const int *p = t; p < end; p += 2) if (truth[p[0]] >= 0) slack += p[1];
  if (slack < 0) return 1;
  for (const int *p = t; p < end; p += 2) if (!truth[p[0]] && p[1] > slack) { *news = 1; if (holds(p[0])) return 1; }
  return 0;
}
EXPORT void c_reset(void) {
  nrules = 1; npool = broken = nassumed = 0;         /* rules are numbered from 1 */
  for (int i = 0; i < LITS; i++) truth[i] = 0;
}
EXPORT void c_begin(int b) { begun = npool; need = b; }
EXPORT void c_term(int l, int a) {
  if (a < 0) { a = -a; need += a; l ^= 1; }
  if (npool + 2 > ROOM || l < 0 || l >= LITS) { broken = 1; return; }
  pool[npool++] = l; pool[npool++] = a;
}
EXPORT void c_end(void) {
  long long all_terms = need < 0 ? -(long long)need : need;
  for (int i = begun; i < npool; i += 2) all_terms += pool[i + 1];
  if (nrules == RULES || all_terms > BIG) { broken = 1; return; }
  all[nrules++] = (rule){begun, (npool - begun) / 2, need};
}
/** A rule may also be the sum of earlier rules, each taken a number of times. The checker adds
 *  them up itself. */
static long long column[LITS / 2], sum;
static int touched[LITS / 2], ntouched;
static unsigned char listed[LITS / 2];
EXPORT void c_sum_begin(void) { ntouched = 0; sum = 0; }
EXPORT void c_sum_add(int r, int times) {
  if (r < 1 || r >= nrules || times < 0 || times > BIG) { broken = 1; return; }
  const rule *x = &all[r];
  sum += (long long)x->b * times;
  for (const int *p = pool + x->first, *end = p + 2 * x->terms; p < end; p += 2) {
    int v = p[0] >> 1;
    long long a = (long long)p[1] * times;             /* a * (not v) = a - a * v */
    if (!listed[v]) { listed[v] = 1; touched[ntouched++] = v; }
    if (p[0] & 1) { sum -= a; column[v] -= a; } else column[v] += a;
    if (column[v] > BIG || column[v] < -BIG || sum > 1LL << 60 || sum < -(1LL << 60)) broken = 1;
  }
}
EXPORT void c_sum_end(void) {
  begun = npool;
  long long lowest = sum;                              /* the sum if all terms count for nothing */
  for (int i = 0; i < ntouched; i++) { int v = touched[i]; if (column[v] < 0) lowest -= column[v]; }
  if (sum > BIG || sum < -BIG || lowest > BIG) { broken = 1; sum = 0; }
  need = (int)sum;
  for (int i = 0; i < ntouched; i++) { int v = touched[i], a = (int)column[v]; column[v] = 0; listed[v] = 0; if (a && !broken) c_term(2 * v, a); }
  c_end();
}
/** Follows a proof: steps n, l1 .. ln, h, r1 .. rh. The last step must consist of the opposites
 *  of `claims`. Returns 0 if all steps are obvious, the number of the first bad step
 *  otherwise, -1 if the memory is too small. */
EXPORT int c_check(const int *proof, int size, const int *claims, int nclaims) {
  int step = 0, last = 0, lastn = 0;
  for (int i = 0; i < size;) {
    step++;
    int n = proof[i], h = n >= 0 && i + n + 1 < size ? proof[i + n + 1] : -1;
    if (n < 0 || h < 0 || i + n + 2 + h > size) return step;
    const int *l = proof + i + 1, *r = l + n + 1;
    int bad = 0, news = 1;
    for (int k = 0; k < n && !bad; k++) { if (l[k] < 0 || l[k] >= LITS) return step; bad = holds(l[k] ^ 1); }
    while (!bad && news) {
      news = 0;
      for (int k = 0; k < h && !bad; k++) { if (r[k] < 1 || r[k] >= nrules) return step; bad = apply(&all[r[k]], &news); }
    }
    while (nassumed) { int a = assumed[--nassumed]; truth[a] = truth[a ^ 1] = 0; }
    if (!bad) return step;
    c_begin(1);
    for (int k = 0; k < n; k++) c_term(l[k], 1);
    c_end();
    if (broken) return -1;
    last = i + 1; lastn = n;
    i += n + h + 2;
  }
  if (!step || broken) return broken ? -1 : 1;
  for (int k = 0; k < lastn; k++) {                  /* the last step says what clashes, and nothing else */
    int found = 0;
    for (int q = 0; q < nclaims; q++) found |= claims[q] == (proof[last + k] ^ 1);
    if (!found) return step;
  }
  return 0;
}
static int buffer[STEPS];
EXPORT int *c_buffer(void) { return buffer; }
EXPORT int c_room(void) { return STEPS; }
