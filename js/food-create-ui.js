/* ==========================================================================
   JARVIS — Add Food › Create: type a food, find it as you type, say how much in any unit, add numbers only if you have them.

   • Search while you type (food-search-logic.js): your saved foods, recent foods and recipes, plus a small list of typical foods. Each
     result says where it came from. A saved, recent or recipe result opens the food sheet at "how much" (the same sheet scanned foods
     use). A typical result fills this form with ESTIMATED numbers, marked as such. There is no food database and nothing is looked up
     on the internet: a food that isn't found is typed in.
   • How much: any of g, oz, lb, kg, mL, fl oz, cup, tbsp, tsp, L, serving, piece, slice. The nutrition below is for that amount. The amount
     is kept as a label (serving and weight or volume), so other amounts of the same food can be logged later and convert exactly.
   • Nutrition is optional. With none the food is logged as "no nutrition entered" and counts for nothing; nothing is invented.
   • "Save this food for next time" keeps it in your saved foods (Saved tab, Foods library).
   • What you type is kept as a draft (this device only) until you add the food, so a refresh doesn't lose it.

   Storage and totals are in nutrition.js (JarvisNutrition.create); this file only reads the form and calls it.
   ========================================================================== */

(function () {
  "use strict";

  const FIELDS = ["calories", "protein", "carbs", "fat", "fiber", "sodium", "calcium", "iron", "potassium", "vitaminC", "vitaminD"];
  const FIELD_IDS = { calories: "foodCalories", protein: "foodProtein", carbs: "foodCarbs", fat: "foodFat", fiber: "foodFiber", sodium: "foodSodium", calcium: "foodCalcium", iron: "foodIron", potassium: "foodPotassium", vitaminC: "foodVitaminC", vitaminD: "foodVitaminD" };
  const COUNT_UNITS = { serving: ["serving", "servings"], piece: ["piece", "pieces"], slice: ["slice", "slices"] };

  const st = { results: [], active: -1, estimated: false, editing: null, origServing: "", draftTimer: null, restoring: false, typical: null };

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(String(s === undefined || s === null ? "" : s)); }
  function NU() { return window.JarvisNutrition && window.JarvisNutrition.create; }
  function FA() { return window.JarvisFoodAmount; }
  function round(n, p) { const f = Math.pow(10, p); return Math.round(n * f) / f; }
  function show(n) { return String(round(n, 2)); }

  /* ---------------- the amount: any unit ---------------- */

  function unitInfo(u) {
    const fa = FA();
    if (COUNT_UNITS[u]) return { kind: "count", id: u };
    const x = fa && fa.UNITS[u];
    return x ? { kind: x.kind, id: u, per: x.per, label: x.label } : null;
  }

  // "1.5", "1 1/2", "1/2", "½", or with a unit typed in the box ("2 tbsp") -> { value, unit } | { error } | null (empty)
  function readAmount() {
    const text = $("foodAmount").value.trim();
    if (!text) return null;
    const fa = FA(), sel = $("foodUnit").value;
    if (/^\s*0*[.,]?0*\s*$/.test(text)) return { error: "The amount has to be more than 0." };
    // "2 slices", "1 piece": count words the amount box understands too
    const cw = /^\s*(.+?)\s*(pieces?|slices?)\s*$/i.exec(text);
    if (cw) {
      const n = fa.parseEntry(cw[1], "serving");
      if (!n || n.error || n.unit !== "serving") return { error: "Enter an amount like 150, 1 1/2 or 0.5." };
      if (!(n.value > 0)) return { error: "The amount has to be more than 0." };
      return { value: n.value, unit: /^piece/i.test(cw[2]) ? "piece" : "slice", typedUnit: true };
    }
    const e = fa.parseEntry(text, "serving");
    if (!e || e.error) return { error: "Enter an amount like 150, 1 1/2 or 0.5." };
    if (!(e.value > 0)) return { error: "The amount has to be more than 0." };
    if (e.value > 100000) return { error: "That amount is too large. Check it." };
    // a unit typed in the box wins ("2 tbsp"); a plain number takes the unit chosen beside it
    if (e.unit !== "serving" || /serv|portion|svg/i.test(text)) return { value: e.value, unit: e.unit, typedUnit: true };
    return { value: e.value, unit: sel };
  }

  function countWord(u, v) { return COUNT_UNITS[u][v === 1 ? 0 : 1]; }

  // The amount as words and as a label baseline: { serving: "6 oz (170 g)", size: { value, unit } | undefined }
  function amountLabel(a) {
    const fa = FA();
    if (!a) return { serving: "1 serving" };
    const info = unitInfo(a.unit);
    if (!info) return { serving: "1 serving" };
    if (info.kind === "count") return { serving: show(a.value) + " " + countWord(a.unit, a.value) };
    const base = info.kind === "mass" ? a.value * info.per : a.value * info.per;           // grams or millilitres
    const baseUnit = info.kind === "mass" ? "g" : "ml";
    const shownBase = base >= 100 ? Math.round(base) : round(base, 1);              // a label's own style: "355 mL", "29.6 mL", "170 g"
    const baseText = String(shownBase) + " " + (baseUnit === "g" ? "g" : "mL");
    const own = show(a.value) + " " + info.label;
    const text = (a.unit === "g" || a.unit === "ml") ? own : own + " (" + baseText + ")";
    return { serving: text.slice(0, 60), size: { value: round(base, 3), unit: baseUnit } };
  }

  /* ---------------- searching while typing ---------------- */

  function sources() {
    const src = NU() ? NU().sources() : { saved: [], recent: [], recipes: [] };
    src.typical = window.JarvisMealPrepFoods ? window.JarvisMealPrepFoods.FOODS : [];
    return src;
  }

  function setExpanded(on) { const i = $("foodName"); if (i) i.setAttribute("aria-expanded", on ? "true" : "false"); }

  function closeList() {
    const ul = $("foodSuggest");
    if (ul) { ul.classList.add("hidden"); ul.innerHTML = ""; }
    st.results = []; st.active = -1;
    setExpanded(false);
    const i = $("foodName"); if (i) i.removeAttribute("aria-activedescendant");
  }

  function renderList() {
    const ul = $("foodSuggest");
    if (!ul) return;
    ul.innerHTML = st.results.map(function (r, i) {
      return '<li role="option" id="foodSug' + i + '" class="fc-opt fc-' + r.kind + (i === st.active ? " is-active" : "") + '" aria-selected="' + (i === st.active) + '" data-i="' + i + '">' +
        '<span class="fc-opt-name">' + esc(r.name) + '</span><span class="fc-opt-meta">' + esc(r.meta) + '</span></li>';
    }).join("");
    ul.classList.toggle("hidden", !st.results.length);
    setExpanded(st.results.length > 0);
    const input = $("foodName");
    if (st.active >= 0) input.setAttribute("aria-activedescendant", "foodSug" + st.active); else input.removeAttribute("aria-activedescendant");
    const act = st.active >= 0 ? $("foodSug" + st.active) : null;
    if (act && act.scrollIntoView) act.scrollIntoView({ block: "nearest" });
  }

  function search() {
    const q = $("foodName").value, hint = $("foodSearchHint"), S = window.JarvisFoodSearch;
    if (!S || !q.trim() || st.editing) { closeList(); if (hint) hint.textContent = st.editing ? "" : "Matches your saved foods, recent foods, recipes and a small list of typical foods appear as you type."; return; }
    st.results = S.search(q, sources());
    st.active = -1;
    renderList();
    if (hint) hint.textContent = st.results.length
      ? st.results.length + " match" + (st.results.length === 1 ? "" : "es") + ". Pick one, or keep typing to add your own."
      : q.trim().length >= 2 ? "Nothing found for “" + q.trim() + "”. Type its details below; add numbers only if you know them." : "";
  }

  function pick(i) {
    const r = st.results[i];
    if (!r) return;
    closeList();
    if (r.kind === "typical") { useTypical(r); return; }
    // your own saved, recent or recipe: the food sheet takes over (how much, which meal, add)
    const source = r.kind;
    if (NU()) { clearAll(false); NU().openFlow(source, r.id); }
  }

  /* ---------------- typical values (estimates) ---------------- */

  function qtyText(a) {
    if (!a) return "";
    const info = unitInfo(a.unit);
    if (!info) return "";
    if (info.kind === "count") return a.unit === "serving" ? "" : show(a.value) + " each";
    if (a.unit === "cup" || a.unit === "tbsp" || a.unit === "tsp" || a.unit === "g" || a.unit === "kg" || a.unit === "oz" || a.unit === "lb") return show(a.value) + " " + a.unit;
    return show(a.value * info.per) + " ml";                                   // mL, L, fl oz as millilitres
  }

  function typicalBox() {
    const name = $("foodName").value.trim(), box = $("foodTypicalBox"), MPF = window.JarvisMealPrepFoods;
    const hit = name && MPF ? MPF.find(name) : null;
    if (box) box.classList.toggle("hidden", !hit || !!st.editing);
    st.typical = hit ? hit.names[0] : null;
  }

  function fillTypical(announce) {
    const MP = window.JarvisMealPrepLogic, note = $("foodTypicalNote");
    const name = $("foodName").value.trim();
    if (!MP || !name) return false;
    const a = readAmount();
    if (!a) { note.textContent = "Enter how much first, then fill in typical values for that amount."; $("foodAmount").focus(); return false; }
    if (a.error) { note.textContent = a.error; return false; }
    const q = qtyText(a);
    if (!q) { note.textContent = "Typical values need a weight, a cup or spoon, or a piece, not “servings”. Change the unit."; return false; }
    const e = MP.estimate(name, q, "");
    if (e.error) { note.textContent = e.error; return false; }
    $("foodCalories").value = e.calories; $("foodProtein").value = e.protein; $("foodCarbs").value = e.carbs; $("foodFat").value = e.fat;
    $("foodFiber").value = "";
    st.estimated = true;
    note.textContent = "Estimated for " + e.food + " (" + e.state + ", about " + e.grams + " g): typical values from a general list, not from a label. Change any number to use your own." + (e.note ? " " + e.note + "." : "");
    if (announce) core().showToast("Typical values filled in (estimated).");
    scheduleDraft();
    return true;
  }

  function useTypical(r) {
    const MPF = window.JarvisMealPrepFoods, food = MPF && MPF.byId(r.id);
    $("foodName").value = r.name;
    if (!$("foodAmount").value.trim()) { $("foodAmount").value = "100"; $("foodUnit").value = "g"; }
    typicalBox();
    const ok = fillTypical(false);
    $("foodSearchHint").textContent = ok ? "Typical values for " + r.name + " filled in below, marked estimated. Set the amount and tap “Fill in typical values” again to refresh them." : "";
    if (!ok && food) $("foodSearchHint").textContent = "Pick the amount and unit, then fill in typical values.";
    $("foodAmount").focus();
  }

  /* ---------------- reading and filling the form ---------------- */

  function readValues(problems) {
    const values = {}, bad = [];
    FIELDS.forEach(function (f) {
      const el = $(FIELD_IDS[f]);
      if (!el) return;
      const t = String(el.value).trim().replace(",", ".");
      if (t === "") return;
      const n = Number(t);
      if (!isFinite(n) || n < 0) { bad.push(f); return; }
      values[f] = n;
    });
    if (bad.length && problems) problems.push("Check the numbers: " + bad.map(function (f) { return $(FIELD_IDS[f]).previousElementSibling ? $(FIELD_IDS[f]).previousElementSibling.textContent : f; }).join(", ") + " must be zero or more.");
    return values;
  }

  function problem(text, focusId) {
    const p = $("foodFormProblem");
    if (p) p.textContent = text || "";
    if (text && focusId && $(focusId)) $(focusId).focus();
  }

  function clearAll(keepDraft) {
    ["foodName", "foodAmount"].concat(FIELDS.map(function (f) { return FIELD_IDS[f]; })).forEach(function (id) { const el = $(id); if (el) el.value = ""; });
    if ($("foodUnit")) $("foodUnit").value = "serving";
    if ($("foodIsFruitVeg")) $("foodIsFruitVeg").checked = false;
    if ($("foodSaveForLater")) { $("foodSaveForLater").checked = true; const row = $("foodSaveForLater").closest(".fc-save"); if (row) row.classList.remove("hidden"); }
    st.estimated = false; st.editing = null; st.origServing = ""; st.typical = null;
    if ($("foodTypicalBox")) $("foodTypicalBox").classList.add("hidden");
    if ($("foodTypicalNote")) $("foodTypicalNote").textContent = "";
    problem("");
    closeList();
    draftNote(false);
    if (!keepDraft && window.JarvisFoodDrafts) window.JarvisFoodDrafts.clear("create");
  }

  function submit() {
    const nu = NU(), fa = FA();
    if (!nu || !fa) { problem("Adding foods isn't ready. Reload the app and try again."); return; }
    const name = $("foodName").value.trim();
    if (!name) { problem("Give the food a name.", "foodName"); return; }
    const a = readAmount();
    if (a && a.error) { problem(a.error, "foodAmount"); return; }
    const issues = [], values = readValues(issues);
    if (issues.length) { problem(issues[0]); return; }
    let amount = a, label = amountLabel(a), serving = label.serving;
    if (st.editing && st.origServing && !$("foodAmount").value.trim()) serving = st.origServing;       // untouched: keep the serving text the line had
    const spec = {
      name: name, meal: $("foodFormMealSelect").value, serving: serving, label: { serving: serving, size: label.size }, values: values,
      isFruitVeg: $("foodIsFruitVeg").checked, estimated: st.estimated && Object.keys(values).length > 0,
      save: !st.editing && $("foodSaveForLater").checked, edit: st.editing
    };
    if (!spec.label.size) delete spec.label.size;
    const r = nu.create(spec);
    if (!r.ok) { problem(r.error); return; }
    problem("");
    let msg = r.message;
    if (r.saved) msg += r.saved.created ? " Saved for next time." : r.saved.updated ? " Updated in your saved foods." : " Already in your saved foods.";
    if (!Object.keys(values).length) msg += " No nutrition entered.";
    core().showToast(msg);
    if (window.JarvisFoodDrafts) window.JarvisFoodDrafts.clear("create");
    if (window.JarvisNutrition && window.JarvisNutrition.closeAddFood) window.JarvisNutrition.closeAddFood();
    else core().closeModal("addFoodModal");
  }

  // The form for a line already in the log (its ⋮ menu › Edit).
  function beginEdit(item, meal, id) {
    clearAll(true);
    st.editing = { meal: meal, id: id };
    $("foodName").value = item.name;
    $("foodFormMealSelect").value = meal;
    $("foodIsFruitVeg").checked = !!item.isFruitVeg;
    FIELDS.forEach(function (f) {                           // the line's own numbers (a line with no nutrition has none to show)
      const el = $(FIELD_IDS[f]);
      if (!el) return;
      const v = item[f];
      el.value = item.noNutrition || v === undefined ? "" : v;
    });
    const fa = FA(), text = String(item.serving || "");
    const e = fa.parseEntry(text, null);
    const m = /^\s*(\d*\.?\d+)\s*(pieces?|slices?|servings?)\s*$/i.exec(text);
    if (e && !e.error && !e.typed && fa.UNITS[e.unit] && e.unit !== "serving") { $("foodAmount").value = show(e.value); $("foodUnit").value = e.unit; }
    else if (m) { $("foodAmount").value = m[1]; $("foodUnit").value = /^piece/i.test(m[2]) ? "piece" : /^slice/i.test(m[2]) ? "slice" : "serving"; }
    else st.origServing = text;                             // something like "1.5x 2/3 cup (55g)": kept as it was unless you give a new amount
    st.estimated = !!item.estimated;
    const row = $("foodSaveForLater").closest(".fc-save"); if (row) row.classList.add("hidden");
    $("foodSearchHint").textContent = "";
    closeList(); typicalBox();
  }

  // "Use Saved Nutrients" next to the name: the saved food's own amount and numbers.
  function useSaved(food) {
    const fa = FA(), vals = fa.valuesOf(food), serv = (food.label && food.label.serving) || food.serving || "";
    const e = serv ? fa.parseEntry(serv, null) : null;
    const m = /^\s*(\d*\.?\d+)\s*(pieces?|slices?|servings?)\s*$/i.exec(serv);
    if (e && !e.error && fa.UNITS[e.unit] && e.unit !== "serving" && !$("foodAmount").value.trim()) { $("foodAmount").value = show(e.value); $("foodUnit").value = e.unit; }
    else if (m && !$("foodAmount").value.trim()) { $("foodAmount").value = m[1]; $("foodUnit").value = /^piece/i.test(m[2]) ? "piece" : /^slice/i.test(m[2]) ? "slice" : "serving"; }
    if (!food.noNutrition) FIELDS.forEach(function (f) { if (vals[f] !== undefined && $(FIELD_IDS[f])) $(FIELD_IDS[f]).value = vals[f]; });
    st.estimated = !!food.estimated;
    scheduleDraft();
  }

  /* ---------------- keeping a draft ---------------- */

  function snapshot() {
    const d = { name: $("foodName").value, meal: $("foodFormMealSelect").value, amount: $("foodAmount").value, unit: $("foodUnit").value, fruitVeg: $("foodIsFruitVeg").checked, save: $("foodSaveForLater").checked, estimated: st.estimated, values: {} };
    FIELDS.forEach(function (f) { if ($(FIELD_IDS[f]) && $(FIELD_IDS[f]).value !== "") d.values[f] = $(FIELD_IDS[f]).value; });
    return d;
  }
  function isEmpty(d) { return !d.name.trim() && !String(d.amount).trim() && !Object.keys(d.values).length; }
  function scheduleDraft() {
    if (st.restoring || st.editing || !window.JarvisFoodDrafts) return;
    window.clearTimeout(st.draftTimer);
    st.draftTimer = window.setTimeout(function () {
      const d = snapshot();
      if (isEmpty(d)) window.JarvisFoodDrafts.clear("create"); else window.JarvisFoodDrafts.save("create", d);
    }, 250);
  }
  function draftNote(on) { const n = $("foodDraftNote"); if (n) n.classList.toggle("hidden", !on); }

  // Puts a saved draft back, when the form is empty and not editing a log line.
  function restore() {
    const D = window.JarvisFoodDrafts, d = D && D.load("create");
    if (!d || st.editing) return false;
    const cur = snapshot();
    if (!isEmpty(cur)) return false;
    st.restoring = true;
    $("foodName").value = String(d.name || "").slice(0, 80);
    $("foodAmount").value = String(d.amount || "");
    if (d.unit && $("foodUnit").querySelector('option[value="' + d.unit + '"]')) $("foodUnit").value = d.unit;
    if (d.meal && $("foodFormMealSelect").querySelector('option[value="' + d.meal + '"]')) $("foodFormMealSelect").value = d.meal;
    FIELDS.forEach(function (f) { if ($(FIELD_IDS[f]) && d.values && d.values[f] !== undefined) $(FIELD_IDS[f]).value = d.values[f]; });
    $("foodIsFruitVeg").checked = !!d.fruitVeg;
    $("foodSaveForLater").checked = d.save !== false;
    st.estimated = !!d.estimated;
    st.restoring = false;
    typicalBox();
    draftNote(true);
    return true;
  }

  /* ---------------- the footer under the scrolling part of the sheet ---------------- */

  // Create shows Add to Log; the Recipe tab shows its Save buttons while a recipe is open for editing; the other tabs show nothing.
  function syncFooter() {
    const f = $("addFoodFooter"), c = $("addFoodFooterCreate"), r = $("addFoodFooterRecipe");
    if (!f || !c || !r) return;
    const create = !!$("addFoodPanelCreate") && !$("addFoodPanelCreate").classList.contains("hidden");
    const recipe = !!$("addFoodPanelRecipe") && !$("addFoodPanelRecipe").classList.contains("hidden") && !!$("riEditor") && !$("riEditor").classList.contains("hidden");
    c.classList.toggle("hidden", !create);
    r.classList.toggle("hidden", !recipe);
    f.classList.toggle("hidden", !(create || recipe));
  }

  /* ---------------- wiring ---------------- */

  function init() {
    const input = $("foodName"), list = $("foodSuggest"), form = $("foodForm");
    if (!input || !list || !form) return;
    input.addEventListener("input", function () { search(); typicalBox(); scheduleDraft(); });
    input.addEventListener("focus", function () { if (input.value.trim() && !st.results.length) search(); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (!st.results.length) { search(); if (!st.results.length) return; }
        e.preventDefault();
        const n = st.results.length;
        st.active = e.key === "ArrowDown" ? (st.active + 1) % n : (st.active - 1 + n) % n;
        renderList();
      } else if (e.key === "Enter" && st.active >= 0 && st.results.length) { e.preventDefault(); pick(st.active); }
      else if (e.key === "Escape" && st.results.length) { e.preventDefault(); e.stopPropagation(); closeList(); }
    });
    // pointerdown (not click) so the list is still there when the input loses focus
    list.addEventListener("pointerdown", function (e) { const li = e.target.closest(".fc-opt"); if (li) { e.preventDefault(); pick(Number(li.getAttribute("data-i"))); } });
    list.addEventListener("click", function (e) { const li = e.target.closest(".fc-opt"); if (li) pick(Number(li.getAttribute("data-i"))); });
    document.addEventListener("click", function (e) { if (!e.target.closest(".fc-search")) closeList(); });
    form.addEventListener("input", function (e) {
      const id = e.target && e.target.id;
      if (id && FIELDS.some(function (f) { return FIELD_IDS[f] === id; })) { st.estimated = false; const n = $("foodTypicalNote"); if (n && /^Estimated for/.test(n.textContent)) n.textContent = "Using your own numbers now."; }
      if (id === "foodAmount" || id === "foodUnit") { const n = $("foodTypicalNote"); if (n && st.estimated) n.textContent = "The amount changed. Tap “Fill in typical values” again to refresh the estimate."; }
      scheduleDraft();
    });
    form.addEventListener("change", scheduleDraft);
    $("foodTypicalBtn").addEventListener("click", function () { fillTypical(true); });
    const clr = $("foodDraftClear"); if (clr) clr.addEventListener("click", function () { clearAll(false); $("foodName").focus(); });
    // when the Create tab is shown, put a draft back
    const panel = $("addFoodPanelCreate");
    if (panel && window.MutationObserver) {
      new MutationObserver(function () { if (!panel.classList.contains("hidden")) restore(); syncFooter(); }).observe(panel, { attributes: true, attributeFilter: ["class"] });
      ["addFoodPanelRecipe", "riEditor"].forEach(function (id) { const el = $(id); if (el) new MutationObserver(syncFooter).observe(el, { attributes: true, attributeFilter: ["class"] }); });
    }
    syncFooter();
    // a field you are typing in stays above the Add button and the keyboard
    form.addEventListener("focusin", function (e) {
      const el = e.target;
      if (!el || !el.scrollIntoView || !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      window.setTimeout(function () { try { el.scrollIntoView({ block: "center", behavior: "auto" }); } catch (x) { /* an older browser */ } }, 120);
    });
  }

  window.JarvisFoodCreate = { init: init, submit: submit, reset: function () { clearAll(true); }, beginEdit: beginEdit, useSaved: useSaved, restore: restore, syncFooter: syncFooter, search: search, readAmount: readAmount, amountLabel: amountLabel };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
