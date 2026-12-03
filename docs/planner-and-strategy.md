# Planner and Strategy

Planning now has one rule: **the Planner is where you build your days; the Calendar is where you look at them; Strategy is where the long view lives.**
Nothing new was stored for this. Every screen reads and writes the same records as before (tasks, habits, calendar events, goals, plan items, weekly
goals, day and week records), so what you ticked in one place is ticked everywhere.

```
Planning:   Planner   |   Calendar   |   Habits   |   Strategy
            (build)       (follow)      (the habits   (long view)
                                         themselves)
```

## Planner (Planning → Planner)

It replaced the Overview. Three tabs, each with the same bar: **‹ previous · what you are looking at · next ›**, a **Now** shortcut, **+ Add**, the
compact **JARVIS** button, and **⋯ More**. The tab you left on is remembered on this phone only (`jarvisPlannerUi`, not backed up).

### Daily Planner

| Card | What it shows |
|---|---|
| **Heads up** | Only when there is something: things that overlap, a day over your workload limit, a deadline today. A task with no time yet is not a warning here, it is in its own card. Overlaps offer **Review with the planning assistant** (opens in place; you stay in the Planner) |
| **Today's focus** | The day's **top three** (choose, suggest, tick, remove), **Goals this week** (the weekly goals, ticked here or in Strategy) and the month's goals in one line. If you used the focus timer that day: "Focused today: 35 min in 2 sessions" |
| **Schedule** | Everything with a time, in order: time blocks, calendar events, timed tasks and **scheduled habits** (each at its time), with overlaps flagged by name, free stretches that never start on top of a habit, and a **+ Plan** button on each free stretch. Tick a row; a habit with a daily count (3 glasses) shows **− 1/3 +** so each time counts. Each row has a menu: Start a focus session, Reschedule (later today, tomorrow, undo), Open it. Done things fold into **Show done** |
| **Waiting for a time** | Tasks for the day that have none yet, each with **Schedule**; the steps of goals that serve the day; **+ Task**, **+ Habit** |
| **Habits** | Habits with no set time, and "a few days a week" habits with their week so far; a link to **Open Habits** |
| **Daily review** | Notes for the day and the end-of-day reflection with quick prompts (Went well, Got in the way, One change for tomorrow). Saved as you type, in the day's own record |

### Weekly Planner

**Weekly goals** (both categories, with steps), the week's **top three** with the reasons each is suggested, **The week** (seven day buttons: what is scheduled, how
much is free, what still needs a time; tap a day to plan it), **Tasks to place** (this week's tasks with no time, by day, each with **Schedule**),
**Habits this week** (a grid, a habit by day, ticked in place), intentions (start doing / stop doing), and the **weekly review**: the week's numbers counted
from your records, what went well, what to change, the next focus, and the carry-forward of unfinished tasks. Its week is the same week Strategy's weekly
goals show, so moving one moves the other.

### Monthly Planner

**Monthly goals** (SMART-linked and independent), the quarterly goals above them, the month's **weeks** (tap one to plan it), a **month grid** (each day
with what is on it), the month's tasks and inbox, the overview and money figures, and the **monthly review**.

### What is not in the Planner

* **Overdue clutter.** Earlier open tasks are not listed in the main Planner and are never counted as overlaps or "waiting". They are in
  **⋯ More → Earlier tasks (N)**, where each one can be moved to today, marked done or put away. Nothing is deleted, and nothing is moved without you.
* **Goals editing, plan items, vision.** Those are Strategy.

## Calendar (Planning → Calendar)

It reflects the Planner automatically because it reads the same records through the same schedule layer. A task you give a time in the Planner, a habit
you put on the planner, a block, a moved habit (for one day), a ticked row: all appear in the Calendar as soon as they change, and ticking in the Calendar
shows in the Planner.

* **Day** and **Week** are the "follow" layout: the timeline, the free time in words ("3 h free"), the top three in a small line, and a **Plan this day** button that opens
  that day in the Daily Planner. The editing cards moved to the Planner.
* **Month**, the Hours grid, Agenda, event forms, repeats and Google Calendar sync are unchanged.
* **+ Add** on the Calendar offers **Event** and **Plan in the Planner** (tasks, habits and time blocks are built in the Planner).

## Habits (Planning → Habits)

