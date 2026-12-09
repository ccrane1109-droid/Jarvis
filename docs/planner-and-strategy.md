# Planning, Habits, Goals and Calendar

The old top-level tabs **Planner, Calendar, Habits, Strategy** are gone. Planning now has four tabs, in this order:

```
Planning:   Planning   |   Habits   |   Goals   |   Calendar
            (build your    (what you    (the long    (look at it
             days)          repeat)      view)        all)
```

The same bar is on every page of the section, the bottom bar's **Planning** button opens the first one, and nothing from the old layout is kept as a
second copy: there is no Strategy page, no "Planner" tab and no second Goals screen inside Habits. What used to be in them moved:

| Before | Now |
|---|---|
| Planner (Daily, Weekly, Monthly) | **Planning**, same three tabs, named **Daily / Weekly / Monthly**, with the sections listed below |
| Strategy: Vision board, SMART goals, Quarterly, Monthly, Weekly | **Goals**, same order |
| Strategy: Daily and weekly reviews | Planning: **Daily review** (Daily tab) and **Weekly review** (Weekly tab). A month has no review |
| Habits > Progress > Goals dashboard | **Goals**, under *Ultimate Goals (1–5 Years)* (one goals list, not two) |
| Strategy insights, yearly objectives, themes, money | Goals: a collapsed *Yearly objectives, themes and money* block under the SMART goals |

Nothing was moved, rewritten or deleted in your data. Goals, plan items, weekly goals, tasks, habits, calendar events, day and week records are in the
same keys as before.

## Planning

Each tab has the same bar: previous, what you are looking at, next, **Now**, **+ Add**, the compact **JARVIS** button and **⋯ More** (Search, Earlier tasks,
Routines, Planner hours, Sleep and protected times, Time block categories).

| Tab | Sections, in this order |
|---|---|
| **Daily** | Top three priorities · Daily schedule · Scheduled tasks · Scheduled habits · Daily review |
| **Weekly** | Weekly goals · Weekly schedule · Three things to do this week · Three things to stop doing this week · Weekly review |
| **Monthly** | Monthly goals · Monthly schedule · Monthly milestones · Progress toward larger goals |

Reviews exist only for a day and a week. **Progress toward larger goals** lists each open goal with its progress and the monthly goals under it this month.

## Habits

Create a habit, pick **several days at once**, give it a **time** and, with **+ Add another time**, up to six times a day. Each time is ticked on its own
(a habit "Water" at 9:00, 13:00 and 18:00 is three rows, "1 of 3" and so on). A habit that is planned appears, once, in **Planning > Daily** (Scheduled
habits and the schedule), the **Calendar** (day, week, month) and **Home**; ticking it in any of them ticks it in all. Moving it for one day moves only that
time.

## Goals

One page, in this order, each section a level of the hierarchy (how a SMART goal is made, tracked and adjusted is in [smart-goals.md](smart-goals.md)):

1. **Vision Board** (your picture, five-year vision and date; see [vision-board.md](vision-board.md))
2. **Ultimate Goals (1–5 Years)**: the goals list. Each card shows progress, the next step, and **the plan under it**: quarterly, monthly and weekly goals with their
   progress, deadlines and a *Locked* mark, and its tasks with how much concentration they need
3. **Annual Milestones** (a year at a time)
4. **Quarterly Goals**
5. **Monthly Goals**
6. **Weekly Goals**

Yearly, quarterly, monthly and weekly goals each have **two categories**: *SMART-linked* (they contribute to a larger goal: they name it, or sit under a goal
that does) and *Individual* (they stand on their own). You choose when you add one, and can change it later; the grouping is worked out from the links, so
a goal whose SMART goal was deleted simply becomes independent. Connections are shown both ways: a card says what it is part of, and a SMART goal's card
lists what is under it with its progress.

## Plan a goal for me

Enter a goal with a **target date** (Goals > **+ New Goal**) and **Plan this goal for me** is ticked. When you save, JARVIS works out, **without the AI, a
sign-in or any cost**, from the date and the numbers you gave (start, now, target; or the milestones you listed):

* **quarterly goals** to the end of the goal, each with a deadline (the end of the quarter) and the figure to reach
* **monthly goals** under them, each with a deadline (the end of the month)
* **weekly goals** for the next two weeks (a number to add that week, and steps), under the right monthly goal
* **daily tasks**: focused sessions (deep work) and a short weekly check, on your planner days, each **with a time**
* **a habit** ("Look at <goal>", five minutes) with a time, so it shows in Planning, the Calendar and Home
* **a task for each milestone** you listed that has a date

