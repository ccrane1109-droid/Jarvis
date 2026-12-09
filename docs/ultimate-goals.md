# Ultimate goals

**Planning › Goals.** You decide what you want to achieve; JARVIS works out the steps, keeps the numbers up to date from what you already record, and
suggests a realistic adjustment when you fall behind. Nothing is created or changed until you approve it, and everything it makes can be edited,
regenerated or removed.

This builds on [smart-goals.md](smart-goals.md) (how a goal is made, tracked and adjusted) and [ai-planning.md](ai-planning.md) (the optional AI). Existing goals,
tasks, habits, workouts and books are read as before; none is rewritten.

## The page, top to bottom

| Section | What it is |
|---|---|
| **Vision Board** | The pictures for your long-term vision (see [vision-board.md](vision-board.md)). |
| **Goal Dashboard** | One look at everything (below). |
| **Ultimate Goals (1–5 Years)** | The goal cards. |
| **Annual Milestones** | What each year has to hold. |
| **Quarterly Goals**, **Monthly Goals**, **Weekly Goals** | Each has two groups: **SMART-linked** (they serve an ultimate goal) and **Individual** (they stand on their own). |
| Daily tasks | On their days in Planning, Calendar and Home, once each. |

## Making an ultimate goal

**+ New Goal** opens the same guided steps as before. The fields you asked for map onto it like this:

| You asked for | Where it is |
|---|---|
| Goal name, target date | The basics |
| Description | Specific: *What exactly do I want to accomplish?* |
| Reason | Relevant: *Why is this goal important to me?* |
| Starting point | The basics (*current situation*) and Measurable (*starting point*), and each number's own starting value |
| Target outcome | Specific: *What does success look like?* |
| Measurable success criteria | The numbers (Measurable) and the checkpoints with their *done when* (Time-bound) |
| Current progress | A number's **Where I am now** (optional; blank means it starts where it starts) |
| Vision board images | The basics: tick up to four pictures from the Vision Board. Change them later with **Choose pictures** on the goal's dashboard |

With the AI on, **Describe it in a sentence: JARVIS AI drafts the steps** fills the steps in from one sentence for you to read and change; nothing is saved until you approve the last step.

## Numbers that come from the rest of JARVIS

Each number (metric) in a goal says where it comes from. Pick one in *Measurable*:

| Source | What is read | Notes |
|---|---|---|
| **I enter it myself** | Your own updates (*Update a number* on the goal's dashboard) | As before |
| **Tasks I assign** | Points earned by finished tasks | See *Task points* below |
| **My workout records** | One exercise: your **heaviest working set**, or the **estimated one-rep max** (Epley) | Warm-up sets are not counted. Nothing logged yet leaves the number alone. The first number read becomes where you started |
| **A book I am reading** | That book's current page | Its total pages is the target unless you gave one. Nothing is typed twice |
| **A habit** (repeated action) | The days that habit was done | Unchanged |

A sourced number updates by itself when the data changes (a workout saved, a page moved, a task ticked) and on opening the app. Moves caused by workouts or reading say so
once in a message; the goal's history records every change. A source with no data yet is shown as waiting, never filled in with a guess.

**Task points.** A task counts for the points you gave it in the To-Do form (1, 2, 3, 5 or 8); with none set, by how important it is (high 3, normal 2, low 1). The target is the points you set, or, when you set none, **all the points assigned so far**, so it follows the tasks you add.
Counted toward a goal: tasks assigned to it, tasks linked to a quarterly, monthly or weekly goal that serves it, tasks under such a weekly goal, and a weekly goal that
serves it and has no tasks of its own (it counts as one piece). **Not** counted: a checkpoint's own task (checkpoints count by themselves) and the task standing for one
day of a habit (the habit counts by itself).

### How linked goals update their parents

* A weekly goal's progress comes from its tasks; a monthly goal's from its weekly goals; a quarterly goal's from its monthly goals (the plan's existing roll-up).
* A goal with a **Tasks I assign** number also moves when you finish work under its quarterly, monthly or weekly goals (above).
* A goal whose progress is checkpoints moves when a checkpoint's task, or the checkpoint itself, is done.
* **Individual** goals roll up into nothing; they only show in their own section.

