# JARVIS AI planning

JARVIS can now turn a goal you describe into a plan, prepare your month, week and day, move missed work, read your reviews, and answer questions from
your own saved data. It does this with a real AI model (Claude), reached through your own JARVIS server so the key never touches the app.

> **Goal planning no longer needs the AI.** Entering a goal with a date now makes the quarterly, monthly and weekly goals, daily tasks, habit and deadlines with built-in rules, free and offline, on the same review screen (edit, lock, remove, regenerate, approve). *Plan with AI* is still there when the AI is on. See [planner-and-strategy.md](planner-and-strategy.md#plan-a-goal-for-me).

Three rules hold everywhere:

1. **It only proposes.** Every change is shown on a review screen first. You tick what you want, edit it, regenerate it, or say "Not now". Nothing is
   applied by itself, not even by the automatic features.
2. **It only uses what is saved.** The AI is told your real goals, plan, tasks, habits, calendar, reviews and protected times. Where a fact is missing
   (a starting number, how long a task takes) it is left out and the AI is told to say "not enough data". It is told never to invent your circumstances.
3. **Nothing is hidden or fake.** What it made is marked AI in your data, every plan can be undone, and when the AI isn't set up the app says so instead
   of showing buttons that do nothing.

## What you need to switch it on

The AI runs on your JARVIS server (Firebase Cloud Functions). Without that it does not work, and the screens say so. Setup is **functions/README.md,
step B3**: create an Anthropic API key, store it as the `ANTHROPIC_API_KEY` secret, deploy. Then open **Planning → Planner → JARVIS → Automation Settings → Test the
connection**.

* **It costs money**: Anthropic charges per request (input and output tokens) for the model you choose. The default is `claude-opus-5-5`; a cheaper
  model such as `claude-sonnet-5-5` can be set with `AI_MODEL`. The server counts requests per day and stops at `AI_DAILY_LIMIT` (default 60). Set a
  spend limit in the Anthropic Console too.
* A request can take up to about a minute for a long plan.
* **Prepared when you open the app, not on a timer.** The monthly plan is prepared the first time you open JARVIS in a month, the weekly plan the first
  time in a week, the daily plan when the Daily Planner is on screen (today only). A server timer would have to read your backup and spend money while you
  sleep; that is not built. You can ask for any plan yourself.

## Where things are

| Where | What |
|---|---|
| **Planning → Planner** (every tab), toolbar | One compact **JARVIS** button (a ✦ and the word). It opens a short menu: **Ask JARVIS**, **New SMART goal**, plans waiting for review, **Analyze this week**, **How am I doing?**, **Automation Settings**. On the Daily tab it also offers the day's plan: **Plan this day with JARVIS** / **Review the plan for this day** / **Make a new plan for this day**, **Adjust the workload**, **Lock tasks**. A badge on the button counts plans waiting for you |
| **Planning → Strategy**, on a SMART goal | **Plan it with JARVIS** (the breakdown below) and **Recommended next steps** inside the goal's details |
| **Home** | A one-line JARVIS slot (the same button) instead of the large card |
| **Calendar** | Nothing. The Calendar only shows what the Planner holds |
| **Ask JARVIS** | The assistant: ten example questions, your own questions, and suggested changes you can apply |
| **⚙ Automation Settings** | Nine switches, protected times, what JARVIS has learned, plans you can still undo, connection test |

When you are not signed in, the master switch is off, or the server isn't set up, the button still opens, but says **JARVIS isn't ready** and offers
Automation Settings; the JARVIS rows in Strategy are hidden. Nothing else in Planning depends on it (see [planner-and-strategy.md](planner-and-strategy.md)).

The Calendar's older **Assistant** button is a separate set of fixed rules (no AI model, nothing leaves your phone). It is unchanged.

## How a request becomes changes

```
your tap  →  app builds a compact context from saved data  →  your server (checks owner, daily limit, size)  →  Claude (structured JSON)
          →  server checks the answer  →  app checks it again  →  PROPOSAL (nothing changed)  →  you review  →  Apply  →  Undo (any time)
```

* **One plan per period.** A month, a week, a day or a goal has one plan. Asking again gives you that plan back (no request) unless you press
  **Regenerate**, which sets the old proposal aside. "Not now" counts as an answer: it isn't regenerated automatically.
* **Refresh-safe.** A request in flight when the page reloads is asked for again with the same request id; the server returns the same answer instead
  of generating (and charging) twice. Server answers are kept 7 days (`aiResults`, with `expiresAt`).
* **Two checks.** The server validates Claude's JSON against one shared schema (`js/ai-schemas.js`, copied byte-for-byte to `functions/lib/` and kept
  equal by a test); the app validates it again before showing it. Anything that points at an id that doesn't exist is dropped, never guessed.
