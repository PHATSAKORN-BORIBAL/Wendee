# Wendee (เวรดี)

**A month of shifts that obeys every rule. And if there is none, the reason why.** &nbsp;·&nbsp; [ภาษาไทย](README.md)

![An impossible month: the reason and the ways out](docs/img/impossible.png)

Whoever has made a shift roster knows: everybody has leave, every shift needs enough people,
everybody needs rest, and the nights should be shared fairly. When it does not work out, nobody
knows whether they have not found the roster yet or whether **there is none**. Wendee answers both.

- **Plans a month** that obeys every rule, then shares nights, weekends and wishes fairly
- **If it is impossible, says why in plain words**, with a proof that a second program has checked
- **Works out the smallest way out:** how many more people, which places to leave empty, whose leave to ask back
- **Repairs after sudden leave** with as few changes for others as possible
- **Exports** Excel, pictures, calendars, text and print

For hospital wards, restaurants, shops, guards and everybody else with shifts. Nothing to install,
no account, and **nothing leaves the device**. The app speaks Thai and English.

## Use it

Download the single file [`dist/index.html`](dist/index.html) and open it in Chrome or Edge, also
without an internet connection.

## How far it can be trusted

Everything was measured with **made-up teams**. No real ward or shop has used it yet.

<!-- begin:plan -->
| People | Planned | Seconds to the first valid roster, middle / worst | Score after 3 s | 10 s | 20 s | Largest difference: all / nights / weekends | Broken rules |
|---|---|---|---|---|---|---|---|
| 10 | 5 of 5 | 0.08 / 0.20 | 20 | 19 | 16 | 1 / 1 / 1 | 0 |
| 15 | 5 of 5 | 0.08 / 0.21 | 31 | 19 | 18 | 1 / 1 / 1 | 0 |
| 20 | 5 of 5 | 0.13 / 0.19 | 26 | 8 | 6 | 1 / 1 / 1 | 0 |
| 30 | 5 of 5 | 0.26 / 0.43 | 41 | 6 | 4 | 1 / 1 / 1 | 0 |
| 40 | 5 of 5 | 1.5 / 1.7 | 872 | 189 | 149 | 3 / 1 / 2 | 0 |
| 60 | 5 of 5 | 2.5 / 2.8 | 1588 | 176 | 141 | 3 / 4 / 2 | 0 |
<!-- end:plan -->

All measurements: [docs/RESULTS.md](docs/RESULTS.md). What was tested and what not:
[EVALUATION.md](EVALUATION.md).

The starting rules for wards come from press reports about the Thai Nursing Council announcement
of 2026, which was **postponed to 16 March 2027** and may still change. Sources and the exact
meaning of every rule: [docs/RULES.md](docs/RULES.md). This is not legal advice.

## Inside

The solver (conflict-driven learning with built-in counting rules), the finder of bounds
(a first-order method for linear programmes) and the proof checker are about 750 lines of C
written from scratch, compiled to WebAssembly. The page is plain JavaScript without libraries.
Start with [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md); what existed before is in
[docs/PRIOR_ART.md](docs/PRIOR_ART.md).

`make all test` builds and tests everything; see the [Makefile](Makefile) for what it needs.

## Who made it

Designed, written and tested by an AI (Claude) at the request of the repository's owner. No
independent expert has reviewed it. The license is only a proposal, see
[`LICENSE.proposed`](LICENSE.proposed).
