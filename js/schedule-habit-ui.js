/* ==========================================================================
   JARVIS — Schedule › giving a habit a time (one sheet, used by Home and the Day planner).

   JarvisScheduleUI.openAssign({ id, title, date, time, duration, flexible, mode, moved, assigned, opener, onDone })

     mode "assign"   a habit that is due on that day but has no time: pick a time (and, if you like, how long it takes), for this day only
                     or for every day it is due.
     mode "move"     a habit that already has a time that day: pick a different time for THIS DAY ONLY. Its usual time and days are not changed.
                     "Back to its usual time" (or, for a day it was only put on, "Take it off this day") undoes it.

   Nothing is stored here: every choice goes through JarvisSchedule (schedule-service.js), which writes the habit's own record.
   ========================================================================== */

(function () {
  "use strict";

  const C = window.JarvisCalendarLogic;
  const HP = window.JarvisHabitPlan;

  function core() { return window.JarvisCore; }
  function app() { return window.JarvisPlanApp || null; }
  function sch() { return window.JarvisSchedule || null; }
  function say(text) { try { core().showToast(text); } catch (e) { /* nothing to tell */ } }
  function dayWord(date) { return C.fmtDate(date, { weekday: "long", month: "short", day: "numeric" }); }

  // The time a new habit time starts at: the next half hour on today, 9 AM on any other day.
  function suggestedTime(date) {
    const S = sch();
    if (!S || date !== S.today()) return "09:00";
    const m = Math.min(1410, Math.ceil((S.nowMin() + 1) / 30) * 30);
    return C.timeOf(m);
  }

  function openAssign(o) {
    const A = app(), S = sch();
    if (!A || !A.openSheet || !S || !HP) { say("That can't be changed right now."); return false; }
    const opts = o || {}, date = opts.date, moving = opts.mode === "move";
    const time = opts.time && HP.isTime(opts.time) ? opts.time : suggestedTime(date);
    let body = '<p class="cdp-sheet-habit"><strong>' + core().escapeHtml(opts.title || "Habit") + '</strong></p>';
    body += A.fText("time", moving ? "Time on " + dayWord(date) : "Time", time, { type: "time", hint: moving ? "This changes this day only. Its usual time and days stay as they are." : "" });
    body += A.fText("duration", "Length in minutes (optional)", opts.duration || "", { type: "number", mode: "numeric", hint: "How long it takes, so overlaps can be spotted. Leave it empty if it has no set length." });
    if (!moving && !opts.flexible) {
      body += A.fSelect("scope", "Which days", [["day", "Only " + dayWord(date)], ["all", "Every day it is due"]], "day", { hint: "“Every day it is due” gives the habit this time on all its days from now on." });
    }
    if (moving && opts.moved) body += '<div class="form-row"><button type="button" class="btn btn-secondary" data-sheet-act="clear">Back to its usual time</button></div>';
    if (moving && opts.assigned) body += '<div class="form-row"><button type="button" class="btn btn-secondary" data-sheet-act="clear">Take it off this day</button></div>';
    A.openSheet({
      title: moving ? "Move this time" : "Add to a time", body: body, submit: moving ? "Move" : "Add to this time", focus: '[name="time"]',
      onAct: function (act) {
        if (act !== "clear") return;
        const r = S.clearHabit(opts.id, date);
        A.closeSheet(true, true);
        if (!r.ok) say(r.error); else if (opts.onDone) opts.onDone(opts.assigned ? "Taken off " + dayWord(date) + "." : "Back to its usual time.");
      },
      onSubmit: function (v) {
        if (!HP.isTime(v.time)) return { ok: false, errors: { time: "Choose a time." } };
        const raw = String(v.duration || "").trim();
        if (raw !== "" && !HP.cleanDuration(raw)) return { ok: false, errors: { duration: "Choose 5 to 480 minutes, or leave it empty." } };
        const r = S.assignHabit(opts.id, date, v.time, { scope: v.scope === "all" ? "all" : "day", duration: raw === "" ? 0 : HP.cleanDuration(raw) });
        if (!r.ok) return { ok: false, message: r.error || "That couldn't be saved.", errors: r.errors };
        if (opts.onDone) opts.onDone((v.scope === "all" ? "Scheduled for every day it is due at " + C.timeLabel(v.time) + "." : (moving ? "Moved to " : "Put on ") + dayWord(date) + " at " + C.timeLabel(v.time) + "."), v.scope === "all" ? "all" : "day");
        return { ok: true };
      }
    });
    return true;
  }

  window.JarvisScheduleUI = { openAssign: openAssign, suggestedTime: suggestedTime };
})();
