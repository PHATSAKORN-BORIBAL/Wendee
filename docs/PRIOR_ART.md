# What exists already

Searched on 29 December 2026, in Thai and English, with a web search; not a complete survey.
Planning shifts by computer is an old and well-studied problem, and there are many programs.

| Project | What it does | What was not found there |
|---|---|---|
| hnss, a Thai ward roster page | random search ("simulated annealing"); advises to press again until all marks are green | an answer to "is it possible at all?" |
| chitpisut "Nurse Roster", drkulapol/nurse_shift, shift-optimizer.com, NurseTable (Thai) | plan or keep ward rosters | reasons, proofs, smallest ways out |
| shift-solver | the solver HiGHS in the browser, MIT licence; plans a week, tries single small changes if it is impossible | whole months, combinations of changes, repair after leave, proof |
| [j3soon/nurse-scheduling](https://github.com/j3soon/nurse-scheduling) | web app with Google's CP-SAT on a server | reasons in plain words, proof |
| [MoFirouzT/roster-replan-optimizer](https://github.com/MoFirouzT/roster-replan-optimizer) | after sick leave, stays as near as possible to the published roster; Belgian labour law; checks every answer a second time with separate code; CP-SAT | an app for everybody, reasons for an impossible month |
| [Schedule Explainer](https://www.ifaamas.org/Proceedings/aamas2020/pdfs/p2101.pdf) (AAMAS 2020) | explains schedules to lay users with formal argumentation | planning a real month |
| Commercial systems, for example SmartRoster | complete workforce management | free, offline, open |

Research has proofs for solvers with counting rules (VeriPB and others) and explanations made from
them. Users of a well-known solver report the need: messages about impossible schedules were
["so cryptic"](https://groups.google.com/g/or-tools-discuss/c/u2pm4Io4R-w) that nobody could tell
what to change.

**What seems to be new here is the combination:** a free page that works offline and plans a month,
says in plain words why a month is impossible, has that checked by a separate program, works out
the smallest way out of several kinds, and repairs with the proven smallest number of changes.
No such thing was found; that does not mean that none exists.

No code was taken from any of these projects.