It then opens on the **review screen** (the same one the AI uses). Nothing exists until you approve it:

| You can | How |
|---|---|
| **Edit** | A row's title, deadline, day, time, minutes or concentration level |
| **Lock** | Stops a later adjustment from changing or removing it |
| **Remove** | Takes the row and everything under it out of this plan |
| **Regenerate** | *Regenerate…* asks for sessions a week, minutes a session, quarters and weeks to plan, then makes a new plan; it never goes to the AI |
| **Approve** | *Apply (n)* adds the ticked rows; *Undo this plan* removes them again (anything you had already finished stays) |

Everything it makes is marked as made by the planner (not "AI"), is linked to the goal, and appears under the goal on Goals, in Planning, on the Calendar
and on Home. **Plan it for me** is on any goal that has no plan yet; **Plan it again** and **Plan it with JARVIS** (only when the AI is on) are in the open card.

### When progress changes

The goal card compares your progress with the share of time used. When you are clearly behind (or ahead) of the pace, it says so ("You are about 24% behind…")
with **Adjust plan** and **Not now**. **Adjust plan** works the plan out again from where you are now and shows only:

* changes to the quarterly and monthly goals and weekly goals **the planner made and you did not lock** (new figures and deadlines)
* new weeks and tasks it had not planned yet

Locked items are shown as locked and switched off. **Anything you changed** (a quarterly, monthly or weekly goal you re-worded, or whose deadline you moved) is kept as you wrote it, and the review says so. Things you made yourself, finished things and tasks already in your list are left alone. A goal with only items you made by hand still offers **Plan it for me**.

### Locking and removing later

Under each goal's plan: every quarterly, monthly and weekly goal has **Edit, Lock/Unlock, Remove**, and every task **Lock/Unlock, Remove**. Removing
shows an *Undo* for a few seconds.

## Energy-based scheduling

Every task can say how much concentration it needs: **Deep work** (high), **Moderate work** (medium) or **Light work** (low). A task that says nothing is
treated as moderate, and the answer says so. **Schedule them for me** (Planning > Daily, and the week) proposes times for tasks that have none:

1. Deep work first, in the earliest free stretch that is long enough; moderate work after the first deep session; light work later, from the middle of your planner hours.
2. Around everything you already have: events, time blocks, tasks with a time and planned habits, each with a break on both sides.
3. Never inside your protected times (sleep, meals, family…) and never outside your **planner hours**. The break length is a setting (⋯ More > Planner hours).
4. On today, never before now. A locked task is not given a time. A task is never moved to another day.

You see the proposal first, and apply it (and can undo it). Plans from *Plan this goal for me* are timed the same way.

## Calendar

Everything is drawn from the same records, so a change in one place is the change everywhere, once:

| On the Calendar | From |
|---|---|
| Tasks, with their times | Planning, Goals (plan tasks), the To-Do list |
| Habits at every time | Habits (shown once, not also as a task) |
| Goal target dates and milestone dates | Goals |
| **Quarterly and monthly goal deadlines** (all-day) | the plan under a goal; they open the goal (or Planning, for an independent one) |
| Events, time blocks | Calendar, Planning |

## JARVIS (AI), optional

The AI (Plan it with JARVIS, the assistant, the daily plan…) still works as before and still needs sign-in, the master switch and the server; see
[ai-planning.md](ai-planning.md). Goal planning above does not.

## Tests

* Unit: `cd functions && npm test` (planner-logic, goal-planner-logic, energy-schedule-logic, habit-plan-logic, ai-apply-logic and more).
* Browser (headless Chromium, fixed clock, fake JARVIS server): `nv/n1` navigation and page structure; `nv/h1` habits; `nv/e1` energy scheduling; `nv/g1` the whole goal-planning workflow with the AI off, `nv/g2` the Goals levels and every tab at 320–1100 px, `nv/g3` Undo, planning twice, a plan that ran out of weeks and the AI on, `nv/g4` the review screen and the plan under a goal at 320–1100 px with axe.
* **Not tested:** a live Claude answer, the deployed function, a real iPhone, two real devices syncing.
