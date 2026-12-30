# The rules, exactly

`app/model.js` (for the solver), `app/check.js` (counts a finished roster) and
`tests/other_way.py` (for HiGHS, and a second count) were each written from this page.

A **shift** belongs to the day on which it begins; it has a beginning and an end in minutes after
midnight of that day, and may end on the next day. It is a **night shift** if at least three of
its hours lie between midnight and 5:00, and a **long shift** if it takes 12 hours or more.
A **week** runs from Monday to Sunday, also when the month begins in the middle of it.
The seven days before the month are known facts: they count for every rule about days in a row,
rest and hours, but nothing about them can be changed.

| Rule | Meaning |
|---|---|
| Need | On every day a row of the table asks for n people on a shift; with a role, for n people who have it. A row without a role also has an upper limit: n plus "extra allowed". |
| Rest | Between the end of one shift and the beginning of the next lie at least so many hours. Two shifts that overlap are never possible. |
| Rest after a night | The same after a night shift if the next shift is not a night shift. |
| Hours a day | All shifts that begin on one day together. |
| Hours a week | All shifts that begin in one week together. If the days before the month alone were already too much, nothing more may be added in that week. |
| Days, nights, long shifts in a row | At most so many days one after the other with a shift / a night shift / a long shift. |
| Whole weekends off | At least so many Saturday-Sunday pairs without a shift, both days inside the month. In a month with fewer such pairs: all of them. |
| Days off | At least so many days of the month without a shift. |
| At most / at least | Number of shifts of one person in the month. |
| Cannot do | This person never works this shift. |
| Leave | No shift that begins on this day. A night shift that began the day before is not affected. |
| Pin | Exactly this: the named shift is worked, or no shift. |
| Apart / together | Never on the same shift on the same day / whenever the first works a shift, so does the second. |

Wishes and fairness are not rules but have a price; the app looks for the lowest sum.
Fairness: everybody's number of shifts, of night shifts, and of shifts on Saturdays, Sundays and
holidays should be as near as possible to their share. The price rises with the distance.

## Where the starting values come from

- **11 hours of rest, 12 hours a day, 52 hours a week including overtime and on call, 12-hour
  shifts on at most 3 days in a row:** announcement of the Thai Nursing Council on nurses' working
  hours, B.E. 2569 (2026), as reported by [Thai PBS](https://www.thaipbs.or.th/news/content/503191),
  [JS100](https://www.js100.com/en/site/news/view/159895) and the
  [Government Public Relations Department](https://prd.go.th/main/article/2ac3bafe-2b8a-46ed-a3c2-e2a48c47d52f).
  **It is not in force yet:** a second announcement of 27 March 2026 moved the beginning to
  **16 March 2027** ([Bangkokbiznews](https://www.bangkokbiznews.com/news/news-update/1227174),
  [Thairath](https://www.thairath.co.th/news/society/2920715)), and the council said that it is
  collecting opinions for a new version
  ([Hfocus](https://www.hfocus.org/content/2026/03/37537)). The text in the Royal Gazette was
  not read directly. "Not more than 3 days in one week" is applied as "not more than 3 in a row".
- **At most 6 days in a row, 48 hours a week, 8 hours a day** (shop): general Thai labour law as
  reported in the press. Hospitals run by the state follow other regulations.
- **At most 3 nights in a row, one whole weekend off, 22 shifts a month, all numbers of people,
  everything for 12-hour guards:** examples, not law.

All of them can be changed or switched off in the app. This is not legal advice.