Unchanged, and still the one place a habit is created and edited: several days a week, several times a day (a daily count with its own ticks), a usual time
and duration, a different time for one day, pauses and skips, and a link between a habit and a task that stands for it. Because the Planner and the Calendar read
the same schedule, a habit you plan for 7:00 on Mondays and Thursdays appears at 7:00 on those days in the Planner's Schedule and in the Calendar, and
ticking it in any of the three ticks it in all.

## Strategy (Planning → Strategy)

One page, in this order:

1. **Vision board** (pictures, your five-year vision, target date; see [vision-board.md](vision-board.md))
2. **1–5-year SMART goals**: each a card with progress, the SMART facts, its roadmap, what is linked to it (quarterly, monthly, weekly goals, tasks, habits),
   its yearly steps, and **Plan it with JARVIS** when AI is available. A "SMART goal" is a goal with the SMART fields or marked long-term.
3. **Quarterly goals**
4. **Monthly goals**
5. **Weekly goals**
6. **Daily and weekly reviews**: the recent ones, newest first, with **Write** for today or this week

Quarterly, monthly and weekly goals each have **two categories**:

| Category | What belongs in it |
|---|---|
| **SMART-linked** | A goal that serves one of your SMART goals: it names one directly, or sits under a quarterly or monthly goal that does |
| **Independent** | Everything else: a goal that stands on its own |

You choose when you add it (**SMART goal it serves**, or leave it empty), and you can change it later. The grouping is worked out from the links every time you
look, so a goal whose SMART goal was deleted simply becomes independent; nothing is rewritten. A quarter holds up to 3 SMART-linked and 3 independent
quarterly goals.

Insights (the numbers, risks and recommendations that used to be Strategy's Overview) is one tap away from the header and has a Back to Strategy button.

## JARVIS (optional)

JARVIS is one small button (✦ JARVIS) in the Planner's toolbar, and a line on Home. It opens a short menu, and everything it proposes goes through the review
screen: you can edit each item, switch it off, and only then apply it; every plan can be undone. Details, costs and setup: [ai-planning.md](ai-planning.md).

**Breaking a SMART goal down.** *Plan it with JARVIS* on a SMART goal proposes, top down and each piece linked to its parent: quarterly goals → monthly goals
→ weekly objectives (with steps) → daily tasks → the habits that serve it. Pieces that are already there are switched off as duplicates.

**Without AI.** When you are signed out, the master switch is off, or the server isn't set up, the button says "JARVIS isn't ready" and the JARVIS rows in Strategy are
hidden. Everything above works without it: you add goals, tasks, habits and blocks yourself, schedule them from **Waiting for a time**, and review the day and week.

## Your data

* **Nothing was moved, rewritten or deleted** by this change. Goals, habits, tasks, calendar events, plan items, weekly goals, day and week records are in the
  same keys as before. The only new field is `smartGoalId` on a plan item (optional, ignored by older code).
* `jarvisPlannerUi` (the remembered Planner tab) is device-only. `jarvisPlanOverview` (the old Overview's layout choice) stays in your data, unused.
* A vision you wrote in the older plan settings is offered by the Vision board (**Use it as my vision**) instead of being dropped.

## What changed from the old screens

| Before | Now |
|---|---|
| Planning → Overview (layouts Simple / Balanced / Advanced / My own) | Planning → Planner (Daily, Weekly, Monthly); no layouts |
| Strategy tabs: Overview, Goals, Yearly, Quarterly, Monthly, Weekly | One Strategy page in the order above; Insights behind a button |
| Vision board at the top of Habits → Progress → Goals | Top of Strategy |
| Calendar Day: Daily plan card, Still to schedule, Reflection | Planner → Daily; the Calendar has **Plan this day** |
| Large JARVIS cards on Home, Planning and Goals; day buttons on the Calendar | One compact JARVIS button |
| Overdue tasks on Planning's main screen | ⋯ More → Earlier tasks |

## Tests

* Unit: `cd functions && npm test` (`planner-logic.test.js` covers the grouping, week and month maths; `ai-apply-logic.test.js` the linked, editable weekly goals).
* Browser (headless Chromium, fake JARVIS server, fixed clock): Strategy order and categories; Planner Daily, Weekly and Monthly; Calendar follows the Planner
  both ways; habits with several times a day; earlier tasks; AI on and off; mobile at 320, 360, 390, 768 and 1100 px with axe (WCAG 2.0/2.1 A and AA plus best practice).
* **Not tested:** a live Claude answer, the deployed function, a real iPhone, two real devices syncing.
* **Known limit:** at 320 px the two seven-column rows (the month grid and the week's intention day buttons) are about 37–39 px wide and 44–48 px tall.
