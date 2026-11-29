# One schedule for Home, the Day planner and the Calendar

The Day planner (Habits › Plan), the Calendar and the Home **Upcoming Schedule** used to show different things for the same day. They now read one shared schedule, so a habit, a task, a time block or an event is the same thing everywhere, and a change made in one screen is on the other two straight away.

## Why they disagreed (what was actually wrong)

There were three separate pipelines:

| Screen | What it read | What was missing |
|---|---|---|
| Calendar | `allItems()` in `calendar-ui.js`: events, tasks, time blocks, goal dates **and planned habits** | nothing: this is why habits showed correctly there |
| Home | the Calendar's `itemsBetween()`, which **filtered habits out**, then its own `summarize()` | habits, habit counts; it also ignored a tick made on the Habits screen (it only listened to two events) |
| Day planner | the task list only (`DayPlan.slots(tasks)`) | habits, time blocks, events, overlaps, free time |

So the fix is in the data layer, not in how things are drawn.

## The shared layer

* `js/schedule-core-logic.js` (`JarvisScheduleCore`, pure, unit-tested): overlap rules, the counts for a day, the list of habits that have no time, the one identifier for an occurrence.
* `js/schedule-service.js` (`JarvisSchedule`): builds the one list of items (the assembly that used to live in the Calendar), ticks any item, gives a habit a time, and tells the screens when anything changed.
* `js/schedule-habit-ui.js` (`JarvisScheduleUI.openAssign`): the one sheet for giving a habit a time, used by Home and the Day planner.
* The Calendar, Home and the Day planner no longer assemble, count, tick or reschedule on their own. The Calendar registers what only it owns (its events, its time zone, how to tick an event).

`JarvisSchedule.items(from, to)` · `.day(date)` · `.counts(date)` · `.untimedHabits(date)` · `.toggle(item)` · `.assignHabit(id, date, time, { scope })` · `.moveHabit` · `.clearHabit` · `.skipHabit` · `.onChange(fn)`

### Identifiers

One occurrence, one key, the same in every view:

| Thing | Key |
|---|---|
| habit on a day | `habit:<habitId>@<date>` |
| task | `task:<taskId>` |
| time block on a day | `block:<blockId>@<date>` |
| event on a day | `<eventId>@<date>` |

### Completing and changing things

* **Ticking** is one function (`toggle`). A habit is ticked for its own date only (`completions[date]`), so ticking today's never ticks tomorrow's. A day that has not happened yet cannot be ticked.
* A **time block that holds a task** ticks that task. A task that stands for a habit on its day is drawn once, as the habit (existing rule in `planning-core-logic.js`).
* **Every screen is told once** after any change to tasks, habits (including a tick made on the Habits screen), events, time blocks or goals (`onChange`). Before, Home only listened to two events.

## Habits in the schedule

* A habit appears on its planned days at its time, **green**, on all three screens. A habit with no time appears in **Habits without a time** (Home: its own section; Day planner: an expandable section at the top; Calendar: its existing "Habits with no set time" strip). It is never in an hour and in that list at once.
* **Length (optional).** A habit can have "Length in minutes" (Habits form, or the Calendar's schedule sheet, or when you give it a time). With a length it is a range (7:00–7:45) and overlaps like an event. Without one, only its start is tested, and nothing is guessed about how long it takes (for free time it takes a nominal 30-minute slot, as a task with a time already did).
* **Overlaps** (same rule on all three): two things with a length overlap when their times cross; a task or a habit with no length overlaps what it starts inside of, or another that starts at the same minute. Done and skipped things no longer occupy the day. The overlapping titles are written on the row ("Overlaps Team call"), not only coloured.
* **Free time** counts events, time blocks, tasks and habits (a habit with a length as its length), inside the Calendar's day hours.
* **Counts**: a habit counts once (with a time or without). Skipped days and habits done "some days a week" are not counted as due. Home: "10 today · 1 of 7 habits done · 1 overdue". Day planner: "1 of 10 done · 1 of 7 habits done · 2 habits without a time · 3 overlaps · 9 h 45 min free".
* **Never overdue.** A habit is not a task: a day you did not do it stays a missed day in Habits and does not pile up in Overdue, Next task, Upcoming deadlines or Priorities.

### Giving a habit a time

From **Add to a time** (Home or Day planner): pick a time and, if you like, a length, then **only this day** or **every day it is due**. A habit done some days a week (no fixed days) can only be given a time for one day.

* *Only this day* stores that day's time on the habit (`planMoves[date]`) without touching its usual days or time.
* *Every day it is due* gives the habit a usual time (`planTime`, `planDays`) like the Calendar's "Add a habit" does.

### Rescheduling one occurrence

Tap a habit in the Day planner (or the Calendar popup): **Move to another time** (this day only), **Back to its usual time**, **Take it off this day** (for a day it was only put on), **Skip this day**, **Edit habit**, **Open in Calendar**. A move or a new time shows an **Undo** bar in the Day planner that puts the habit's plan back exactly as it was.

## Saved data

No new storage key. New optional fields on the habit record: `planDuration` (minutes, 5–480) and `planMoves` also holding one-day times for a habit that has no usual time. A habit with neither reads exactly as before; nothing is written until you set one. They are in the same cloud/backup path as the rest of `jarvisHabits`.

## What changed on the Calendar

Its drawing and controls are the same. Two data fixes came from sharing the list: an **archived habit** and a **paused day** no longer take a slot, and a habit **skipped** for a day is marked and takes no time.

## Limits (said plainly)

* The Calendar's **Hide habits** switch hides them on the Calendar only. Home and the Day planner always show habits, because they are part of the day.
* The Day planner's **+ Add** in an hour still adds a **task**. A habit is given a time from **Add to a time** or the Habits form.
* A time block is shown in the Day planner for context (and can be ticked); it is edited in the Calendar.
* Overlaps are only as exact as the data: a habit or task with no length is only checked at its start.
* A task that is both on Home as "Next task" and in today's hour list still appears in both (as before); habits are never listed twice.

## Tests

`functions/test/schedule-core-logic.test.js`, `habit-plan-logic.test.js`, `schedule-logic.test.js` (unit). In the browser the same seeded day is checked on Home, the Day planner and the Calendar: the same habits with the same keys, no habit twice, the same counts, ticks in each screen showing in the others (today only), giving a time to a habit (this day, every day, a flexible habit), moving one occurrence and Undo, overlaps with lengths, skipping, adding and deleting a task, a habit's length from the form, and past habits staying out of Overdue.