* **What is sent.** Goals with their real progress, plan items, open tasks (up to 70) and recently finished ones, habits and 14-day consistency, calendar
  items in the window, protected times, your reviews and reflections (shortened), what you told it to remember, the planner hours. Never: nutrition,
  workouts, Business data, your account details. The server logs counts and codes, never your text.

## The review screen

One plain row per change: what it is (Goal, Yearly objective, Quarterly priority, Monthly milestone, Weekly goal, Task, Habit, Move task, Put away, Top
three…), what it belongs to ("Part of: …"), and the one-sentence reason. You can **Edit** a title, date, time or length, **Select all/none**, and apply.

* **Already have it** rows (a duplicate of a goal, plan item, weekly goal or task you have) are switched off. If a new item is proposed under something
  you already have, it attaches to yours.
* **Locked** tasks can't be moved, re-timed or put away; their rows are disabled.
* **Clashes** are flagged and switched off: a time that overlaps a calendar event, a time block, another timed task, a protected time (sleep that runs
  past midnight is handled), or that takes the day past your daily limit. You can still switch it on.
* **Sensitive** changes (a goal's target date, a plan item's deadline or status) are switched off with a warning, and are applied only if you switch them on.
* **Apply** is all-or-nothing: if the browser refuses to save one list, the others are put back.

## What was built, against your list

