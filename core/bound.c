/* Looks for a clever sum of the rules.
 *
 * Every rule says  sum a*x >= b  with answers x between 0 and 1. Adding up rules, each taken y
 * times (y >= 0), gives another true rule. If its left side can never reach its right side, the
 * roster is impossible; and if there are costs, the sum shows that no roster is cheaper than some
 * amount. Which sum is the best one? That is the dual of a linear programme. This file finds it
 * approximately with a primal-dual gradient method with restarts (Chambolle & Pock 2011; Applegate
 * et al. 2021, "PDLP"). Being approximate does no harm: the engine rounds y to whole numbers and
 * the checker adds the rules up again, exactly.
 *
 * No library is used; compiles to WebAssembly and to a native library.
 * SPDX-License-Identifier: see LICENSE.proposed */
#define EXPORT __attribute__((visibility("default")))
#define COLS 40000
#define ROWS 60000
#define TERMS 900000
typedef double f64;

static int n, m, nnz, room_left;
static int row_at[ROWS + 1], row_col[TERMS], col_at[COLS + 1], col_row[TERMS];
static f64 row_val[TERMS], col_val[TERMS];                     /* scaled */
static f64 b[ROWS], c[COLS], top[COLS], low[COLS];             /* scaled */
static f64 rs[ROWS], cs[COLS];                                 /* scales */
static f64 x[COLS], y[ROWS], xs[COLS], ys[ROWS], x0[COLS], y0[ROWS], g[COLS], ax[ROWS], ax0[ROWS], best[ROWS], mean_x[COLS], mean_y[ROWS];
static f64 found;

static f64 root(f64 a) { return __builtin_sqrt(a); }
static f64 size(f64 a) { return a < 0 ? -a : a; }

EXPORT void l_reset(int cols) { n = cols; m = nnz = 0; room_left = cols <= COLS; for (int j = 0; j < n; j++) { c[j] = 0; low[j] = 0; top[j] = 1; } row_at[0] = 0; }
EXPORT void l_term(int col, f64 a) { if (nnz < TERMS) { row_col[nnz] = col; row_val[nnz++] = a; } else room_left = 0; }
EXPORT void l_row(f64 need) { if (m < ROWS) { b[m++] = need; row_at[m] = nnz; } else room_left = 0; }
EXPORT void l_cost(int col, f64 a) { c[col] = a; }
EXPORT int l_ok(void) { return room_left; }

static void columns(void) {
  for (int j = 0; j <= n; j++) col_at[j] = 0;
  for (int k = 0; k < nnz; k++) col_at[row_col[k] + 1]++;
  for (int j = 0; j < n; j++) col_at[j + 1] += col_at[j];
  for (int i = 0; i < m; i++) for (int k = row_at[i]; k < row_at[i + 1]; k++) { int to = col_at[row_col[k]]++; col_row[to] = i; col_val[to] = row_val[k]; }
  for (int j = n; j > 0; j--) col_at[j] = col_at[j - 1];
  col_at[0] = 0;
}
static void scale(void) {
  for (int i = 0; i < m; i++) rs[i] = 1;
  for (int j = 0; j < n; j++) cs[j] = 1;
  for (int turn = 0; turn < 11; turn++) {
    f64 *r = xs, *q = ys; (void)r;
    for (int j = 0; j < n; j++) xs[j] = 0;
    for (int i = 0; i < m; i++) {
      q[i] = 0;
      for (int k = row_at[i]; k < row_at[i + 1]; k++) {
        f64 a = size(row_val[k]);
        if (turn < 10) { if (a > q[i]) q[i] = a; if (a > xs[row_col[k]]) xs[row_col[k]] = a; } else { q[i] += a; xs[row_col[k]] += a; }
      }
    }
    for (int i = 0; i < m; i++) q[i] = q[i] > 0 ? 1 / root(q[i]) : 1;
    for (int j = 0; j < n; j++) xs[j] = xs[j] > 0 ? 1 / root(xs[j]) : 1;
    for (int i = 0; i < m; i++) { rs[i] *= q[i]; for (int k = row_at[i]; k < row_at[i + 1]; k++) row_val[k] *= q[i] * xs[row_col[k]]; }
    for (int j = 0; j < n; j++) cs[j] *= xs[j];
  }
  for (int i = 0; i < m; i++) b[i] *= rs[i];
  for (int j = 0; j < n; j++) { c[j] *= cs[j]; top[j] = 1 / cs[j]; }
}
static void times(const f64 *v, f64 *out) { for (int i = 0; i < m; i++) { f64 s = 0; for (int k = row_at[i]; k < row_at[i + 1]; k++) s += row_val[k] * v[row_col[k]]; out[i] = s; } }
static void times_back(const f64 *v, f64 *out) { for (int j = 0; j < n; j++) { f64 s = 0; for (int k = col_at[j]; k < col_at[j + 1]; k++) s += col_val[k] * v[col_row[k]]; out[j] = s; } }

