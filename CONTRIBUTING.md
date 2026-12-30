# Contributing

- `make all test` must pass, and `make e2e` for changes to the page.
- **A rule lives in four places:** `docs/RULES.md` first, then `app/model.js`, `app/check.js` and
  `tests/other_way.py`, each written from the page and not from each other. `tools/teams.js` must
  use the new rule in its random teams, or nothing is tested.
- `core/checker.c` stays small enough to be read in one sitting. It must never trust the solver.
- The word "proven" may only appear if the checker has agreed.
- Never add a real roster or real names, not even to an issue.
- The page must work as one file without a network. No analytics, no fonts or scripts from other
  sites; the security policy in `tools/build.py` stays as strict as it is.
- Do not edit `results/` or the tables made from it by hand; `make measure` writes them.
- Texts live in `app/text.js`, in Thai and English. Keep them short and plain.

Most useful next: somebody who makes real rosters and says what is missing.