| You asked for | What it does |
|---|---|
| Vision Board at the top of Strategy | [vision-board.md](vision-board.md) |
| SMART goal from text or voice | **New goal with JARVIS**: type (or speak where the browser supports it); the AI fills specific, measurable, achievable (milestones), relevant (to your vision), time-bound, starting point, obstacles and resources. It asks a short follow-up **only** if something essential is missing (no timeframe, no way to measure, no starting point for a number goal) and never guesses where you are starting from: that field stays empty and the goal says it needs your starting number |
| Automatic goal breakdown | After you approve a goal, **Plan it with JARVIS** (on the SMART goal in Strategy) prepares the whole chain, top down: a high-level **roadmap** for the whole duration (kept on the goal), **quarterly goals** (next four quarters, each linked to the SMART goal), **monthly goals** under them (next three months), **weekly objectives** under those with steps, **daily tasks** for the next two weeks, and the **habits** that serve it. Each item names its parent. Everything is on the review screen: edit it, switch it off, then approve. Later periods are created when they come near. Plan items use Strategy's own records (three SMART-linked and three independent quarterly goals per quarter are enforced) |
| SMART goals made in the guided steps | The breakdown works from what you wrote (your answers, numbers and **checkpoints**) and is described in [smart-goals.md](smart-goals.md): it may propose missing checkpoints (dates, how you will know each is done, what comes after what) and yearly objectives down to this week's tasks, never invents a number, flags what it assumed (unchecked) and lists its questions on the review screen. The rule-based planner does the same arranging without the AI, from checkpoints you wrote |
| Monthly planning | Prepared on the first open of a month from your quarterly goals, last month's progress and deadlines; monthly goals and weekly steps. You can add your own in Strategy as before |
| Weekly planning | Prepared on the first open of a week: weekly objectives with steps, tasks, a suggested schedule, the week's top three. They appear in **Strategy → Weekly goals** (SMART-linked when they belong to a SMART goal, independent otherwise) and in the **Weekly Planner**, next to goals you add yourself, which need no parent |
| Daily planning | The day rows in the JARVIS menu on the Daily Planner; top three, time blocks (as timed tasks with a length), breaks left free, protected times respected |
| Intelligent rescheduling | **Suggest what to do** for overdue tasks: move, split, re-rank, or put away (archived, never deleted). A missed recurring habit is history and is never offered as an overdue task. Deadline changes need your switch-on |
| Review intelligence | After you finish a weekly review (or write a day's reflection) JARVIS prepares what went well, what was hard, patterns and practical suggestions. **Remember this** keeps a pattern for later plans. Or press **Analyze this week** |
| Goal progress | Each goal shows progress, the share of time used, time remaining, completed and remaining milestones, upcoming actions and a status. Progress comes from the goal's own measure (milestones, a number, or your percentage); finished tasks don't count as reaching a goal. **How am I doing?** asks the AI for next steps |
| An assistant | **Ask JARVIS**, answering from your saved data, able to propose changes |
| Automation Settings | Nine switches (SMART breakdown, monthly, weekly, daily, task prioritisation, rescheduling, habit suggestions, review analysis, goal progress recommendations) and a master switch |
| Technical | Real AI through a server function; key is a Firebase secret; structured and validated output; AI vs manual tracked; editable; Undo; few requests; clear errors; no placeholder buttons |

## Data

Nothing existing was moved or rewritten. New optional fields, all absent unless used:

* **Goals** (`jarvisGoals`): `smart { specific, measurable, achievable, relevant, timeBound, startingPoint, obstacles, resources, needsStart }`,
  `longTerm`, `horizon`, `roadmap [{label, period, outcome}]`, `ai { run, op, at }`.
* **Plan items** (`jarvisPlanNodes`): `smartGoalId`, `ai`. **Tasks** (`jarvisTasks`): `ai`, `locked`, `weekGoalId`, `aiTouched`. **Habits**: `ai`, `goalId`.
  Task lengths are stored as the plan's own estimate (`jarvisPlanLinks.estMin`); putting a task away is the plan's own "archived" flag.
* **Weeks** (`jarvisPlanWeeks`): `goals [{id, title, steps, done, parentId, goalId, ai}]`; the top three uses the field that was already there. **Days**
  (`jarvisPlanDays`): the top three that was already there.
* **New keys**, all in the cloud backup except where noted: `jarvisAiSettings` (switches, protected times, what it learned), `jarvisAiRuns` (every
  request and what became of it: the one-plan-per-period record and what Undo needs; pruned to 80 runs and 90 days), `jarvisVisionBoard`,
  `jarvisVisionImages`, `jarvisVisionImageData`. **This phone only**: `jarvisAiState` (is the server set up), `jarvisAiChat` (the conversation),
  `jarvisVisionUi` (is the board folded).
* **Undo** takes back what a plan added and restores what it changed. A task you have finished since is kept. In a day or week record only the top three and
  the weekly goals the plan made are removed; your notes, reflection and review stay.

## Safety rules, in one place

Only picked changes apply · locked tasks never move · calendar events and time blocks are never changed by the AI · long-term dates and plan statuses change
only when you switch them on · duplicates are skipped · every created item names a parent · a missed habit is never a task · the key is never in the page,
a request or a log · an unknown id is dropped · a failed save changes nothing.

## Limits, said plainly

* **Not tested against live Claude.** The server code was tested with a stand-in for the Anthropic client, which checks the exact request sent (model,
  structured-output schema, fallback setting, no sampling parameters), and the real SDK's HTTP call was checked with a fake network. The app was tested
  end to end in a browser against the real server code with that stand-in. How the real model plans, how good its schedules are, and whether the live API
  accepts every field of the request have **not** been verified from here.
* **Not deployed or tested on your account**: the function, the secret, Firestore access for `aiUsage`/`aiResults`, and cross-device sync of the new keys
  were not exercised against your Firebase project.
* **Not tested on a real iPhone.** Voice input uses the browser's speech recognition where it exists; iPhone home-screen apps may not offer it, and your
  keyboard's microphone always works. It was not tested here.
* **Protected times start empty.** JARVIS doesn't know your sleep, meals or family time unless you add them (Automation Settings) or they are on your
  calendar. It will not guess them.
* "Do not fill every minute" and "realistic schedule" are asked of the model and the clash/limit check catches the obvious cases; the model's judgement of
  what is realistic is only as good as what it was given.
* A daily plan creates **timed tasks with a length**, not new time blocks. Weekly goals show on Home and Planning, not yet inside Strategy › Weekly.
* The AI mark is visible on goals and weekly goals; tasks and plan items carry it in your data but show no badge.
* Finishing a goal early doesn't trigger a suggestion by itself; ask "What should I work on next?" or use **How am I doing?**.
* Habit suggestions create ordinary habits (with a time if given). Undo removes a habit made by the plan unless you have used it since, in which case it
  is archived instead.
* The monthly and weekly plans are prepared when you open the app; there is no scheduled server run (see above).

## Files

`functions/lib/ai.js` (server), `ai-prompts.js` (instructions to the model), `ai-schemas.js` (copy) · `js/ai-schemas.js` (shapes and checks) ·
`js/ai-context-logic.js` (what it is told) · `js/ai-apply-logic.js` (review rows, apply, undo, weekly goals) · `js/ai-run-logic.js` (settings, history,
errors) · `js/ai-core.js` (engine) · `js/ai-review-ui.js` · `js/ai-ui.js`. Tests: `functions/test/ai*.test.js`, `vision-logic.test.js`.