/** What the sum with these factors proves: no solution costs less. */
static f64 worth(const f64 *v) {
  f64 s = 0;
  for (int i = 0; i < m; i++) s += v[i] * b[i];
  times_back(v, g);
  for (int j = 0; j < n; j++) { f64 r = c[j] - g[j]; if (r < 0) s += r * top[j]; }
  return s;
}
/** How far x is from obeying the rules. */
static f64 missing(const f64 *v) { times(v, ax0); f64 s = 0; for (int i = 0; i < m; i++) { f64 d = b[i] - ax0[i]; if (d > 0) s += d * d; } return root(s); }
static f64 price(const f64 *v) { f64 s = 0; for (int j = 0; j < n; j++) s += c[j] * v[j]; return s; }
static void consider(const f64 *v) { f64 w = worth(v); if (w > found) { found = w; for (int i = 0; i < m; i++) best[i] = v[i]; } }

static f64 step, weight; static int ready;
/** Before l_run: scales the numbers and measures how long a step may be. */
EXPORT void l_begin(void) {
  scale(); columns();
  for (int j = 0; j < n; j++) xs[j] = 1 + (j * 7919 % 101) * 0.01;
  f64 norm = 1;
  for (int k = 0; k < 40; k++) { times(xs, ys); times_back(ys, xs); f64 s = 0; for (int j = 0; j < n; j++) s += xs[j] * xs[j]; norm = root(s); if (norm == 0) norm = 1; for (int j = 0; j < n; j++) xs[j] /= norm; }
  step = 0.95 / root(norm);
  f64 nb = 0, nc = 0;
  for (int i = 0; i < m; i++) nb += b[i] * b[i];
  for (int j = 0; j < n; j++) nc += c[j] * c[j];
  weight = nb > 0 && nc > 0 ? root(nc / nb) : 1;
  for (int j = 0; j < n; j++) x[j] = x0[j] = 0;
  for (int i = 0; i < m; i++) { y[i] = y0[i] = best[i] = 0; }
  found = 0; ready = 1;
}
/** Goes on for `turns` steps, or until the sum is worth `goal`. Returns what is proven so far. */
EXPORT f64 l_run(int turns, f64 goal) {
  for (int done = 0; done < turns && found < goal;) {
    int part = 0; f64 before = 1e300, last = 1e300;
    for (int j = 0; j < n; j++) mean_x[j] = 0;
    for (int i = 0; i < m; i++) mean_y[i] = 0;
    times(x, ax);
    for (;;) {
      f64 tau = step / weight, sigma = step * weight;
      times_back(y, g);
      for (int j = 0; j < n; j++) { f64 v = x[j] - tau * (c[j] - g[j]); x[j] = v < 0 ? 0 : v > top[j] ? top[j] : v; mean_x[j] += x[j]; }
      times(x, ax0);
      for (int i = 0; i < m; i++) { f64 v = y[i] + sigma * (b[i] - 2 * ax0[i] + ax[i]); y[i] = v < 0 ? 0 : v; ax[i] = ax0[i]; mean_y[i] += y[i]; }
      part++; done++;
      if (part % 40 == 0 || done >= turns) {
        for (int j = 0; j < n; j++) xs[j] = mean_x[j] / part;
        for (int i = 0; i < m; i++) ys[i] = mean_y[i] / part;
        consider(y); consider(ys);
        f64 gap = price(xs) - worth(ys), err = root(gap * gap / (weight * weight + 1e-12) * weight + weight * missing(xs) * missing(xs));
        if (before == 1e300) before = err;
        if (found >= goal || done >= turns || err < 0.2 * before || (err < 0.8 * before && err > last) || part > 0.36 * done + 400) break;
        last = err;
      }
    }
    /* start again from the average; balance how far x and y have moved */
    f64 dx = 0, dy = 0;
    for (int j = 0; j < n; j++) { x[j] = mean_x[j] / part; dx += (x[j] - x0[j]) * (x[j] - x0[j]); x0[j] = x[j]; }
    for (int i = 0; i < m; i++) { y[i] = mean_y[i] / part; dy += (y[i] - y0[i]) * (y[i] - y0[i]); y0[i] = y[i]; }
    if (dx > 1e-20 && dy > 1e-20) { f64 t = root(dy / dx); weight = root(weight * t); }
  }
  return found;
}
/** The answers the method leans to: a good first guess for the search. */
EXPORT f64 l_answer(int j) { return x0[j] * cs[j]; }
/** How often rule i is taken in the best sum so far. */
EXPORT f64 l_factor(int i) { return best[i] * rs[i]; }
