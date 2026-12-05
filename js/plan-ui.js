/* ==========================================================================
   JARVIS — Strategic Planning Center: the shell and the pieces every view shares.

   Goals is one page (goals-page-ui.js) with five sections in a fixed order: Vision board, 1-5-year SMART goals, Quarterly goals, Monthly
   goals, Weekly goals, Daily and weekly reviews. The other files hold the pieces it is made from:
     plan-yearly-ui.js     the yearly objectives, their themes and money
     plan-quarterly-ui.js  quarter and month figures, milestones, money, month tasks
     plan-week-ui.js       the week's figures, top three and review (also used by the Planner)
   A view is { html(), after(host), change(el), submit(form) } and is drawn into #spView (the page, and Insights). Buttons carry
   data-act="name"; the code for a name is in A.acts (the files add theirs). All the rules are in plan-logic.js / plan-week-logic.js, the saving in
   plan-store.js. Your tasks and goals stay where they are (Habits); this tab links to them and never copies them.

   Every number on these screens comes from what you entered or from your own tasks. Nothing is estimated.
   ========================================================================== */

(function () {
  "use strict";

  const PL = window.JarvisPlanLogic;
  const store = window.JarvisPlanStore;
  const views = {};
  const A = { acts: {}, PL: PL, store: store };
  const state = { view: "goals", year: 0, quarter: 0, month: "", open: {}, week: "", focusSec: "" };
  // Two pages: Goals and its Insights. A section name (smart, quarterly, monthly, weekly) opens the Goals page at that section.
  const PAGE_OF = { goals: "goals", smart: "goals", yearly: "goals", quarterly: "goals", monthly: "goals", weekly: "goals", insights: "insights" };
  const SECTION_OF = { smart: "s-smart", yearly: "s-yearly", quarterly: "s-quarterly", monthly: "s-monthly", weekly: "s-weekly" };
  // What this device remembers about how you like the screen: whether the overview is open and which sections you folded.
  // Kept on this device only (never synced), and the screen works without it.
  const UI_KEY = "jarvisPlanUi";
  const ui = { dash: true, collapsed: {} };
  try { const v = JSON.parse(window.localStorage.getItem(UI_KEY) || "null"); if (v && typeof v === "object") { ui.dash = v.dash !== false; ui.collapsed = v.collapsed && typeof v.collapsed === "object" ? v.collapsed : {}; } } catch (e) { /* no saved layout: the defaults */ }
  function saveUi() { try { window.localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* the layout just isn't remembered */ } }
  A.ui = ui; A.saveUi = saveUi;
  let started = false, shown = false, sheet = null, undoTimer = null, version = 0, cached = null, cachedVer = -1;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return window.JarvisCore.escapeHtml(s == null ? "" : String(s)); }
  A.$ = $; A.esc = esc; A.state = state;

  /* ---------------- the data every view reads ---------------- */

  function habits() { return window.JarvisHabits || null; }
  A.tasks = function () { const h = habits(); return h && h.getTasks ? (h.getTasks() || []) : []; };
  A.goals = function () { const h = habits(); return h && h.getGoals ? (h.getGoals() || []) : []; };
  // The habits you already track (Habits tab). The plan only reads them: it never changes a habit.
  A.allHabits = function () {
    try { const h = window.JarvisCore.loadJSON("jarvisHabits", []); return Array.isArray(h) ? h.filter(function (x) { return x && typeof x.id === "string" && x.name; }) : []; } catch (e) { return []; }
  };
  // The habits linked to a goal, each with how often it was done over the last 7 days (counted from its own check-offs).
  A.habitsOf = function (n) {
    const all = A.allHabits(), t = store.today(), out = [];
    (n.habitIds || []).forEach(function (id) {
      const hb = all.filter(function (x) { return x.id === id; })[0];
      if (!hb) return;
      const target = Math.max(1, Number(hb.dailyTarget) || 1); let done = 0;
      for (let i = 0; i < 7; i++) { if ((Number(hb.completions && hb.completions[PL.addDays(t, -i)]) || 0) >= target) done++; }
      out.push({ id: id, name: hb.name, line: done + " of the last 7 days" });
    });
    return out;
  };
  A.data = function () {
    return { nodes: store.all("nodes"), links: store.all("links"), tasks: A.tasks(), periods: store.all("periods"), settings: store.settings(), goals: A.goals(), today: store.today() };
  };
  // The model is worked out once per change, not once per call.
  A.model = function () {
    if (!cached || cachedVer !== version) { cached = PL.model(A.data()); cachedVer = version; }
    return cached;
  };
  A.bump = function () { version++; };
  // Everything the insight rules read, assembled once per draw (they never read storage themselves).
  function calEvents() { return window.JarvisCalendar && window.JarvisCalendar.getEvents ? window.JarvisCalendar.getEvents() : []; }
  function calZone() { try { return window.JarvisCalendar && window.JarvisCalendarLogic ? window.JarvisCalendarLogic.viewZone(window.JarvisCalendar.getSettings()) : "UTC"; } catch (e) { return "UTC"; } }
  A.ictx = function (weekStart) {
    const d = A.data(), W = window.JarvisPlanWeekLogic, now = new Date();
    let workouts = [];
    try { const w = window.JarvisCore.loadJSON("jarvisWorkouts", []); workouts = Array.isArray(w) ? w : []; } catch (e) { workouts = []; }
    return {
      today: d.today, nowMin: now.getHours() * 60 + now.getMinutes(), nowMs: Date.now(), weekStart: weekStart || state.week || W.mondayOf(d.today),
      tasks: d.tasks, links: d.links, model: A.model(), blocks: store.all("blocks"), ingredients: store.all("ingredients"), events: calEvents(), zone: calZone(),
      settings: d.settings, weeks: store.all("weeks"), reviews: store.all("reviews"), periods: d.periods, workouts: workouts
    };
  };

  /* ---------------- small display helpers ---------------- */

  A.money = function (n) { return n === null || n === undefined ? "–" : "$" + PL.fmt(n); };
  A.plural = function (n, one, many) { return n + " " + (n === 1 ? one : (many || one + "s")); };
  A.fmtDate = function (d) { return PL.isDate(d) ? new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""; };
  A.fmtShort = function (d) { return PL.isDate(d) ? new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""; };
  A.badge = function (cls, text) { return '<span class="badge badge-' + cls + '">' + esc(text) + '</span>'; };
  const HEALTH_BADGE = { done: "green", ontrack: "green", atrisk: "yellow", behind: "red", overdue: "red", over: "red", upcoming: "neutral", paused: "neutral", dropped: "neutral", nodata: "neutral" };
  A.healthBadge = function (h) { return h ? A.badge(HEALTH_BADGE[h] || "neutral", PL.HEALTH_LABEL[h] || h) : ""; };
  const TONE = { done: "green", ontrack: "green", atrisk: "yellow", behind: "red", overdue: "red", over: "red" };
  // A progress bar. pct null = unknown, so no bar is drawn. Over 100 is drawn full.
  A.bar = function (pct, label, health) {
    if (pct === null || pct === undefined) return "";
    return '<div class="sp-bar ' + (TONE[health] ? "sp-tone-" + TONE[health] : "") + '" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.min(100, pct) + '" aria-label="' + esc(label || "Progress") + '"><span style="width:' + Math.max(0, Math.min(100, pct)) + '%"></span></div>';
  };
  A.typeLabel = function (t) { return PL.TYPE_LABEL[t] || t; };
  A.monthLabel = function (mk) { return PL.monthName(mk, false) + " " + mk.slice(0, 4); };

  // Status in plain words (Not started, On track, At risk, Completed). Overdue and over-budget get their own red label.
  const STATUS_CLS = { notstarted: "neutral", ontrack: "green", atrisk: "yellow", completed: "green", paused: "neutral", dropped: "neutral" };
  A.statusBadge = function (id) {
    const m = A.model(), st = m.statusOf(id), h = m.health(id);
    if (!st) return "";
    if (h === "overdue") return A.badge("red", "Overdue");
    if (h === "over") return A.badge("red", "Over budget");
    return A.badge(STATUS_CLS[st] || "neutral", PL.STATUS_LABEL[st] || st);
  };
  A.statusTone = function (id) { const st = A.model().statusOf(id), h = A.model().health(id); return h === "overdue" || h === "over" ? "red" : st === "atrisk" ? "yellow" : st === "ontrack" || st === "completed" ? "green" : ""; };
  A.pctText = function (p) { return p === null || p === undefined ? "–" : p + "%"; };
  A.hoursText = function (min) { return min === null || min === undefined ? "not tracked" : (Math.round(min / 6) / 10) + " h"; };

  // A collapsible section. The heading is a button (so it works from the keyboard); what you fold is remembered on this device.
  // o: { open: default (true), summary: short text shown while folded or beside the title, actions: html shown beside the title }
  A.isOpen = function (id, dflt) { return ui.collapsed[id] === undefined ? dflt !== false : !ui.collapsed[id]; };
  A.section = function (id, title, body, o) {
    o = o || {};
    const open = A.isOpen(id, o.open);
    return '<section class="sp-sec' + (open ? " is-open" : "") + '" data-sec="' + esc(id) + '"><h3 class="sp-sec-h"><button type="button" class="sp-sec-btn" data-act="sec-toggle" data-id="' + esc(id) + '" aria-expanded="' + open + '" aria-controls="spsec_' + esc(id) + '">' +
      '<span class="sp-sec-title">' + esc(title) + '</span>' + (o.summary ? '<span class="sp-sec-sum">' + o.summary + '</span>' : "") + '<span class="sp-chev" aria-hidden="true"></span></button>' + (o.actions ? '<span class="sp-sec-actions">' + o.actions + '</span>' : "") + '</h3>' +
      '<div class="sp-sec-body" id="spsec_' + esc(id) + '"' + (open ? "" : " hidden") + '>' + body + '</div></section>';
  };

  /* ---------------- messages ---------------- */

  // The time-block and category sheets are also opened from the Calendar. Messages go where you are looking: when Goals isn't on screen, to the Calendar's own bar.
  function fromPlanner() { const p = $("panel-planning"); return !!(p && p.classList.contains("active") && window.JarvisPlanner && window.JarvisPlanner.notice); }
  function fromCalendar() { const p = $("panel-goals"); return !(p && p.classList.contains("active")) && !fromPlanner() && !!(window.JarvisCalendar && window.JarvisCalendar.notice); }
  A.say = function (text) { if (fromPlanner()) { window.JarvisPlanner.say(text); return; } if (fromCalendar()) { window.JarvisCalendar.say(text); return; } const e = $("spLive"); if (e) { e.textContent = ""; window.setTimeout(function () { e.textContent = text || ""; }, 30); } };
  // A bar at the bottom with a message and (optionally) one button, for undoing a delete or following up.
  A.notice = function (text, label, fn) {
    if (fromPlanner()) { window.JarvisPlanner.notice(text, label, fn); return; }
    if (fromCalendar()) { window.JarvisCalendar.notice(text, label, fn); return; }
    const bar = $("spUndo");
    if (!bar) return;
    window.clearTimeout(undoTimer);
    bar.innerHTML = '<span class="sp-undo-text">' + esc(text) + '</span>' + (label ? '<button type="button" class="btn btn-secondary" data-sp-undo>' + esc(label) + '</button>' : "");
    bar.classList.remove("hidden");
    bar._fn = fn || null;
    A.say(text);
    undoTimer = window.setTimeout(function () { bar.classList.add("hidden"); bar._fn = null; }, 9000);
  };
  A.saveFailed = function () { A.notice(store.error() || "That couldn't be saved.", ""); A.savedNow(true); };
  // "Saved" shows briefly after every change (changes are written the moment you make them); a failed save says so.
  let savedTimer = null;
  A.savedNow = function (failed) {
    const el = $("spSaved");
    if (!el) return;
    window.clearTimeout(savedTimer);
    el.classList.toggle("is-error", !!failed);
    el.textContent = failed ? "Not saved" : "Saved";
    el.classList.add("is-on");
    if (!failed) savedTimer = window.setTimeout(function () { el.classList.remove("is-on"); el.textContent = "All changes saved"; }, 2200);
  };

  /* ---------------- form fields ---------------- */

  A.row = function (name, label, control, o) {
    o = o || {};
    return '<div class="form-row' + (o.cls ? " " + o.cls : "") + '"' + (o.attrs ? " " + o.attrs : "") + '><label for="spf_' + name + '">' + esc(label) + (o.required ? ' <span class="sp-req" aria-hidden="true">*</span>' : "") + '</label>' + control +
      (o.hint ? '<p class="field-hint" id="sph_' + name + '">' + esc(o.hint) + '</p>' : "") + '<p class="sp-err hidden" data-err="' + name + '" role="alert"></p></div>';
  };
  A.fText = function (name, label, value, o) {
    o = o || {};
    return A.row(name, label, '<input type="' + (o.type || "text") + '" id="spf_' + name + '" name="' + name + '" value="' + esc(value == null ? "" : value) + '"' + (o.max ? ' maxlength="' + o.max + '"' : "") +
      (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : "") + (o.mode ? ' inputmode="' + o.mode + '"' : "") + (o.hint ? ' aria-describedby="sph_' + name + '"' : "") + ' autocomplete="off">', o);
  };
  A.fArea = function (name, label, value, o) {
    o = o || {};
    return A.row(name, label, '<textarea id="spf_' + name + '" name="' + name + '" rows="' + (o.rows || 3) + '"' + (o.max ? ' maxlength="' + o.max + '"' : "") + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : "") + '>' + esc(value == null ? "" : value) + '</textarea>', o);
  };
  A.fSelect = function (name, label, options, value, o) {
    return A.row(name, label, '<select id="spf_' + name + '" name="' + name + '">' + A.optionsHtml(options, value) + '</select>', o);
  };
  A.optionsHtml = function (options, value) {
    return options.map(function (x) { return '<option value="' + esc(x[0]) + '"' + (String(x[0]) === String(value) ? " selected" : "") + '>' + esc(x[1]) + '</option>'; }).join("");
  };
  A.formValues = function (form) {
    const out = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || el.disabled) return;
      if (el.type === "checkbox") {
        if (el.hasAttribute("data-multi")) { out[el.name] = out[el.name] || []; if (el.checked) out[el.name].push(el.value); } else out[el.name] = el.checked;
      } else if (el.type === "radio") { if (el.checked) out[el.name] = el.value; } else out[el.name] = el.value;
    });
    return out;
  };
  function showErrors(root, errors, message) {
    Array.prototype.forEach.call(root.querySelectorAll("[data-err]"), function (p) { p.textContent = ""; p.classList.add("hidden"); });
    const general = root.querySelector("[data-err-general]");
    if (general) { general.textContent = message || ""; general.classList.toggle("hidden", !message); }
    let first = null;
    Object.keys(errors || {}).forEach(function (k) {
      const p = root.querySelector('[data-err="' + k + '"]');
      if (p) { p.textContent = errors[k]; p.classList.remove("hidden"); }
      const f = root.querySelector('[name="' + k + '"]');
      if (f) { f.setAttribute("aria-invalid", "true"); if (!first) first = f; }
    });
    if (first) first.focus(); else if (message && general) general.focus();
  }

  /* ---------------- sheets: a form over the page ---------------- */

  function focusables(root) {
    return Array.prototype.slice.call(root.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')).filter(function (e) { return !e.disabled && e.offsetParent !== null; });
  }
  function onSheetKey(e) {
    if (!sheet) return;
    if (e.key === "Escape") { e.preventDefault(); A.closeSheet(); return; }
    if (e.key !== "Tab") return;
    const f = focusables(sheet.el);
    if (!f.length) return;
    const at = f.indexOf(document.activeElement);
    if (e.shiftKey && at <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (at === -1 || at === f.length - 1)) { e.preventDefault(); f[0].focus(); }
  }
  function selectorFor(el) {
    if (!el || !el.getAttribute) return "";
    if (el.id) return "#" + el.id;
    let sel = el.tagName.toLowerCase(), any = false;
    ["data-act", "data-id", "data-v", "data-go", "data-date", "data-type"].forEach(function (a) {
      const v = el.getAttribute(a);
      if (v !== null) { sel += "[" + a + '="' + v.replace(/"/g, '\\"') + '"]'; any = true; }
    });
    return any ? sel : "";
  }
  // o: { title, body (html), submit (label), danger, focus, onSubmit(values, form) -> { ok } | { ok: false, errors, message }, onOpen(el), onChange(el, root), onAct(name, el, root), onClose(saved) }
  A.openSheet = function (o) {
    A.closeSheet(true);
    const el = document.createElement("div");
    el.className = "modal-overlay sheet-overlay sp-sheet-overlay";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "spSheetTitle");
    el.innerHTML = '<div class="modal-box sheet-box sp-sheet"><div class="sheet-handle" aria-hidden="true"></div><h2 id="spSheetTitle" class="sp-sheet-title" tabindex="-1">' + esc(o.title) + '</h2>' +
      '<form id="spSheetForm" novalidate>' + (o.body || "") + '<p class="sp-err hidden" data-err-general role="alert" tabindex="-1"></p>' +
      '<div class="form-actions sp-sheet-actions">' + (o.submit ? '<button type="submit" class="btn ' + (o.danger ? "btn-danger" : "btn-primary") + '">' + esc(o.submit) + '</button>' : "") +
      '<button type="button" class="btn btn-secondary" data-sp-cancel>' + (o.submit ? "Cancel" : "Close") + '</button></div></form></div>';
    sheet = { el: el, opener: document.activeElement, sig: selectorFor(document.activeElement), o: o };
    document.body.appendChild(el);
    document.body.classList.add("sp-sheet-open");
    document.addEventListener("keydown", onSheetKey, true);
    el.addEventListener("click", function (e) {
      if (e.target.closest("[data-sp-cancel]")) { A.closeSheet(); return; }
      const act = e.target.closest("[data-sheet-act]");
      if (act && o.onAct) o.onAct(act.getAttribute("data-sheet-act"), act, el);
    });
    el.addEventListener("change", function (e) { if (o.onChange) o.onChange(e.target, el); });
    el.addEventListener("input", function (e) { if (o.onInput) o.onInput(e.target, el); });
    el.querySelector("form").addEventListener("submit", function (e) {
      e.preventDefault();
      if (!o.onSubmit) { A.closeSheet(); return; }
      const form = e.target;
      Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (f) { f.removeAttribute("aria-invalid"); });
      const r = o.onSubmit(A.formValues(form), form);
      if (r && r.ok) A.closeSheet(true, true);
      else showErrors(el, r && r.errors, r && r.message);
    });
    if (o.onOpen) o.onOpen(el);
    window.setTimeout(function () {
      const first = o.focus ? el.querySelector(o.focus) : el.querySelector("input:not([type=hidden]):not([type=checkbox]):not([type=file]), textarea, select");
      (first || el.querySelector("#spSheetTitle")).focus();
    }, 0);
    return el;
  };
  A.closeSheet = function (quiet, saved) {
    if (!sheet) return;
    const s = sheet; sheet = null;
    document.removeEventListener("keydown", onSheetKey, true);
    document.body.classList.remove("sp-sheet-open");
    s.el.remove();
    if (s.o.onClose) s.o.onClose(!!saved);
    if (quiet === true && !saved) return;          // closed only to open another sheet
    if (shown) A.render();
    window.setTimeout(function () {
      let back = s.opener;
      if (!(back && document.body.contains(back))) back = s.sig ? document.querySelector("#spView " + s.sig) : null;
      if (!back) back = document.querySelector("#spView [data-focus-top]");
      if (back && back.focus) { if (back.hasAttribute("data-focus-top")) back.setAttribute("tabindex", "-1"); back.focus(); }
    }, 0);
  };
  A.confirmSheet = function (o) {
    A.openSheet({ title: o.title, body: '<p>' + esc(o.text) + '</p>', submit: o.yes, danger: o.danger !== false, focus: ".btn-secondary", onSubmit: function (v) { o.onYes(v); return { ok: true }; } });
  };

  /* ---------------- navigation and drawing ---------------- */

  A.register = function (name, view) { views[name] = view; };
  A.viewHtml = function (name) { return views[name] ? views[name].html() : ""; };
  A.go = function (view, extra) {
    if (view && SECTION_OF[view]) { ui.collapsed[SECTION_OF[view]] = false; saveUi(); state.focusSec = SECTION_OF[view]; }
    if (view && PAGE_OF[view]) view = PAGE_OF[view];
    if (view && views[view]) state.view = view;
    if (extra) Object.keys(extra).forEach(function (k) { if (k !== "noScroll") state[k] = extra[k]; });
    A.render();
    if (!(extra && extra.noScroll)) window.scrollTo(0, 0);
  };
  function syncTabs() {
    const ins = $("spInsightsBtn");
    if (ins) ins.setAttribute("aria-pressed", String(state.view === "insights"));
  }
  A.render = function () {
    const host = $("spView");
    if (!host) return;
    A.bump();
    const active = document.activeElement, sig = host.contains(active) ? selectorFor(active) : "";
    const view = views[state.view];
    let blocked = "";
    ["nodes", "links", "periods"].forEach(function (k) { blocked = blocked || store.blocked(k); });
    syncTabs();
    if (!view) { host.innerHTML = '<p class="sp-empty">This view is not available.</p>'; return; }
    const back = state.view === "insights" ? '<p class="sp-back"><button type="button" class="btn btn-secondary" data-act="go-goals">&larr; Back to Goals</button></p>' : "";
    host.innerHTML = (blocked ? '<p class="sp-warn" role="alert">' + esc(blocked) + '</p>' : "") + back + view.html();
    if (view.after) view.after(host);
    if (A.renderDash) A.renderDash();
    if (sig) { const back = host.querySelector(sig); if (back) back.focus(); }
  };

  /* ---------------- tasks: the same records Habits shows ---------------- */

  A.toggleTask = function (id) {
    const h = habits();
    if (!h || !h.commitTasks) return false;
    const list = A.tasks();
    if (!list.some(function (t) { return t.id === id; })) return false;
    h.commitTasks(list.map(function (t) { return t.id === id ? Object.assign({}, t, { completed: !t.completed }) : t; }));
    return true;
  };
  A.taskById = function (id) { return A.tasks().filter(function (t) { return t.id === id; })[0] || null; };
  // Link / unlink one task. Never touches the task itself.
  A.linkTask = function (taskId, nodeId) {
    const r = PL.setLink(store.all("links"), taskId, nodeId, { nodes: store.all("nodes") });
    if (!r.ok) { A.notice(r.error || "That couldn't be linked.", ""); return false; }
    if (!store.replace("links", r.links)) { A.saveFailed(); return false; }
    return true;
  };

  /* ---------------- a plan item: its card ---------------- */

  function taskRow(t, m, o) {
    const link = PL.linkOf(store.all("links"), t.id), est = link && link.estMin ? link.estMin : 0;
    return '<li class="sp-task' + (t.completed ? " is-done" : "") + '"><label class="sp-task-check"><input type="checkbox" data-act="task-toggle" data-id="' + esc(t.id) + '"' + (t.completed ? " checked" : "") + '><span class="sp-task-text">' + esc(t.text) + '</span></label>' +
      '<span class="sp-task-meta">' + (t.date ? esc(A.fmtShort(t.date)) : "") + (t.time ? " " + esc(t.time) : "") + (est ? " · " + est + " min" : "") + (t.priority === "high" ? " · high" : "") + '</span>' +
      '<button type="button" class="btn btn-secondary sp-task-unlink" data-act="task-unlink" data-id="' + esc(t.id) + '" aria-label="Unlink ' + esc(t.text) + ' (the task is kept)">Unlink</button></li>';
  }
  // Planned against actual, as two bars and one sentence: the share of the time that has passed (the pace the plan asks for) and the share done.
  A.paceBars = function (pc, health) {
    if (!pc) return "";
    let say;
    if (pc.state === "before") say = "Starts " + A.fmtDate(pc.start) + ".";
    else if (pc.actual === null) say = "Nothing to measure yet, so no comparison.";
    else if (pc.gap >= 0) say = pc.gap === 0 ? "Right on the pace." : pc.gap + " points ahead of the pace.";
    else say = (-pc.gap) + " points behind the pace." + (pc.state === "after" ? " It is past its deadline." : "");
    return '<div class="sp-pace" role="group" aria-label="Planned against actual">' +
      '<div class="sp-pace-row"><span class="sp-pace-l">Planned by now</span>' + A.bar(pc.expected, "Planned by now", "") + '<span class="sp-pace-v">' + pc.expected + '%</span></div>' +
      '<div class="sp-pace-row"><span class="sp-pace-l">Actual</span>' + (pc.actual === null ? '<span class="sp-pace-none">no data yet</span>' : A.bar(pc.actual, "Actual progress", health)) + '<span class="sp-pace-v">' + (pc.actual === null ? "–" : pc.actual + "%") + '</span></div>' +
      '<p class="sp-pace-say' + (pc.gap !== null && pc.gap < -10 ? " is-behind" : "") + '">' + esc(say) + '</p></div>';
  };
  A.paceHtml = function (id) {
    const m = A.model(), n = m.node(id), pc = m.pace(id);
    return !n || !pc || n.measure === "budget" ? "" : A.paceBars(pc, m.health(id));
  };
  // The expandable card for an objective, a priority or a milestone. o: { children: html to show under it }
  A.nodeCard = function (n, o) {
    o = o || {};
    const m = A.model(), p = m.progress(n.id), h = m.health(n.id), open = !!state.open[n.id];
    const dl = m.deadline(n), parent = m.parentOf(n);
    const direct = m.tasksDirect(n.id);
    const cls = "sp-card sp-" + n.type + (h === "overdue" ? " sp-overdue" : "") + (h === "done" ? " sp-complete" : "") + (n.status !== "active" ? " sp-muted" : "");
    let h5 = '<article class="' + cls + '" data-node="' + esc(n.id) + '" aria-label="' + esc(n.title) + '">' +
      '<button type="button" class="sp-card-head" data-act="toggle-card" data-id="' + esc(n.id) + '" aria-expanded="' + open + '">' +
      '<span class="sp-card-title">' + esc(n.title) + '</span>' +
      '<span class="sp-card-badges">' + A.statusBadge(n.id) + (o.showType ? A.badge("accent", A.typeLabel(n.type)) : "") + '</span>' +
      (o.parentLine && parent ? '<span class="sp-card-parent">Supports: ' + esc(parent.title) + '</span>' : "") +
      (o.smartName ? '<span class="sp-card-parent">SMART goal: ' + esc(o.smartName) + '</span>' : "") +
      (n.successMetric ? '<span class="sp-card-parent">Success metric: ' + esc(n.successMetric) + '</span>' : "") +
      '<span class="sp-card-sub">' + esc(p.note) + (n.due ? " · due " + esc(A.fmtShort(n.due)) : "") + '</span>' + A.bar(p.pct, n.title + " progress", h) +
      '</button>';
    if (open) {
      h5 += '<div class="sp-card-body">';
      if (parent && o.showParent !== false) h5 += '<p class="sp-parent">Part of: <button type="button" class="sp-link" data-act="open-node" data-id="' + esc(parent.id) + '">' + esc(parent.title) + '</button></p>';
      if (n.description) h5 += '<p class="sp-notes">' + esc(n.description) + '</p>';
      if (n.notes) h5 += '<p class="sp-notes">' + esc(n.notes) + '</p>';
      if (o.pace !== false) h5 += A.paceHtml(n.id);
      h5 += '<dl class="sp-facts">' + (n.successMetric ? '<div><dt>Success metric</dt><dd>' + esc(n.successMetric) + '</dd></div>' : "") + (n.criteria ? '<div><dt>Done when</dt><dd>' + esc(n.criteria) + '</dd></div>' : "") + (n.weight > 1 ? '<div><dt>Weight</dt><dd>' + n.weight + ' of 5</dd></div>' : "") + (n.measure !== "tasks" ? '<div><dt>Measured by</dt><dd>' + esc(n.measure === "checkpoint" ? "Checkpoints reached" : (PL.MEASURES.filter(function (x) { return x.key === n.measure; })[0] || {}).label || "") + '</dd></div>' : "") +
        '<div><dt>Deadline</dt><dd>' + esc(A.fmtDate(dl)) + (n.due ? "" : " (end of its " + (n.type === "objective" ? "year" : n.type === "priority" ? "quarter" : "month") + ")") + '</dd></div></dl>';
      if (o.children) h5 += o.children;
      if (n.measure === "number") h5 += '<div class="sp-inline"><label for="spnum_' + esc(n.id) + '">Current' + (n.unit ? " (" + esc(n.unit) + ")" : "") + '</label><input type="number" inputmode="decimal" min="0" id="spnum_' + esc(n.id) + '" data-num-for="' + esc(n.id) + '" value="' + esc(n.current === null ? 0 : n.current) + '"><button type="button" class="btn btn-secondary" data-act="save-number" data-id="' + esc(n.id) + '">Update</button></div>';
      // tasks: the ones linked straight to this item; the ones under items below it show on those items
      h5 += '<h4 class="sp-h4">Tasks linked here</h4>';
      h5 += direct.length ? '<ul class="sp-tasks">' + direct.map(function (t) { return taskRow(t, m); }).join("") + '</ul>' : '<p class="sp-dim">No tasks linked straight to this yet.</p>';
      const hb = A.habitsOf(n);
      if (hb.length) h5 += '<h4 class="sp-h4">Habits that support it</h4><ul class="sp-sublist">' + hb.map(function (x) { return '<li>' + esc(x.name) + ' <span class="sp-dim">' + esc(x.line) + '</span></li>'; }).join("") + '</ul>';
      h5 += '<div class="sp-card-actions"><button type="button" class="btn btn-secondary" data-act="detail" data-id="' + esc(n.id) + '">Details</button><button type="button" class="btn btn-secondary" data-act="link-tasks" data-id="' + esc(n.id) + '">Link or add tasks</button>';
      if (n.type !== "milestone") h5 += '<button type="button" class="btn btn-secondary" data-act="breakdown-from" data-id="' + esc(n.id) + '">Break it down</button>';
      if (n.type === "objective") h5 += '<button type="button" class="btn btn-secondary" data-act="save-template" data-id="' + esc(n.id) + '">Save as template</button>';
      if (m.canMarkDone(n.id)) h5 += '<button type="button" class="btn btn-secondary" data-act="mark-done" data-id="' + esc(n.id) + '">' + (n.doneAt ? "Mark not done" : "Mark done") + '</button>';
      h5 += '<button type="button" class="btn btn-secondary" data-act="edit-node" data-id="' + esc(n.id) + '">Edit</button>';
      if (o.add) h5 += o.add;
      h5 += '<button type="button" class="btn btn-secondary" data-act="move-node" data-dir="-1" data-id="' + esc(n.id) + '" aria-label="Move up: ' + esc(n.title) + '">Move up</button>' +
        '<button type="button" class="btn btn-secondary" data-act="move-node" data-dir="1" data-id="' + esc(n.id) + '" aria-label="Move down: ' + esc(n.title) + '">Move down</button>';
      h5 += '<button type="button" class="btn btn-danger" data-act="delete-node" data-id="' + esc(n.id) + '">Delete</button></div>';
      h5 += '</div>';
    }
    return h5 + '</article>';
  };

  /* ---------------- the form for an objective / priority / milestone ---------------- */

  function parentChoices(type, year, quarter, current) {
    const m = A.model(), out = [["", type === "milestone" ? "Not under anything yet" : "Not linked to a yearly objective"]];
    const objs = m.objectivesOf(year).filter(function (o) { return o.status !== "dropped" || o.id === current; });
    if (type === "priority") objs.forEach(function (o) { out.push([o.id, o.title]); });
    if (type === "milestone") {
      m.prioritiesOf(year, quarter).filter(function (p) { return p.status !== "dropped" || p.id === current; }).forEach(function (p) { out.push([p.id, "Q" + quarter + " priority: " + p.title]); });
      objs.forEach(function (o) { out.push([o.id, "Yearly objective: " + o.title]); });
    }
    return out;
  }
  function monthOptions() { const out = []; for (let i = 1; i <= 12; i++) out.push([(i < 10 ? "0" : "") + i, PL.monthName("2000-" + (i < 10 ? "0" : "") + i, true)]); return out; }
  function yearOptions(extra) {
    const s = store.settings(), ys = PL.planYears(s);
    if (extra && ys.indexOf(Number(extra)) === -1) ys.push(Number(extra));
    return ys.sort().map(function (y) { return [String(y), String(y)]; });
  }

  // The SMART goals a quarterly or monthly goal can be linked to: [["", "Not linked (independent)"], [id, name]...]. A finished goal is offered only while it is the current link.
  A.smartChoices = function (currentId) {
    const PX = window.JarvisPlannerLogic, out = [["", "Not linked (independent)"]];
    A.goals().filter(function (g) { return PX && PX.isSmartGoal(g) && (!g.completed || g.id === currentId); }).forEach(function (g) { out.push([g.id, g.name]); });
    return out;
  };

  // o: { type, id (to edit), year, quarter, month, parentId, measure, goalId, title, smartGoalId }
  A.openNodeSheet = function (o) {
    const m = A.model(), editing = o.id ? m.node(o.id) : null;
    if (o.id && !editing) { A.notice("That isn't there any more.", ""); return; }
    const n = editing || { type: o.type, title: o.title || "", notes: "", year: o.year || m.settings.startYear, quarter: o.quarter || 1, month: o.month || "", due: "", measure: o.measure || "tasks", target: null, current: null, unit: "", goalId: o.goalId || "", status: "active", parentId: o.parentId || "", smartGoalId: o.smartGoalId || "" };
    const type = n.type, label = A.typeLabel(type).toLowerCase();
    const mm = n.month ? n.month.slice(5) : (state.month ? state.month.slice(5) : "01");
    const goalOpts = [["", "Pick a goal…"]].concat(A.goals().map(function (g) { return [g.id, g.name]; }));
    let body = A.fText("title", type === "objective" ? "What do you want to achieve this year?" : type === "priority" ? "What matters most this quarter?" : "What has to be true by the end of the month?", n.title, { required: true, max: PL.TITLE_MAX });
    if (type !== "milestone") body += A.fSelect("year", "Year", yearOptions(n.year), String(n.year));
    if (type === "priority") body += A.fSelect("quarter", "Quarter", [["1", "Q1 (Jan–Mar)"], ["2", "Q2 (Apr–Jun)"], ["3", "Q3 (Jul–Sep)"], ["4", "Q4 (Oct–Dec)"]], String(n.quarter));
    if (type === "milestone") body += '<div class="form-row two-col"><div><label for="spf_year">Year</label><select id="spf_year" name="year">' + A.optionsHtml(yearOptions(n.year), String(n.year)) + '</select></div><div><label for="spf_month">Month</label><select id="spf_month" name="month">' + A.optionsHtml(monthOptions(), mm) + '</select><p class="sp-err hidden" data-err="month" role="alert"></p></div></div>';
    if (type === "objective") body += A.fSelect("smartGoalId", "SMART goal it serves", A.smartChoices(n.smartGoalId), n.smartGoalId || "", { hint: "Pick one of your SMART goals and this shows under SMART-linked. Leave it as it is and it is an independent yearly goal." });
    if (type !== "objective") {
      body += A.fSelect("smartGoalId", "SMART goal it serves", A.smartChoices(n.smartGoalId), n.smartGoalId || "", { hint: "Pick one of your SMART goals and this shows under SMART-linked in Goagy. Leave it as it is and it is an independent goal." });
      const q = type === "priority" ? Number(n.quarter) : PL.quarterOfMonth(Number(mm));
      const pc = parentChoices(type, Number(n.year), q, n.id);
      // Quarterly goals used to hang under a yearly objective. That is still possible while you have objectives (or this one has a parent).
      if (type === "milestone" || pc.length > 1 || n.parentId) body += A.fSelect("parentId", type === "priority" ? "Supports yearly objective" : "Part of", pc, n.parentId || "", { hint: type === "priority" ? "Optional. A quarterly goal can stand on its own." : "Optional. Pick the quarterly goal or objective this monthly goal moves forward." });
    }
    // an item a SMART goal's plan made follows that goal's checkpoints: keep that choice when it is edited (it is not offered for a new item)
    const measureOpts = PL.MEASURES.map(function (x) { return [x.key, x.label]; }).concat(n.measure === "checkpoint" ? [["checkpoint", "Checkpoints reached (from its goal)"]] : []);
    body += A.fSelect("measure", "How will you measure it?", measureOpts, n.measure, { hint: n.measure === "checkpoint" ? "It is as far along as the checkpoints of its SMART goal that it works toward." : (PL.MEASURES.filter(function (x) { return x.key === n.measure; })[0] || {}).hint });
    body += '<div data-for="revenue budget number">' + A.fText("target", "Target", n.target === null || n.target === undefined ? "" : n.target, { mode: "decimal", placeholder: "e.g. 120000", hint: "Revenue and spending use the money you enter by month; they never use task completion." }) + '</div>';
    body += '<div data-for="number" class="form-row two-col"><div><label for="spf_current">Current number</label><input id="spf_current" name="current" inputmode="decimal" value="' + esc(n.current === null || n.current === undefined ? "" : n.current) + '" autocomplete="off"><p class="sp-err hidden" data-err="current" role="alert"></p></div><div><label for="spf_unit">Unit</label><input id="spf_unit" name="unit" maxlength="16" value="' + esc(n.unit) + '" placeholder="e.g. hires" autocomplete="off"></div></div>';
    body += '<div data-for="goal">' + A.fSelect("goalId", "Your goal", goalOpts, n.goalId, { hint: "Follows that goal's own progress from Habits → Goals." }) + '</div>';
    body += A.fText("due", "Deadline (optional)", n.due, { type: "date", hint: "Leave empty to use the end of the " + (type === "objective" ? "year" : type === "priority" ? "quarter" : "month") + "." });
    const hbAll = A.allHabits(), filled = !!(n.description || n.successMetric || n.criteria || (n.weight && n.weight > 1) || (n.habitIds && n.habitIds.length));
    body += '<details class="sp-more"' + (filled ? " open" : "") + '><summary>More about it (description, success metric, completion criteria, weight' + (hbAll.length ? ", habits" : "") + ')</summary>' +
      A.fArea("description", "What it is", n.description || "", { rows: 2, max: 500, placeholder: "A sentence or two so future-you remembers what this means" }) +
      A.fText("successMetric", "Success metric", n.successMetric || "", { max: 140, placeholder: type === "objective" ? "e.g. $100k in sales" : type === "priority" ? "e.g. first 25 orders" : "e.g. three quotes compared" }) +
      A.fArea("criteria", "Completion criteria", n.criteria || "", { rows: 2, max: 500, hint: "What has to be true before you can call it done. Jarvis shows this when you mark it complete.", placeholder: "e.g. samples approved and the pre-order page is live" }) +
      A.fSelect("weight", "How much it counts toward what it belongs to", [["1", "1 · normal"], ["2", "2"], ["3", "3 · matters more"], ["4", "4"], ["5", "5 · counts most"]], String(n.weight || 1), { hint: "Its parent averages its parts; a part with a higher weight pulls the average harder." }) +
      (hbAll.length ? '<fieldset class="sp-habit-pick"><legend>Habits that support it</legend>' + hbAll.map(function (hb) { return '<label class="pw-check"><input type="checkbox" name="habitIds" data-multi value="' + esc(hb.id) + '"' + ((n.habitIds || []).indexOf(hb.id) !== -1 ? " checked" : "") + '> ' + esc(hb.name) + '</label>'; }).join("") + '<p class="field-hint">Your habits stay exactly as they are. This only shows how they are going next to the goal.</p></fieldset>' : "") + '</details>';
    body += A.fArea("notes", "Notes", n.notes, { max: PL.NOTES_MAX });
    if (editing) body += A.fSelect("status", "Status", PL.STATUSES.map(function (x) { return [x.key, x.label]; }), n.status, { hint: "Paused keeps it but stops warnings. Dropped takes it out of your parents' progress." });
    function sync(root) {
      const meas = root.querySelector('[name="measure"]').value;
      Array.prototype.forEach.call(root.querySelectorAll("[data-for]"), function (g) { g.classList.toggle("hidden", g.getAttribute("data-for").split(" ").indexOf(meas) === -1); });
      const hint = root.querySelector("#sph_measure");
      const info = PL.MEASURES.filter(function (x) { return x.key === meas; })[0];
      if (hint && info) hint.textContent = info.hint;
    }
    function repopulateParents(root) {
      if (type === "objective") return;
      const sel = root.querySelector('[name="parentId"]'), y = Number(root.querySelector('[name="year"]').value);
      if (!sel) return;
      const q = type === "priority" ? Number(root.querySelector('[name="quarter"]').value) : PL.quarterOfMonth(Number(root.querySelector('[name="month"]').value));
      const keep = sel.value;
      const choices = parentChoices(type, y, q, editing ? editing.id : "");
      sel.innerHTML = A.optionsHtml(choices, choices.some(function (c) { return c[0] === keep; }) ? keep : "");
    }
    A.openSheet({
      title: (editing ? "Edit " : "New ") + label, body: body, submit: editing ? "Save" : "Add " + label,
      onOpen: function (root) { sync(root); },
      onChange: function (el, root) { if (el.name === "measure") sync(root); if (el.name === "year" || el.name === "quarter" || el.name === "month") repopulateParents(root); },
      onSubmit: function (v) {
        const input = Object.assign({}, v, { type: type, year: Number(v.year) || n.year });
        if (type === "milestone") input.month = String(input.year) + "-" + v.month;
        if (type === "priority") input.quarter = Number(v.quarter);
        if (type === "objective") { input.parentId = ""; input.smartGoalId = v.smartGoalId !== undefined ? v.smartGoalId : (n.smartGoalId || ""); }
        if (v.parentId === undefined) input.parentId = n.parentId || "";
        const nodes = store.all("nodes");
        const c = { nodes: nodes, goals: A.goals(), today: store.today() };
        const r = editing ? PL.editNode(nodes, editing.id, input, c) : PL.addNode(nodes, input, c);
        if (!r.ok) return { ok: false, errors: r.errors };
        if (!editing && !store.settingsBlocked() && store.all("nodes").length === 0) store.setSettings({});     // the roadmap's first year is fixed the first time it is used
        if (!store.replace("nodes", r.nodes)) return { ok: false, message: store.error() };
        state.open[r.node.id] = true;
        A.say((editing ? "Saved " : "Added ") + r.node.title);
        return { ok: true };
      }
    });
  };

  A.deleteNode = function (id) {
    const n = store.get("nodes", id);
    if (!n) return;
    A.confirmSheet({
      title: "Delete this " + A.typeLabel(n.type).toLowerCase() + "?", text: "“" + n.title + "” will be removed. Tasks linked to it are kept — they just won't be linked to anything. You can undo this for a few seconds.", yes: "Delete",
      onYes: function () {
        const r = PL.removeNode(store.all("nodes"), id);
        if (!r.ok || !store.replace("nodes", r.nodes)) { A.saveFailed(); return; }
        A.notice("Deleted “" + n.title + "”.", "Undo", function () {
          const back = PL.restoreNode(store.all("nodes"), id);
          if (store.replace("nodes", back.nodes)) { A.say("Restored"); A.render(); } else A.saveFailed();
        });
      }
    });
  };

  /* ---------------- money for a year, quarter or month ---------------- */

  A.periodTitle = function (scope, key) {
    return scope === "year" ? String(key) : scope === "quarter" ? "Q" + String(key).slice(6) + " " + String(key).slice(0, 4) : A.monthLabel(key);
  };
  A.openPeriodSheet = function (scope, key) {
    const rec = PL.periodOf(store.all("periods"), scope, key) || {};
    const s = store.settings(), mrr = s.revenueMetric === "mrr";
    const v = function (f) { return rec[f] === null || rec[f] === undefined ? "" : rec[f]; };
    let body = "";
    if (scope === "month") {
      body += A.fText("revenue", mrr ? "MRR at the end of this month" : "Sales revenue this month", v("revenue"), { mode: "decimal", placeholder: "e.g. 4250", hint: mrr ? "MRR is a snapshot, so the quarter and year show the latest month you enter." : "Gratiel's default: the sales revenue for the month. Quarters and years add the months up." });
      body += A.fText("spend", "Spent this month", v("spend"), { mode: "decimal", placeholder: "e.g. 1200", hint: "What you actually spent. Leave empty if you haven't tracked it." });
      body += A.fText("revenueTarget", "Revenue target for the month (optional)", v("revenueTarget"), { mode: "decimal" });
      body += A.fText("budget", "Budget for the month (optional)", v("budget"), { mode: "decimal" });
    } else {
      body += A.fText("revenueTarget", mrr ? "MRR target" : "Revenue target", v("revenueTarget"), { mode: "decimal", placeholder: "e.g. 120000", hint: scope === "year" ? "Actual revenue is added up from the months you enter under Monthly." : "Actual revenue is added up from this quarter's months." });
      body += A.fText("budget", "Budget", v("budget"), { mode: "decimal", placeholder: "e.g. 24000", hint: "Actual spending is added up from the months." });
      body += '<div class="form-row two-col"><div><label for="spf_hiresPlanned">Hires planned (optional)</label><input id="spf_hiresPlanned" name="hiresPlanned" inputmode="numeric" value="' + esc(v("hiresPlanned")) + '" autocomplete="off"><p class="sp-err hidden" data-err="hiresPlanned" role="alert"></p></div><div><label for="spf_hiresMade">Hires made</label><input id="spf_hiresMade" name="hiresMade" inputmode="numeric" value="' + esc(v("hiresMade")) + '" autocomplete="off"><p class="sp-err hidden" data-err="hiresMade" role="alert"></p></div></div>';
      body += A.fArea("hiringNote", "Hiring notes (optional)", rec.hiringNote || "", { rows: 2, max: 500, placeholder: "e.g. a part-time packer, a freelance designer" });
    }
    A.openSheet({
      title: (scope === "month" ? "Money for " : "Targets for ") + A.periodTitle(scope, key), body: body, submit: "Save",
      onSubmit: function (vals) {
        const r = PL.setPeriod(store.all("periods"), scope, key, vals, {});
        if (!r.ok) return { ok: false, errors: r.errors };
        if (!store.replace("periods", PL.purgePeriods(r.periods))) return { ok: false, message: store.error() };
        A.say("Saved");
        return { ok: true };
      }
    });
  };
  // A short block of what has been entered for a period, used by the views. Everything shown is entered or added up from entries.
  A.periodBlock = function (scope, key) {
    const s = A.model().periods(scope, key), mrr = s.metric === "mrr";
    const row = function (label, value, extra) { return '<div class="sp-money-row"><dt>' + esc(label) + '</dt><dd>' + value + (extra || "") + '</dd></div>'; };
    let h = '<dl class="sp-money">';
    h += row(mrr ? "MRR target" : "Revenue target", esc(A.money(s.revenueTarget)));
    h += row(mrr ? "MRR now" : "Revenue so far", s.revenueActual === null ? '<span class="sp-dim">none entered</span>' : esc(A.money(s.revenueActual)), s.revenuePct !== null ? ' <span class="sp-dim">(' + s.revenuePct + '%)</span>' : "");
    h += row("Budget", esc(A.money(s.budget)));
    h += row("Spent so far", s.spendActual === null ? '<span class="sp-dim">none entered</span>' : esc(A.money(s.spendActual)), s.spendPct !== null ? ' <span class="sp-dim">(' + s.spendPct + '%)</span>' : "");
    if (s.overBudget) h += '<div class="sp-money-row"><dt>Spending</dt><dd>' + A.badge("red", "Over budget") + '</dd></div>';
    if (scope !== "month" && (s.hiresPlanned !== null || s.hiresMade !== null || s.hiringNote)) h += row("Hiring", esc((s.hiresMade === null ? 0 : s.hiresMade) + " of " + (s.hiresPlanned === null ? "?" : s.hiresPlanned) + " hires") + (s.hiringNote ? ' <span class="sp-dim">' + esc(s.hiringNote) + '</span>' : ""));
    h += '</dl>';
    if (s.childTargetsDiffer) h += '<p class="sp-dim sp-note">The ' + (scope === "year" ? "quarterly" : "monthly") + ' targets add up to ' + esc(A.money(s.childTargets)) + ', not ' + esc(A.money(s.revenueTarget)) + '.</p>';
    return h;
  };

  /* ---------------- linking tasks to a plan item ---------------- */

  // Opens a sheet to link existing tasks to a node, or make a new task already linked to it.
  A.openLinkSheet = function (nodeId) {
    const m = A.model(), n = m.node(nodeId);
    if (!n) return;
    const today = store.today(), tasks = A.tasks();
    const cands = tasks.filter(function (t) { return !t.completed && m.nodeOfTask(t.id) !== n; })
      .sort(function (a, b) { return (a.date || "").localeCompare(b.date || "") || (a.order || 0) - (b.order || 0); }).slice(0, 80);
    let list = cands.length ? '<ul class="sp-pick" aria-label="Your open tasks">' + cands.map(function (t) {
      const cur = m.nodeOfTask(t.id);
      return '<li><label class="sp-pick-row"><input type="checkbox" name="pick" data-multi value="' + esc(t.id) + '"><span><span class="sp-pick-text">' + esc(t.text) + '</span><span class="sp-pick-meta">' + esc(A.fmtShort(t.date)) + (t.date && t.date < today ? " · earlier" : "") + (cur ? " · now linked to “" + esc(cur.title) + "” (will move here)" : "") + '</span></span></label></li>';
    }).join("") + '</ul>' : '<p class="sp-dim">You have no open tasks to link. Add one below.</p>';
    const body = '<p class="sp-dim">Linking does not change the task. It just counts toward “' + esc(n.title) + '” and everything above it. A task links to one item at a time.</p>' + list +
      '<h3 class="sp-h4">Or add a new task</h3>' + A.fText("newText", "New task", "", { max: 140, placeholder: "What needs doing?" }) +
      '<div class="form-row two-col"><div><label for="spf_newDate">Day</label><input type="date" id="spf_newDate" name="newDate" value="' + esc(today) + '"></div><div><label for="spf_newPriority">Priority</label><select id="spf_newPriority" name="newPriority"><option value="low">Low</option><option value="medium" selected>Medium</option><option value="high">High</option></select></div></div>' +
      '<p class="sp-err hidden" data-err="pick" role="alert"></p>';
    A.openSheet({
      title: "Tasks for “" + n.title + "”", body: body, submit: "Link / add", focus: '[name="pick"], [name="newText"]',
      onSubmit: function (v) {
        const picks = Array.isArray(v.pick) ? v.pick : [], text = String(v.newText || "").trim();
        if (!picks.length && !text) return { ok: false, errors: { pick: "Pick a task, or type a new one." } };
        let links = store.all("links"), count = 0;
        picks.forEach(function (id) { const r = PL.setLink(links, id, nodeId, { nodes: store.all("nodes") }); if (r.ok) { links = r.links; count++; } });
        if (text) {
          const h = habits();
          const t = h && h.addTask ? h.addTask({ text: text, date: v.newDate, priority: v.newPriority, kind: "deadline" }) : null;
          if (!t) return { ok: false, errors: { newText: "That task couldn't be added." } };
          const r = PL.setLink(links, t.id, nodeId, { nodes: store.all("nodes") });
          if (r.ok) { links = r.links; count++; }
        }
        if (!store.replace("links", links)) return { ok: false, message: store.error() };
        state.open[nodeId] = true;
        A.say(A.plural(count, "task") + " linked");
        return { ok: true };
      }
    });
  };

  // Which plan item one task counts toward (or none), and how long you expect it to take.
  A.openTaskLinkSheet = function (taskId) {
    const t = A.taskById(taskId);
    if (!t) { A.notice("That task isn't there any more.", ""); return; }
    const m = A.model(), cur = m.nodeOfTask(taskId), link = PL.linkOf(store.all("links"), taskId);
    const group = function (label, list) { return list.length ? '<optgroup label="' + esc(label) + '">' + list.map(function (n) { return '<option value="' + esc(n.id) + '"' + (cur && cur.id === n.id ? " selected" : "") + '>' + esc(n.title) + '</option>'; }).join("") + '</optgroup>' : ""; };
    const active = function (type) { return m.all(type).filter(function (n) { return n.status !== "dropped" || (cur && cur.id === n.id); }); };
    const sel = '<select id="spf_nodeId" name="nodeId"><option value=""' + (cur ? "" : " selected") + '>Not linked to the plan</option>' +
      group("Yearly objectives", active("objective")) + group("Quarterly goals", active("priority")) + group("Monthly goals", active("milestone")) + '</select>';
    const body = '<p class="sp-task-name">' + esc(t.text) + '</p>' + A.row("nodeId", "Counts toward", sel, { hint: "Completing the task moves this item and everything above it. The task itself is not changed." }) +
      A.fText("estMin", "Time you expect it to take (minutes, optional)", link && link.estMin ? link.estMin : "", { mode: "numeric", placeholder: "e.g. 45" });
    A.openSheet({
      title: "Link task to the plan", body: body, submit: "Save",
      onSubmit: function (v) {
        let links = store.all("links");
        const est = PL.setEstimate(links, taskId, v.estMin, {});
        if (!est.ok) return { ok: false, errors: { estMin: est.error } };
        links = est.links;
        const r = PL.setLink(links, taskId, v.nodeId || "", { nodes: store.all("nodes") });
        if (!r.ok) return { ok: false, errors: { nodeId: r.error } };
        if (!store.replace("links", r.links)) return { ok: false, message: store.error() };
        A.say(v.nodeId ? "Linked" : "Unlinked");
        return { ok: true };
      }
    });
  };

  // The plan's own settings: where the roadmap starts and how revenue is measured. (The planner's hours are in Calendar; the vision is on the Vision board.)
  A.openSettingsSheet = function () {
    const s = store.settings(), y = new Date().getFullYear();
    const years = []; for (let i = y - 2; i <= y + 3; i++) years.push([String(i), String(i)]);
    const body = '<p class="sp-dim">Your vision is on the Vision board at the top of this page.</p>' +
      A.fSelect("startYear", "Year 1 of the roadmap", years, String(s.startYear), { hint: "The yearly objectives show this year and the next two." }) +
      A.fSelect("revenueMetric", "How revenue is measured", [["sales", "Monthly sales revenue (default)"], ["mrr", "MRR (monthly recurring revenue)"]], s.revenueMetric, { hint: "Sales revenue adds months up. MRR is a snapshot, so a quarter or year shows its latest month. Only choose MRR if your business has subscriptions." });
    A.openSheet({
      title: "Plan settings", body: body, submit: "Save",
      onSubmit: function (v) {
        if (!store.setSettings({ startYear: Number(v.startYear), revenueMetric: v.revenueMetric })) return { ok: false, message: store.error() };
        A.say("Saved");
        return { ok: true };
      }
    });
  };
  A.acts["plan-settings"] = function () { A.openSettingsSheet(); };
  A.acts["link-task"] = function (el) { A.openTaskLinkSheet(el.getAttribute("data-id")); };

  /* ---------------- clicks ---------------- */

  A.acts["sec-toggle"] = function (el) {
    const id = el.getAttribute("data-id"), open = el.getAttribute("aria-expanded") === "true";
    ui.collapsed[id] = open;            // it was open, so it is folded now (and the other way round)
    saveUi();
    const sec = el.closest(".sp-sec"), body = sec && sec.querySelector(".sp-sec-body");
    if (sec && body) { sec.classList.toggle("is-open", !open); body.hidden = open; el.setAttribute("aria-expanded", String(!open)); }
  };
  A.acts["toggle-card"] = function (el) { const id = el.getAttribute("data-id"); state.open[id] = !state.open[id]; A.render(); };
  A.acts["open-node"] = function (el) {
    const n = A.model().node(el.getAttribute("data-id"));
    if (!n) return;
    state.open[n.id] = true;
    if (n.type === "objective") A.go("yearly", { year: n.year });
    else if (n.type === "priority") A.go("quarterly", { year: n.year, quarter: n.quarter });
    else A.go("monthly", { year: n.year, month: n.month });
  };
  A.acts["edit-node"] = function (el) { A.openNodeSheet({ id: el.getAttribute("data-id") }); };
  A.acts["delete-node"] = function (el) { A.deleteNode(el.getAttribute("data-id")); };
  A.acts["link-tasks"] = function (el) { A.openLinkSheet(el.getAttribute("data-id")); };
  A.acts["task-toggle"] = function (el) { A.toggleTask(el.getAttribute("data-id")); };
  A.acts["task-unlink"] = function (el) {
    const id = el.getAttribute("data-id"), t = A.taskById(id), prev = PL.linkOf(store.all("links"), id);
    if (A.linkTask(id, "")) {
      A.notice("Unlinked" + (t ? " “" + t.text + "”" : "") + ". The task is kept.", prev ? "Undo" : "", function () { if (prev && A.linkTask(id, prev.nodeId)) A.render(); });
      A.render();
    }
  };
  A.acts["mark-done"] = function (el) {
    const id = el.getAttribute("data-id"), n = store.get("nodes", id);
    if (!n) return;
    const r = PL.setDoneAt(store.all("nodes"), id, !n.doneAt, { today: store.today() });
    if (!store.replace("nodes", r.nodes)) { A.saveFailed(); return; }
    A.render();
  };
  A.acts["move-node"] = function (el) {
    const next = PL.move(store.all("nodes"), el.getAttribute("data-id"), Number(el.getAttribute("data-dir")), {});
    if (next !== store.all("nodes") && !store.replace("nodes", next)) A.saveFailed();
    A.render();
  };
  A.acts["save-number"] = function (el) {
    const id = el.getAttribute("data-id"), inp = document.querySelector('[data-num-for="' + id + '"]');
    const r = PL.setCurrent(store.all("nodes"), id, inp ? inp.value : "", {});
    if (!r.ok) { A.notice(r.error || "That couldn't be saved.", ""); return; }
    if (!store.replace("nodes", r.nodes)) { A.saveFailed(); return; }
    A.render();
  };
  A.acts["period"] = function (el) { A.openPeriodSheet(el.getAttribute("data-scope"), el.getAttribute("data-key")); };

  function onClick(e) {
    const undo = e.target.closest("[data-sp-undo]");
    if (undo) { const bar = $("spUndo"), fn = bar && bar._fn; if (bar) { bar.classList.add("hidden"); bar._fn = null; } if (fn) fn(); return; }
    const el = e.target.closest("[data-act]");
    if (!el || !$("spView").contains(el)) return;
    if (el.tagName === "INPUT" && el.type === "checkbox") return;          // handled by the change event, so the box and the list agree
    const fn = A.acts[el.getAttribute("data-act")];
    if (fn) fn(el, e);
  }
  function onChange(e) {
    const el = e.target;
    if (el.matches && el.matches('input[type="checkbox"][data-act]')) { const fn = A.acts[el.getAttribute("data-act")]; if (fn) fn(el, e); return; }
    const view = views[state.view];
    if (view && view.change) view.change(el, e);
  }

  /* ---------------- starting up ---------------- */

  function start() {
    if (started) return;
    started = true;
    store.init();
    const today = store.today();
    state.year = Number(today.slice(0, 4)); state.quarter = PL.quarterOfDate(today); state.month = PL.monthOfDate(today);
    const panel = $("panel-goals");
    if (!panel) return;
    const ins = $("spInsightsBtn");
    if (ins) ins.addEventListener("click", function () { A.go(state.view === "insights" ? "goals" : "insights"); });
    $("spView").addEventListener("click", onClick);
    $("spView").addEventListener("change", onChange);
    $("spUndo").addEventListener("click", onClick);
    // the tab row sticks just under the app header, wherever that ends up (it changes with the screen width)
    const setHdr = function () { const h = document.querySelector(".app-header"); if (h) panel.style.setProperty("--sp-hdr", h.offsetHeight + "px"); };
    setHdr(); window.addEventListener("resize", setHdr);
    store.subscribe(function () { A.bump(); A.savedNow(); });
    // A task was ticked, added or moved anywhere (Habits, Calendar, here): the progress shown follows it.
    document.addEventListener("jarvis-tasks-changed", function () {
      A.bump();
      const a = document.activeElement;
      if (a && a.matches && a.matches("textarea, input[type=text], input[type=number]") && $("spView").contains(a)) return;   // don't redraw under what is being typed
      if (shown && !sheet) A.render();
    });
    document.addEventListener("jarvis-habits-day-changed", function () { A.bump(); if (shown && !sheet) A.render(); });
  }

  window.JarvisPlan = {
    onShow: function () {
      start(); shown = true; if (A.weekReconcile) A.weekReconcile();
      // links of tasks that were deleted long ago (30+ days) are dropped; only when the task list has loaded
      const have = A.tasks();
      if (have.length) { const cur = store.all("links"), kept = PL.purgeLinks(cur, have.map(function (t) { return t.id; }), Date.now()); if (kept.length !== cur.length) store.replace("links", kept); }
      A.render();
    },
    onHide: function () { shown = false; },
    go: function (view, extra) { start(); A.go(view, extra); },
    app: A,
    // What Habits needs for the task form and the task rows (it never reads the plan's lists itself).
    choices: function (currentId) {
      start();
      const out = [], nodes = PL.liveNodes(store.all("nodes"));
      [["objective", "Yearly objectives"], ["priority", "Quarterly goals"], ["milestone", "Monthly goals"]].forEach(function (g) {
        nodes.filter(function (n) { return n.type === g[0] && (n.status !== "dropped" || n.id === currentId); })
          .sort(function (a, b) { return (a.year - b.year) || ((a.quarter || 0) - (b.quarter || 0)) || (a.order - b.order); })
          .forEach(function (n) { out.push({ id: n.id, label: n.title + (n.type === "objective" ? " (" + n.year + ")" : n.type === "priority" ? " (Q" + n.quarter + " " + n.year + ")" : " (" + A.monthLabel(n.month) + ")"), group: g[1] }); });
      });
      return out;
    },
    nodeIdOfTask: function (taskId) { start(); const l = PL.linkOf(store.all("links"), taskId); return l && l.nodeId && store.get("nodes", l.nodeId) ? l.nodeId : ""; },
    nodeTitleOfTask: function (taskId) { start(); const l = PL.linkOf(store.all("links"), taskId), n = l && l.nodeId ? store.get("nodes", l.nodeId) : null; return n ? n.title : ""; },
    setTaskLink: function (taskId, nodeId) { start(); const ok = A.linkTask(taskId, nodeId || ""); if (ok) A.bump(); return ok; }
  };
  document.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-open-goals]")) { const b = $("navBtnGoals"); if (b) b.click(); }
  });
  window.JarvisPlanApp = A;
  document.addEventListener("DOMContentLoaded", start);
})();
