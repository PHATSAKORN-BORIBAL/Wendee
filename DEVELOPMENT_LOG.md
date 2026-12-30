# Development log

## The idea

Shift rosters are made by hand in most wards, shops and guard teams. Many programs help, and a few
plan by themselves. What a search did not find was a free one that says **why** a month cannot
work and what the smallest change would be. In 2026 the Thai Nursing Council announced new limits
for working hours; nurses protested that there are not enough people for them. "Can our ward obey
these rules at all, and if not, how many people are missing?" is a question with an exact answer.
See [docs/PRIOR_ART.md](docs/PRIOR_ART.md).

Decisions at the start: one HTML file, no server; own solver, because no library was at hand that
runs in a browser, explains and proves; and a second program that checks its proofs.

## Round 1: from "no answer" to "impossible because"

| | Before | After | What helped |
|---|---|---|---|
| Checking a proof of 17,000 steps | 65 s | 0.07 s | every step names the rules it follows from |
| Wards of 15 to 40 people with too much work | 15 of 18 without an answer after 10 s | all proven impossible within 0.05 s | counting ahead: "at least k shifts this week" as questions of their own |
| First roster for 24 full teams | 16 not found in 5 s | 2 not found | going on from the best attempt, now and then with changed guesses |

The two that were still not found turned out to be impossible: HiGHS proved it in a second. No
learning from dead ends finds that quickly, because the reason is a sum of hundreds of rules. That
led to `core/bound.c`, which looks for such sums, and to the checker learning to add. Now those
two take 0.1 s as well, and the same sums prove that a way out is the smallest.

## Round 2: is it true?

The app's answers were compared with a second translation of the same rules, solved by HiGHS, on
random small teams. All answers "possible" and "impossible" agreed at once. The **reasons** did not:

- **In 4 of 160 teams the named rules alone were not impossible.** The counting ahead had silently
  assumed that nobody works two shifts a day. That is true only because of the rest between
  shifts, and that rule was not named. Now it is.
- Somebody who had worked too many hours in the last days of the *old* month made the whole new
  month impossible. The past cannot be changed, so now it only forbids adding more.
- "Six empty places" were three people: a missing shift leader was counted once as a person and
  once as a leader.
- The app said "proven" for the smallest way out although only the solver had said so. Now the
  checker has to agree, or the text is "according to the solver".
- **The date was wrong.** The texts said that the nursing rules are in force since 11 March 2026.
  Collecting links for the documents showed that they were postponed two weeks later, to 16 March
  2027. The app now says so.

- Later: "7 more people are enough" for a ward of 40 was too optimistic. The imagined new people had
  no monthly limit, but got one as soon as the user accepted them. It is 8.

Afterwards 300 more random teams, 205 of them impossible: no difference.

## Round 3: using it like a person

- After sudden leave the replacement was somebody who had asked for that day off, although another
  person could have come. Granted wishes now have a small price, below that of a changed box.
- The calculation of ways out always took at least three seconds, even for trivial cases, because
  the search for a sum did not notice that there was none. "One place empty is enough": 3.2 s
  before, 0.3 s after.
- "At least 1 day of leave must be given back; 4 found" was all it could say about the example.
  Climbing from below (nothing may be paid, one, two, ...) now proves at least 3. That 4 are really
  needed takes longer than the app waits; it says so.
- A correct reason is useless if nobody can read it: a list of eleven clashing rules became "Day 13
  needs three shift leaders. Six are on leave. Two are left."
- On the phone the table of people was three buttons high per person; in print the letters were
  tiny; an empty line read "null".
- If somebody changed the team or pressed "undo" while a roster was still being made, the answer
  could arrive later and overwrite the change. Now a calculation that was given up can no longer
  write anything.
- 2,024 random clicks and entries on the last versions: no error.

## Round 4: large teams were obeying the rules, but not fair

The first full measurement showed that teams of 40 and 60 got a valid roster quickly and then
hardly improved. The search asks for the most important wishes first ("nobody far above their
share of nights"). With 40 people it gave up on them after 25 thousandths of a second and dropped
four in ten at random, among them the most important ones. Now it looks longer and changes its
guesses before it asks for less.

| Middle of five wards after 20 s | Before | After |
|---|---|---|
| 40 people: score (0 is perfect) | 1,074 | 149 |
| 40 people: largest difference in nights | 3 to 6 | 1 |
| 60 people: score | 927 | 141 |
| 60 people: largest difference in nights | 3 to 7 | 1 to 4 |

## Known weak points

Teams above 40, very full teams with somebody away for two weeks (many more changes than
necessary), and the last step of some "smallest way out" questions. And the largest: nobody who
makes real rosters has tried it.
