# SMART goals

> **Update:** the section is now **Ultimate Goals (1–5 Years)**, with a **Goal Dashboard** above it, numbers that can be read from your workouts, your reading and your
> weighted tasks, and an automatic breakdown on creation. That is described in [ultimate-goals.md](ultimate-goals.md); this page still describes how a goal is made, tracked and adjusted.

**Planning › Goals › Ultimate Goals (1–5 Years).** A goal is made in three guided steps, planned a period at a time from checkpoints you wrote, tracked by
numbers and checkpoints (never by how many tasks are ticked), and adjusted only with your approval.

## Rule-based or AI?

Two things can plan a goal, and they are labelled everywhere they show up:

| | What it is | What it can do | What it never does |
|---|---|---|---|
| **The planner** (default, no sign-in, no AI) | Rules applied to your own checkpoints, dates, numbers and calendar. The review screen says *“Rule-based plan … not an AI”* and rows made by it are marked **planner** | Arrange the checkpoints you wrote into yearly objectives, the next quarter, the next month and the next week, with tasks on days that have room | Invent a date, a number, a requirement, a step or a phase. It does not know what a clothing brand or a thesis needs. With no checkpoints it asks you for them |
| **JARVIS AI** (optional: sign-in, master switch, deployed function) | Claude behind the Cloud Function `ai` | Propose the checkpoints themselves (what has to happen first, with dates, how you will know each is done, what comes after what), then the same hierarchy. Rows are marked **AI** | Change anything before you approve it. A figure or date it had to guess is flagged **Assumption** and arrives **unchecked**. A missing number becomes a question, not a guess |

Everything either one makes arrives on the same review screen: edit, lock, remove, regenerate, then approve. Nothing exists until you do.

## 1. Making a goal (New Goal)

A sheet with three steps. Nothing is saved until you approve the last one, and *Back* never loses what you typed.

1. **Basics**: name, category (Business, Finances, Education, Faith, Health, Skills, Personal Development, Lifestyle, or your own), start date, target date or
   duration (the two stay in step), priority, current situation.
2. **SMART**: one page each for Specific, Measurable, Achievable, Relevant and Time-bound. Every page shows its guiding questions and an example.
   *Measurable* takes several metrics (a number, money, a percentage, or an action repeated N times, with a starting number and a target each).
   *Time-bound* takes checkpoints: what has to happen, by when, how you will know it is done, the steps, and which checkpoints it comes after.
3. **Your SMART goal**: the answers are combined into one statement you can edit. It is built from your words by a template, not an AI, and says so. Open
   follow-up questions are listed (a metric with no starting number, a checkpoint with no date). **Approve** saves the goal; its roadmap review opens next.

Existing goals keep working as before. **Edit SMART goal** (or **Describe it as a SMART goal** on an older goal) opens the same steps on top of what is
saved; ticks, tasks, history and numbers are kept.

## 2. Progress

Progress is counted from what matters:

* **Metrics**: each is a share of the way from its starting number to its target, weighted. A metric with no starting number is left out of the
  percentage and you are asked for it. A metric can count a habit's check-ins.
* **Checkpoints**: done when you tick them or when their linked task is done (finishing the task anywhere reaches the checkpoint). They count three times a metric.
* **Finished tasks are never counted by themselves.** Fifty finished tasks that are not a checkpoint add nothing.

How it is going is worked out in the open: **Done**, **Needs review** (target date passed, a starting number missing, or nothing recorded for 30 days),
**Behind** (a checkpoint overdue, or 10+ points below where its time and checkpoints say it should be), **Ahead**, **On track**. The reasons are printed with the answer.

## 3. The dashboard (Dashboard on a goal's card)

Folding cards, each remembered while you are on the page: **How it is going** (state, reasons, percentage, countdown, bar), **Numbers and progress** (current
and target for every metric, update a number or set a missing start), **Next recommended actions**, **Suggested adjustments**, **Roadmap: checkpoints in
order** (timeline, grouped by year, with *done when*, dependencies and priority), **The plan, level by level** (year › quarter › month › week › tasks, each
folding, each with progress, due date, priority, *what it comes after*, *Locked*, Edit / Lock / Remove), **SMART statement and answers**, **Progress history**,
**Notes and obstacles**, **Reviews**.

## 4. A roadmap that is built as it gets close

