# Evaluation

Checked by the author (an AI), not by an independent reviewer.

## Tested

| Claim | Evidence | Command |
|---|---|---|
| The solver is right | 6,000 random problems with counting rules: the same answer as HiGHS, every proof accepted; also with 1/128 of the memory | `python3 tests/test_solver.py 6000` |
| The checker refuses false proofs | damaged proofs, proofs for possible problems, numbers that are too large | `make test` |
| The rules mean what [docs/RULES.md](docs/RULES.md) says | 300 random small teams with all kinds of rules, translated a second time in Python and solved by HiGHS: possible or not, smallest ways out and fewest changes agree in all | `python3 tests/test_answers.py 300 30000` |
| The named reasons are the reasons | the same teams with only the named rules: impossible, says HiGHS; without one of them: possible | the same |
| Every roster on the screen is counted again | `app/check.js` against a count in Python on 3,000 random rosters full of mistakes | the same |
| Good rosters in seconds | see [docs/RESULTS.md](docs/RESULTS.md) | `make measure` |
| The page works | first visit, sudden leave, pins, ways out, own team, months, Excel (opened with openpyxl and LibreOffice), picture, calendar, backup, damaged files, keyboard, phone, two languages, without workers or storage | `make e2e` |
| Nothing leaves the page | no request in any test | `make e2e` |

## Simulated

- Every team, leave and wish. Real teams have habits and unwritten rules that nobody invents.

## Not tested

- Use by somebody who makes real rosters
- Firefox and Safari; real phones (only a phone-sized window)
- Microsoft Excel itself
- Whether the rules match the text in the Royal Gazette: only press reports were read
- The translation from the rules on the screen into counting rules is tested, not proven

## Not achieved

- A proof for the best possible fairness in most months; the app then shows only the button
  "improve further"
- Fast answers for more than 40 people in very full months
- Several wards that share people

## Self-assessment

| Aspect | Grade | Reason |
|---|---|---|
| Usefulness | good | a monthly chore in every ward; the question about the new rules is current |
| Novelty | fair | planning is old; reasons, checked proofs and smallest ways out in one free page were not found elsewhere |
| Correctness | good | two translations, two solvers and a checker agree; several real mistakes were found that way |
| Proof in real life | weak | made-up teams only |
| Documentation | good | Thai and English |
