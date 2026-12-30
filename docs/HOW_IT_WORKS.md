# How it works

A month for 16 nurses with three shifts is 1,488 yes-or-no questions: does this person work this
shift on this day? There are more ways to answer them than atoms in the universe, and most break
some rule. This page explains how the app finds a good answer, how it can be sure that there is
none, and why it does not have to be believed blindly.

```
 team, needs, rules, leave
        │  app/model.js
        ▼
 counting rules over yes-or-no questions ──────────────┐
        │                                              │
        ▼                                              ▼
 core/solver.c                                  core/bound.c
 answers, learns from dead ends,                looks for a sum of rules
 writes down every step                         that cannot come out right
        │ roster              │ steps                  │ factors
        ▼                     ▼                        ▼
 app/check.js            core/checker.c: follows every step, adds up every sum
 counts it by hand       and accepts only what is obvious
```

## Everything is a counting rule

"Three people on the night of the 5th" is *n₁ + n₂ + … ≥ 3*. "At most six days in a row" is
*−w₁ − … − w₇ ≥ −6*. Every rule of [RULES.md](RULES.md) becomes such sums. Each group of them
that a person would call one rule ("Ann's rest between shifts") gets a **switch**: the solver
assumes that all switches are on. If that is impossible, it can name the switches that clash.

## The solver

`core/solver.c`, about 500 lines of C without any library. It answers one question, follows all
consequences, answers the next. At a dead end it works out which few answers were to blame, notes
that as a new rule and goes back to where the rule helps. This is how modern SAT solvers work
(conflict-driven clause learning); the counting rules are built in and not translated into
thousands of small ones.

Two things made the largest difference:

- **Counting ahead.** Separate questions "does Ann work at least k shifts this week / this month"
  let the solver see that 40 shifts do not fit into 6 people. Before, impossible months with 15
  people ran for ten seconds without a result; now they take hundredths of a second.
- **Changing its mind.** While looking for a first roster it remembers the best attempt so far,
  begins again from there and now and then changes a tenth of the guesses.

## Fair, not just allowed

The first roster that obeys all rules usually takes a fraction of a second, and is terribly
unfair. Then the app asks for the ideal: nobody has more nights than others, all wishes granted,
no single working days. The solver answers which of these wishes clash, the least important one of
them is given up, and so on. After that it takes parts of the roster, some days or some people,
and thinks about them again.

## "Impossible" and how to be sure

There are two kinds of proof.

**A sum.** Take the needs of all days and the limits of all people and add them up: the shifts of
a month need 578 people in all, but 25 people may work 22 shifts each, that is 550. Whatever the
roster, that cannot work. Often the sum is much
less obvious and takes hundreds of rules with different factors. Finding the best factors is a
linear programme; `core/bound.c` solves it approximately with a gradient method. The factors are
then rounded to whole numbers, and the sum is worked out again exactly: rounding may make a proof
weaker, but never wrong.

**Steps.** Where no single sum is enough, the solver solves the problem again and writes down
every learned rule together with the numbers of the rules it follows from. Steps that nobody needs
are removed.

`core/checker.c` accepts a proof or does not. It knows two things: adding up rules, and "if this
sum cannot be reached without x, then x". It shares no code with the solver. **The app writes
"proven" with a tick only if the checker agrees;** if only the solver says so, the text is
"according to the solver".

The checker proves that the *counting rules* are impossible. That these say the same as the rules
on the screen is tested, not proven: see [RESULTS.md](RESULTS.md).

## Reasons a person can use

Both proofs name the rules they need, usually far too many. The app then tries to do without
whole kinds of rules (is it impossible even without any leave?), then without single ones. What
is left is translated: "Day 13 needs three shift leaders. Six are on leave. Two are left, and each
can do only one shift."

## The smallest way out

For every kind of help (more people, places left empty, shifts beyond somebody's limit, leave
given back, pins released) the same problem is solved with a price of 1 for each. The search
climbs from below: nothing may be paid; the solver names payments of which one is needed; one more
may be made; and so on. The first roster found this way is the cheapest one. If time runs out,
the app says what it has found and what is proven to be needed at least.

An empty place means a person from outside, who may also be the missing leader, so a place and its
role count once.

## Sudden leave

Days before the leave are frozen. Every other changed box costs 100, a granted wish that is lost
4, a person who has to change anything 1: so the number of changes comes first. The search starts
from the old roster, gives up unchanged boxes one at a time, always those that the solver names,
and then proves that it cannot be done with fewer.

## Files

| File | What it is |
|---|---|
| `core/solver.c`, `core/bound.c`, `core/checker.c` | the three parts above, compiled to WebAssembly and to native libraries for the tests |
| `app/model.js` | rules to counting rules |
| `app/engine.js` | improving, reasons, ways out, repair, proofs |
| `app/check.js`, `app/explain.js`, `app/xlsx.js` | counting by hand, plain words, Excel files |
| `app/app.js`, `app/worker.js`, `app/samples.js`, `app/text.js` | the page |
| `tests/other_way.py` | the same problems translated a second time, for HiGHS |

## Read more

- Marques-Silva, Lynce, Malik: *Conflict-Driven Clause Learning SAT Solvers*, in Handbook of Satisfiability
- Eén, Sörensson: *Translating Pseudo-Boolean Constraints into SAT* (2006); Elffers, Nordström: *Divide and Conquer: Towards Faster Pseudo-Boolean Solving* (2018)
- Marques-Silva, Planes: *On Using Unsatisfiable Cores for Solving Maximum Satisfiability* (2007): climbing from below
- Applegate et al.: *Practical Large-Scale Linear Programming using Primal-Dual Hybrid Gradient* (2021)
- Cruz-Filipe et al.: *Efficient Certified RAT Verification* (2017): proofs that name their evidence