Not thousands of rigid tasks. When a goal is approved, the whole span gets **yearly objectives** (one for each year that holds a checkpoint). A **quarterly**
goal is offered for the current quarter and, once the next is 21 days away, that one; a **monthly** goal for the current month, then the next one from 10
days before it; a **weekly** goal and its tasks for this week, then the next from 2 days before. Offers show on the goal's card and its dashboard
(*Ready to be planned*). **Plan what is coming** opens the review screen; nothing is created automatically.

Every item carries an objective, a measurable completion requirement (your checkpoints' own *done when*), a deadline, a priority, its parent, and what it
comes after. Logical order comes from your checkpoints' dependencies, not from dividing the time equally. Yearly and quarterly numbers are **not**
split evenly or guessed: write them into a checkpoint, or let the AI propose them as flagged assumptions.

Tasks: your own steps for the checkpoint, “Work session” time on the days that have room around your calendar, planner hours, protected time and
breaks, a task on the day each checkpoint is due (it is what ticks the checkpoint), and a weekly “record where you are” task when you track numbers.

## 5. Suggested adjustments (never silent)

Nothing approved is changed by itself. The dashboard lists suggestions, each with why it is suggested and what approving it does. Dates the rules cannot
know are empty, or filled in and marked **Assumption** for you to change. Approve it, or choose **Not now**; every approval has **Undo** and is written in the
goal's history. A locked task or plan item is never touched.

| Noticed | Suggested |
|---|---|
| Everything reached | Mark the goal complete |
| A checkpoint finished 7+ days early | Bring what comes after it forward by the days saved (not before today, not before something it waits for) |
| A checkpoint is overdue | A new date (a week from today, flagged); what follows moves only as far as it must, keeping the gap you set; its own task moves too |
| Target date passed, or checkpoints run past it | A new target date (your last checkpoint's date when there is one) |
| An obstacle is open | A “Clear: …” checkpoint with a date and the checkpoint that waits for it |
| The goal's priority changed | The same priority on its open plan items that still have the old one |
| Open tasks are past their day | The next days with room (existing commitments, school, work, rest), two a day at most; they keep their links |
| A task no longer matches its checkpoint's date | Move the task |
| A review said something needs adjusting | You pick the checkpoint and the date |
| Well behind with nothing overdue | No automatic change: it opens the steps so you can review dates and targets |

## 6. Reviews

* **Weekly** (Planning › Weekly › Weekly review): four more questions when you have SMART goals: *What progress did I make toward my SMART goals? What
  prevented me from progressing? What should I prioritize next week? Do any goals or deadlines need adjusting?* (and which). The answers are kept with the week
  and with each SMART goal that had started, with where it stood. Only a goal you tick gets an adjustment suggested.
* **Monthly, quarterly, yearly** (on the goal's dashboard, when due): the numbers now and the change since the last review of that kind, the same four questions
  worded for the period. These live on the dashboard, not in Planning: Planning keeps only daily and weekly reviews.

## 7. Where it shows

* **Goals page**: the **Goal Dashboard**, then *Ultimate Goals (1–5 Years)*, *Annual Milestones*, *Quarterly Goals*, *Monthly Goals* and *Weekly Goals* (the last four each have **SMART-linked** and **Individual**).
* **Calendar, Planning (Daily), Home**: tasks on their dates, once. A checkpoint with a task shows as that task, not twice. Finishing the task reaches the checkpoint and
  moves the goal; moving a task keeps its goal, weekly goal and checkpoint.
* **Deleting a SMART goal** removes its checkpoints, numbers, notes and reviews. Plan items under it become individual goals and its tasks stay; the confirmation
  says how many. Undo restores everything.

## Data

All in the keys that were already there: `jarvisGoals` (new optional fields: `startDate`, `framework`, `metrics`, `history`, `notes`, `obstacles`, `reviews`,
`dismissed`, `priorityShift`; checkpoints gained `requirement`, `steps`, `dependsOn`, `priority`, `basis`), `jarvisPlanNodes` (`priority`, `dependsOn`,
`assumed`, `checkpointIds`, measure `checkpoint`), `jarvisPlanWeeks` (weekly goals gained `criteria`, `due`, `priority`; a week may hold `smartReview`).
Older goals are read as before; none is rewritten.

## Not verified

A live Claude answer, the deployed Cloud Function (the planning prompt and schema changed, so **the `ai` function must be redeployed** before the AI route
behaves as described), a real iPhone, two real devices syncing, the deployed site.
