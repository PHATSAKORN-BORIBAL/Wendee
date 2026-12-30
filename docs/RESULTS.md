# Results

Made-up hospital wards (`tools/teams.js`): three shifts, 31 days, the rules of
[RULES.md](RULES.md), shift leaders, random leave and wishes. Measured on one core of:

<!-- begin:machine -->
Intel(R) Xeon(R) Processor, 1 of 2 cores, Node v22.24.0
<!-- end:machine -->

In a browser on a similar computer the times are about the same; phones are slower. The files
behind the tables are in `results/`; `make measure` writes them anew. The search uses the clock,
so numbers change a little from run to run.

## Planning

Work for 88 to 94% of the shifts that the people may do. The score (middle of five wards) adds up
the prices of everything that is not ideal; 0 is a perfect month, a night more than one's share
costs 6, a lost wish 8.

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

## Impossible months

As much work as the people may do together or more, and twice as much leave as above.

<!-- begin:never -->
| People | Shifts asked for / all limits together | Impossible, proof accepted by the checker | Seconds, middle / worst | Steps of the proof | More people needed | Number proven smallest |
|---|---|---|---|---|---|---|
| 8 | 175 / 176 | 5 of 5 | 0.22 / 0.30 | 1 | 1 – 2 | 5 of 5 |
| 8 | 206 / 176 | 5 of 5 | 0.21 / 0.22 | 1 | 2 | 5 of 5 |
| 15 | 330 / 330 | 4 of 5 | 4.7 / 4.9 | 1 – 1421 | 1 | 4 of 4 |
| 15 | 392 / 330 | 5 of 5 | 0.38 / 0.42 | 1 | 3 | 5 of 5 |
| 25 | 578 / 550 | 5 of 5 | 0.63 / 0.67 | 1 | 2 | 5 of 5 |
| 25 | 640 / 550 | 5 of 5 | 0.60 / 0.64 | 1 | 5 | 5 of 5 |
| 40 | 888 / 880 | 5 of 5 | 0.86 / 0.88 | 1 | 1 | 5 of 5 |
| 40 | 1043 / 880 | 5 of 5 | 0.83 / 0.83 | 1 | 8 | 5 of 5 |
| 60 | 1353 / 1320 | 5 of 5 | 1.0 / 1.0 | 1 | 2 – 3 | 5 of 5 |
| 60 | 1570 / 1320 | 5 of 5 | 0.93 / 0.95 | 1 | 12 – 13 | 5 of 5 |
<!-- end:never -->

"Steps of the proof" is 1 if one sum of rules is enough. Where the limits together are just
enough (15 people), leave and rest decide: one ward was possible, the others needed longer proofs. Extra
people can do everything and have the same limit of 22 shifts.

## Sudden leave

Somebody who has a shift on day 11 is away for one or three days.

<!-- begin:repair -->
| People | Days away | Changes for others, middle / most | Proven smallest, accepted by the checker | Seconds, middle / worst | Broken rules |
|---|---|---|---|---|---|
| 10 | 1 | 1 / 3 | 5 of 5 | 0.13 / 0.28 | 0 |
| 10 | 3 | 2 / 7 | 5 of 5 | 0.29 / 0.48 | 0 |
| 15 | 1 | 1 / 1 | 5 of 5 | 0.18 / 0.19 | 0 |
| 15 | 3 | 2 / 4 | 5 of 5 | 0.22 / 0.39 | 0 |
| 20 | 1 | 1 / 1 | 5 of 5 | 0.25 / 0.25 | 0 |
| 20 | 3 | 3 / 3 | 5 of 5 | 0.27 / 0.68 | 0 |
| 30 | 1 | 1 / 1 | 5 of 5 | 0.37 / 0.44 | 0 |
| 30 | 3 | 3 / 3 | 5 of 5 | 2.2 / 2.4 | 0 |
| 40 | 1 | 1 / 1 | 5 of 5 | 0.57 / 0.59 | 0 |
| 40 | 3 | 3 / 3 | 5 of 5 | 3.2 / 3.7 | 0 |
| 60 | 1 | 1 / 1 | 5 of 5 | 0.83 / 0.88 | 0 |
| 60 | 3 | 2 / 3 | 4 of 5 | 1.2 / 6.7 | 0 |
<!-- end:repair -->

## How small can a team be?

If everybody could do every shift, nobody were on leave and all had the same limit. The work is that
of a full ward of the given size.

<!-- begin:smallest -->
| Work of a ward of | People needed at least | Proof accepted | Seconds |
|---|---|---|---|
| 10 | 10 | yes | 0.25 |
| 20 | 20 | yes | 0.47 |
| 40 | 37 | yes | 0.98 |
<!-- end:smallest -->

## Compared with a well-known solver

Exactly the same question (all rules, same prices) for HiGHS, a good free solver for general
problems, with its usual settings and more time. **This says nothing about HiGHS in general:** the
search here was made for rosters and starts by obeying the rules, while HiGHS works on all sides at
once. Lower is better; "no roster is below" is what each has proven.

<!-- begin:compare -->
| People | Team | Score: app, 10 s | Score: HiGHS, 60 s | No roster is below: app, 10 s | HiGHS, 60 s |
|---|---|---|---|---|---|
| 10 | 1 | 20 | 399 | 4 | 9.0 |
| 10 | 2 | 11 | 4,583 | 1 | 1.0 |
| 10 | 3 | 12 | 4,910 | 2 | 4.0 |
| 15 | 1 | 21 | 6,868 | 2 | 3.0 |
| 15 | 2 | 17 | 6,737 | 1 | 1.0 |
| 15 | 3 | 15 | 7,084 | 0 | 0 |
| 25 | 1 | 11 | 9,990 | 8 | 8.0 |
| 25 | 2 | 4 | 10,061 | 1 | 1.0 |
| 25 | 3 | 6 | 10 | 0 | 0 |
| 40 | 1 | 384 | 18,962 | 16 | 16.0 |
| 40 | 2 | 184 | 18,796 | 1 | 1.0 |
| 40 | 3 | 213 | 18,594 | 0 | 0 |
<!-- end:compare -->
