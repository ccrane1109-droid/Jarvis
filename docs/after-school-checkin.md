# After-school check-in

A five-minute check-in, one question at a time, that ends in a simple plan for the rest of the day: rest, responsibilities and self-control in balance.
It keeps you accountable without shaming you: nothing is scored, and a priority you did not get to is information, not a failure.

**Where it starts**

* **Home**: an *After-school check-in* card (how yesterday went, or "Checked in at 3:42 PM · stress 6/10 · 2 of 3 priorities done").
* **Planning › Daily**: a slim strip at the top, for today only. It is not a new section: the Daily sections are unchanged.
* **Planning › ⋯ More › After-school check-in.**

## The seven questions

Each is one screen with large tap targets. Only the one thing each question needs is required, and an empty answer is asked for kindly.

| # | Question | How you answer |
|---|---|---|
| 1 | How was school today? | Great · Good · Okay · Rough · Awful, and an optional note |
| 2 | How are you feeling mentally and physically? | Mind: Calm · Good · Okay · Low · Overwhelmed. Body: Energized · Fine · Tired · Sore or achy · Unwell |
| 3 | How stressed are you, from 1 to 10? | A number from 1 to 10 |
| 4 | Any unwanted urges, or looking for temporary relief from stress or boredom? | No · A little · Yes, and what it is mostly for (stress relief, boredom, something else) |
| 5 | What potential triggers do you need to avoid this afternoon? | Up to five, in your words (optional). Triggers you have named before come back as one-tap choices |
| 6 | What can you do to mentally reset before starting your work? | Walk or get outside · Water and a snack · Wash up or change clothes · Music · Stretch or move · Slow breathing · Lie down and rest (with a timer) · Tidy my space · Talk to someone · Something else |
| 7 | What are your three most important priorities for the rest of today? | One to three, typed or picked from today's open tasks. One clear priority is a fine plan |

After questions 1 to 4 JARVIS says one short, kind line back (for example, to a very high stress: *"Be gentle with yourself: one clear priority, a longer reset, and someone you trust if it stays this heavy."*).
*Back* never loses what you chose. If you close the sheet by accident, an unfinished check-in is picked up again (kept for this browser session only).

### If there is an urge: the pause

When question 4 is *A little* or *Yes*, a **pause** comes before question 5. It says that an urge is a signal, not a failure, and that you get to choose what happens next. It shows **your own 10-10-10**:

* JARVIS does not know what your 10-10-10 is and never fills it in. The first time, the pause asks you to write it, in your own words, once. After that it is shown to you every time an urge comes up.
  You can change it from the pause or from *History*.
* Then you **decide on purpose**: wait until after the reset and decide again · do something else on purpose instead · tell someone or ask for help · or *"I have paused and thought it through. I am choosing…"* (and you write what).
  Deciding is the point; the choice you make is kept with the check-in and shown on the plan.

## The afternoon plan

Made by rules from your answers, and labelled that way on the screen: *"Made by rules from your answers. It is not an AI."* The times start from now (rounded up to 5 minutes).

| What | Rule |
|---|---|
| **Reset** (always first) | Your chosen reset. 5 minutes at stress 1–4, 10 at 5–7, 20 at 8–10; never less than that reset needs (a walk 10, a rest 15) and never more than 20 |
| **Rest** | Added when your body is tired, sore or unwell, unless the day is heavy (then the reset is simply longer) or your reset already is a rest |
| **Priorities** | Each one a focus block: 25 minutes (20 on a heavy day) |
| **Meaningful breaks** | Between priorities: 5 minutes (10 on a heavy day) with a note to pick something that restores you and to set an end time |
| **Wrap-up** | 5 minutes: tick off what you finished and pick tomorrow's first step |
| **A heavy day** | Stress 8+, *Overwhelmed*, *Unwell*, or school *Awful*. The plan is lighter on purpose: only priority 1 is the plan, the others are *if I have energy* |
| **Your calendar** | The free minutes left today (from your calendar and the planner's hours). If the plan needs more, priorities 2 and 3 are marked *if time allows*. Priority 1 never is |
| **Self-control** | One line per trigger in your own words (*"Trigger: … If it shows up, I do my reset first (…)"*), a line about running your 10-10-10 before deciding if there was an urge, and a reminder that a meaningful break restores you and has an end time, while wasting time drifts with no end |
| **Someone to tell** | At stress 9–10 or *Overwhelmed*: *"If this feels too heavy to carry alone, tell someone you trust today."* |

Tick each item as you go. A priority linked to a task is ticked through the task, so finishing the task anywhere counts.

**The numbers (5/10/15 minutes, 25-minute focus, 5-minute breaks, the stress cut-offs) are my design choices, not taken from research.** The plan is a starting point you can ignore or change.

### Nothing reaches your tasks unless you say so

*Make these today's top three* is the only thing that changes anything outside the check-in. It puts the priorities on today's top three in Planning (replacing the first slots, and it tells you which ones). An open task for today with the same words is reused, never copied;
a priority with no task becomes a new task for today, marked as a scheduled activity so it is never counted as overdue. It has **Undo**, which removes only the tasks it made and puts the top three and the check-in back as they were.

## Accountability, without shaming

* **Yesterday's recap** on the intro screen and on Home: *"You finished 2 of 3. That is real progress."* or, when nothing got done, *"None of them got finished, and that is information, not a failure. What got in the way?"*
* **History**: the last 14 check-ins, with school, stress, urge and priorities done. It counts days you checked in (*"5 of the last 7 days"*): no streaks, no scores. Any check-in can be viewed (read-only for past days) or deleted, with Undo.

## Where it is kept

* `jarvisPlanCheckins`, in the plan's own storage: one record per day (`ci_<date>`: the answers, the plan as it was made, the items you ticked), and one record for your 10-10-10 (`ci_settings`). It is backed up with the rest of the planner when you are signed in, merged by record (the newer edit wins), and a delete reaches your other device.
* An unfinished check-in is kept only in this browser session (`jarvisCheckinDraft`).
* Doing the check-in again the same day replaces that day's check-in. Your tasks stay as they are.

## What it is not

* It is not an AI: no answer leaves your device for it, and nothing is generated by a model.
* It is not therapy or medical advice. It only asks, reflects back and makes a plan. The "someone you trust" line is general; it does not name a hotline because JARVIS cannot know where you are.

## Not verified

A real iPhone, two real devices syncing the check-ins, and the deployed site. The wording and the plan numbers have not been reviewed by a clinician or a counsellor.