## Automatic breakdown on creation

After you approve a new goal, JARVIS proposes its breakdown for review. Which one depends on what is available, and the review screen says which it was:

1. **AI on** (signed in, master switch on, function deployed): the AI proposes checkpoints, quarterly, monthly, weekly goals, daily tasks and a supporting habit. Rows are marked **AI**; a guessed
   date or figure is flagged **Assumption** and arrives unchecked.
2. **AI off, and the goal has checkpoints**: the rule-based planner arranges **your** checkpoints (marked **planner**).
3. **AI off, no checkpoints, but a number with a start and a target**: a **pacing plan**: the rules divide the distance over the time left. It says *“pacing plan made by rules, not an AI”*.
   It does not know what the goal needs; it only spreads the number.
4. Otherwise it asks for a checkpoint or a number.

A repeated-action number (e.g. 3 sessions a week) also proposes the supporting habit. Everything arrives on the same review screen: edit, lock, remove, regenerate, approve; each approval has Undo.

## Adaptive planning

The goal's dashboard lists **Suggested adjustments** (never silent; see [smart-goals.md](smart-goals.md)). New with this version:

* **Re-pace.** When a number is behind where its time says it should be, JARVIS shows the pace so far, the pace needed, and where the pace so far would arrive, and offers a **new target date** at that estimate,
  flagged as a guess. Approve it or choose **Not now**; nothing changes until you do, and approving has Undo.
* Overdue tasks are not allowed to pile up: *Open tasks are past their day* offers the next days with room (two a day at most; existing commitments, school, work and rest respected), and a missed checkpoint offers a new date
  and moves what follows only as far as it must.
* A priority change, a missed target date, or an obstacle is handled by the other suggestions in [smart-goals.md](smart-goals.md).

Available time comes from the calendar and Planning (blocks, planner hours, protected time); the AI is not needed.

## Goal Dashboard

At the top of **Goals**, beside the vision picture (your first picture):

* **Overall progress**: the average of your open goals, and how many are ahead, on track, behind, or need a review.
* **Falling behind**, **On track**, **Not started yet**: each goal with its progress, why, and time left; tap one to open its dashboard.
* **Upcoming milestones** across all goals (overdue first).
* **Quarterly goals** for this quarter, **This month's priorities**, **This week's priorities**: each says which ultimate goal it serves, or that it is an individual goal.
* **Recommended next actions** (up to five, each with why).

It is worked out from the same records as the cards, so nothing is stored twice. It redraws shortly after a goal, task, habit or workout changes.

## Where it shows up

| Place | What |
|---|---|
| **Planning › Daily review** | *Toward your goals*: the tasks you finished that belong to a goal and the numbers that moved that day |
| **Planning › Weekly review** | The SMART review questions (unchanged) |
| **Calendar, Planning, Home** | Tasks and habits made from a goal, on their days, once (no second entry) |
| **Habits** | The supporting habits |
| **Workouts / Reading** | The numbers that read them; the goal's card shows *Updates from your workouts / reading* |
| **Business** tab X |

Monthly, quarterly and yearly reviews of a goal stay on that goal's dashboard.

## Renamed

*1–5 Year SMART Goals* → **Ultimate Goals (1–5 Years)**; *Yearly Goals* → **Annual Milestones**; *Independent* → **Individual**. Stored data is unchanged.

## Data

All in the keys that were already there. New optional fields: on a goal, `imageIds` (up to four vision picture ids); on a metric, `source` (`{type:"tasks", auto}`, `{type:"workout", exerciseId, measure}`, `{type:"reading", bookId}`);
on a task, `points` (1–20). Older goals and tasks are read as before.

## Not verified

A live Claude answer for the new drafting and breakdown, the deployed Cloud Function (its prompt did not change in this version, but the AI route has not been exercised against it), a real iPhone, two real devices
syncing, and the deployed site (the sandbox cannot reach it). There is no Shopify (or other store) source: a business number is entered by you, counted from tasks, or moved by milestones.
