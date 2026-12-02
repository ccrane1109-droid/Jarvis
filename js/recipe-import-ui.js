/* ==========================================================================
   JARVIS — Add Food › Recipe: paste a whole recipe, check it, save it.

   1. Paste the recipe (ChatGPT, a website, anywhere) into the big box and tap Read recipe.
   2. recipe-import-logic.js finds the name, servings, times, ingredients (amount, unit, name, note), the steps and any notes.
   3. You see an EDITABLE list before anything is saved. Missing or unclear amounts are flagged on the row ("No amount", "to taste",
      "1 can: how big?", a range, a pinch…), the servings in the batch is yours to set (it is never guessed), and each ingredient shows
      the typical-values estimate it would get (or says there is none).
   4. Save recipe: it goes into your recipes (jarvisNutritionRecipes) like any other. Save and add to meal prep opens the meal prep
      planner on it; Save and add to grocery list puts its ingredients (for the servings you choose) on the grocery list.

   Your recipes are listed below with Log, Edit, Duplicate, Meal prep, Grocery list and Delete. Edit opens the same editable list.
   What you are typing is kept as a draft on this device until you save or clear it, so a refresh doesn't lose it.
   Storage is nutrition.js (JarvisNutrition.recipes) and groceries.js (JarvisGroceries.api.addRecipe); nothing is stored here.
   ========================================================================== */

(function () {
  "use strict";

  const RI = function () { return window.JarvisRecipeImport; };
  const st = { rows: [], name: "", servings: null, steps: "", prepMin: "", cookMin: "", notes: [], editId: null, orig: null, open: false, draftTimer: null, uid: 0, text: "" };

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(String(s === undefined || s === null ? "" : s)); }
  function NU() { return window.JarvisNutrition; }
  function MP() { return window.JarvisMealPrepLogic; }
  function r1(n) { return Math.round(n * 10) / 10; }
  function say(text) { try { core().showToast(text); } catch (e) { /* nothing to tell */ } }
  function status(text, isError) { const el = $("riStatus"); if (el) { el.textContent = text || ""; el.classList.toggle("ri-bad", !!isError); } }

  /* ---------------- the rows ---------------- */

  function rowFrom(ing, carry) {
    const row = { uid: ++st.uid, quantity: ing.quantity || "", name: ing.name || "", note: ing.note || "", optional: !!ing.optional, range: ing.range || null, vague: ing.vague || "", toTaste: !!ing.toTaste, group: ing.group || "", carry: carry || null, nutrition: null };
    row.flags = RI().analyzeRow(row);
    return row;
  }
  function blankRow() { return rowFrom({ quantity: "", name: "", note: "" }, null); }
  function carryUnchanged(row) { return !!row.carry && row.name === row.carry.name && row.quantity === row.carry.quantity; }

  // "1 can (15 oz)" is 15 oz of food, "2 cans (400 g)" is 800 g: the size in brackets is what the estimate works from.
  function estimateQty(row) {
    const q = RI().readQuantity(row.quantity);
    if (q && q.size && q.amount > 0) return String(Math.round(q.amount * q.size.amount * 100) / 100) + " " + q.size.unit;
    return row.quantity;
  }

  // What an ingredient would get for nutrition: your own numbers, the saved ones of an unchanged saved recipe, a typical-values estimate, or nothing.
  function nutritionOf(row) {
    if (row.nutrition && Object.keys(row.nutrition).some(function (k) { return Number(row.nutrition[k]) > 0; })) return { source: "yours", calories: Number(row.nutrition.calories) || 0, protein: Number(row.nutrition.protein) || 0, carbs: Number(row.nutrition.carbs) || 0, fat: Number(row.nutrition.fat) || 0, fiber: 0 };
    if (carryUnchanged(row)) { const c = row.carry; if ((c.calories || c.protein || c.carbs || c.fat)) return { source: c.est ? "estimated" : "saved", calories: c.calories || 0, protein: c.protein || 0, carbs: c.carbs || 0, fat: c.fat || 0, fiber: c.fiber || 0, state: c.state }; }
    if (!String(row.name).trim() || !String(row.quantity).trim() || !MP()) return { source: "none", reason: !String(row.quantity).trim() ? "No amount, so no numbers can be worked out." : "" };
    const e = MP().estimate(row.name, estimateQty(row), "");
    if (e.error) return { source: "none", reason: e.error };
    return { source: "estimated", calories: e.calories, protein: e.protein, carbs: e.carbs, fat: e.fat, fiber: 0, state: e.state, note: e.note };
  }

  /* ---------------- drawing the editor ---------------- */

  function flagsHtml(row) {
    const list = row.flags || [];
    if (!list.length) return "";
    return '<ul class="ri-flags" aria-label="Check this ingredient">' + list.map(function (f) {
      return '<li class="ri-flag ri-' + f.level + '"><span class="ri-flag-tag">' + (f.level === "warn" ? "Check" : "Note") + '</span> ' + esc(f.text) + '</li>';
    }).join("") + '</ul>';
  }

  function nutLine(row) {
    const n = nutritionOf(row);
    if (n.source === "none") return '<p class="ri-nut ri-nut-none">No numbers yet' + (n.reason ? ': ' + esc(n.reason.replace(/\.$/, "")) : "") + '. It is left empty, not guessed.</p>';
    const tag = n.source === "estimated" ? "estimated, typical values" : n.source === "yours" ? "your numbers" : "kept from the saved recipe";
    return '<p class="ri-nut">' + Math.round(n.calories) + ' cal · P ' + r1(n.protein) + ' g · C ' + r1(n.carbs) + ' g · F ' + r1(n.fat) + ' g <span class="ri-nut-tag">' + tag + '</span></p>';
  }

  function rowHtml(row, i) {
    const n = st.rows.length, num = i + 1;
    const flagged = (row.flags || []).some(function (f) { return f.level === "warn"; });
    const typed = row.nutrition || {};
    return '<li class="ri-row' + (flagged ? " is-flagged" : "") + '" data-i="' + i + '">' +
      '<div class="ri-row-head"><span class="ri-row-n">Ingredient ' + num + (row.group ? ' <span class="ri-group">· ' + esc(row.group) + '</span>' : "") + '</span>' +
        '<span class="ri-row-tools"><button type="button" class="btn-icon" data-ri="up" aria-label="Move ingredient ' + num + ' up"' + (i === 0 ? " disabled" : "") + '>&uarr;</button>' +
        '<button type="button" class="btn-icon" data-ri="down" aria-label="Move ingredient ' + num + ' down"' + (i === n - 1 ? " disabled" : "") + '>&darr;</button>' +
        '<button type="button" class="btn-icon danger" data-ri="remove" aria-label="Remove ingredient ' + num + '">&times;</button></span></div>' +
      '<div class="ri-fields"><div class="ri-f ri-f-qty"><label for="riQ' + row.uid + '">Amount</label><input type="text" id="riQ' + row.uid + '" class="ri-q" data-uid="' + row.uid + '" value="' + esc(row.quantity) + '" placeholder="e.g. 1 1/2 lb" autocomplete="off" autocapitalize="off" maxlength="40"></div>' +
      '<div class="ri-f ri-f-name"><label for="riN' + row.uid + '">Ingredient</label><input type="text" id="riN' + row.uid + '" class="ri-n" data-uid="' + row.uid + '" value="' + esc(row.name) + '" placeholder="e.g. chicken breast" autocomplete="off" maxlength="80"></div></div>' +
      '<div class="ri-f"><label for="riO' + row.uid + '">Note <span class="ri-opt">optional</span></label><input type="text" id="riO' + row.uid + '" class="ri-o" data-uid="' + row.uid + '" value="' + esc(row.note) + '" placeholder="e.g. chopped, drained" autocomplete="off" maxlength="80"></div>' +
      '<div class="ri-flagbox" data-uid="' + row.uid + '">' + flagsHtml(row) + '</div>' +
      '<div class="ri-nutbox" data-uid="' + row.uid + '">' + nutLine(row) + '</div>' +
      '<details class="ri-own"><summary>Type its numbers <span class="ri-opt">optional</span></summary><div class="ri-own-grid">' +
        ['calories:Calories', 'protein:Protein g', 'carbs:Carbs g', 'fat:Fat g'].map(function (p) { const k = p.split(":")[0], l = p.split(":")[1]; return '<div class="ri-f"><label for="riX' + k + row.uid + '">' + l + '</label><input type="number" min="0" step="any" inputmode="decimal" id="riX' + k + row.uid + '" class="ri-x" data-k="' + k + '" data-uid="' + row.uid + '" value="' + esc(typed[k] === undefined ? "" : typed[k]) + '"></div>'; }).join("") +
        '<p class="field-hint ri-own-hint">For the whole amount in this row. They replace the estimate.</p></div></details>' +
    '</li>';
  }

  function summaryText() {
    const rows = st.rows.filter(function (r) { return String(r.name).trim(); });
    const sv = Number(st.servings);
    let counted = 0, est = 0, missing = 0, cal = 0, p = 0, c = 0, f = 0;
    rows.forEach(function (r) {
      const n = nutritionOf(r);
      if (n.source === "none") { missing++; return; }
      counted++; if (n.source === "estimated") est++;
      cal += n.calories; p += n.protein; c += n.carbs; f += n.fat;
    });
    const flagged = rows.filter(function (r) { return (r.flags || []).some(function (x) { return x.level === "warn"; }); }).length;
    let html = '<p><strong>' + rows.length + ' ingredient' + (rows.length === 1 ? "" : "s") + '</strong>' + (flagged ? ' · <span class="ri-warn">' + flagged + ' need a look</span>' : ' · nothing to check') + '</p>';
    if (!counted) html += '<p class="ri-sub">No nutrition yet. Ingredients with a weight (g, oz, lb), a cup or a spoon and a food on the typical list get an estimate. You can also type numbers on any row.</p>';
    else if (sv >= 1) html += '<p class="ri-sub">' + (missing ? '<strong>At least ' : 'About <strong>') + Math.round(cal / sv) + ' cal</strong> per serving · P ' + r1(p / sv) + ' g · C ' + r1(c / sv) + ' g · F ' + r1(f / sv) + ' g' +
      (missing ? '. Only ' + counted + ' of ' + rows.length + ' ingredients have numbers' + (est ? ' (' + est + ' estimated)' : '') + ', so the real figure is higher.' : ' (all ' + counted + ' ingredients' + (est ? ', ' + est + ' estimated' : '') + ').') + ' Estimates are typical values, not from a label.</p>';
    else html += '<p class="ri-sub">Choose the servings to see the numbers for one serving.</p>';
    return html;
  }

  function servingsFlag() {
    const sv = Number(st.servings);
    if (sv >= 1) return "";
    return st.parsedNote || "Choose how many servings this batch makes.";
  }

  function canSave() {
    const names = st.rows.filter(function (r) { return String(r.name).trim(); });
    if (!String(st.name).trim()) return { ok: false, why: "Give the recipe a name." };
    if (!(Number(st.servings) >= 1)) return { ok: false, why: "Choose how many servings this batch makes." };
    if (!names.length) return { ok: false, why: "Add at least one ingredient." };
    const nameless = st.rows.filter(function (r) { return !String(r.name).trim() && (String(r.quantity).trim() || String(r.note).trim()); });
    if (nameless.length) return { ok: false, why: nameless.length + " row" + (nameless.length === 1 ? " has" : "s have") + " an amount but no ingredient name." };
    return { ok: true, why: "" };
  }

  function footerHtml() {
    return '<p class="ri-foot-note" id="riFootNote" role="status"></p>' +
      '<button type="button" class="btn btn-primary ri-foot-main" id="riSave" data-ri="save">' + (st.editId ? "Save changes" : "Save recipe") + '</button>' +
      '<button type="button" class="btn btn-secondary ri-foot-2" id="riSavePrep" data-ri="save-prep">Save + meal prep</button>' +
      '<button type="button" class="btn btn-secondary ri-foot-2" id="riSaveShop" data-ri="save-shop">Save + groceries</button>' +
      '<button type="button" class="btn btn-secondary ri-foot-2" id="riCancel" data-ri="cancel">Cancel</button>';
  }

  function refreshSave() {
    const c = canSave(), note = $("riFootNote");
    ["riSave", "riSavePrep", "riSaveShop"].forEach(function (id) { const b = $(id); if (b) b.disabled = !c.ok; });
    if (note) note.textContent = c.ok ? "" : c.why;
    const sf = $("riServFlag");
    if (sf) { const t = servingsFlag(); sf.textContent = t; sf.classList.toggle("hidden", !t); }
    const sum = $("riSummary"); if (sum) sum.innerHTML = summaryText();
  }

  function renderEditor(focusSel) {
    const box = $("riEditor");
    if (!box) return;
    box.classList.toggle("hidden", !st.open);
    const foot = $("addFoodFooterRecipe");
    if (foot) foot.innerHTML = st.open ? footerHtml() : "";
    if (!st.open) { if (window.JarvisFoodCreate) window.JarvisFoodCreate.syncFooter(); return; }
    box.innerHTML =
      '<h3 class="checklist-title" id="riEditorH">' + (st.editId ? "Edit recipe" : "Check the recipe") + '</h3>' +
      '<p class="field-hint ri-lead">Fix anything that was read wrongly. Rows marked <strong>Check</strong> have a missing or unclear amount. Nothing is saved until you tap Save.</p>' +
      '<div class="form-row"><label for="riName">Recipe name</label><input type="text" id="riName" maxlength="70" autocomplete="off" value="' + esc(st.name) + '" placeholder="e.g. Garlic chicken and rice"></div>' +
      '<div class="form-row ri-servings"><label for="riServings" id="riServL">Servings in this batch</label>' +
        '<div class="ri-stepper"><button type="button" class="btn btn-secondary ri-step" data-ri="serv-dec" aria-label="One fewer serving">&minus;</button>' +
        '<input type="number" id="riServings" min="1" max="100" step="1" inputmode="numeric" value="' + esc(st.servings === null ? "" : st.servings) + '" placeholder="?" aria-describedby="riServFlag">' +
        '<button type="button" class="btn btn-secondary ri-step" data-ri="serv-inc" aria-label="One more serving">+</button></div>' +
        '<p class="ri-flag ri-warn-line hidden" id="riServFlag" role="status"></p></div>' +
      '<div class="form-row two-col"><div><label for="riPrep">Prep time (min) <span class="ri-opt">optional</span></label><input type="number" id="riPrep" min="0" max="1440" inputmode="numeric" value="' + esc(st.prepMin) + '"></div>' +
        '<div><label for="riCook">Cook time (min) <span class="ri-opt">optional</span></label><input type="number" id="riCook" min="0" max="1440" inputmode="numeric" value="' + esc(st.cookMin) + '"></div></div>' +
      '<h4 class="ri-h4">Ingredients</h4>' +
      '<ul class="ri-rows" id="riRows">' + st.rows.map(rowHtml).join("") + '</ul>' +
      '<button type="button" class="btn btn-secondary ri-add" data-ri="add">+ Add ingredient</button>' +
      '<div class="ri-summary" id="riSummary" role="status" aria-live="polite"></div>' +
      '<div class="form-row"><label for="riSteps">Cooking instructions <span class="ri-opt">one step per line</span></label><textarea id="riSteps" rows="7" spellcheck="true" placeholder="1. Cook the rice…">' + esc(st.steps) + '</textarea></div>' +
      (st.notes.length ? '<details class="collapsible-section ri-notes"><summary>Notes from the pasted text</summary><div class="collapsible-body"><ul>' + st.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join("") + '</ul><p class="field-hint">These are not saved with the recipe. Copy anything you want into the instructions.</p></div></details>' : "");
    refreshSave();
    if (window.JarvisFoodCreate) window.JarvisFoodCreate.syncFooter();
    if (focusSel) { const el = box.querySelector(focusSel); if (el) el.focus(); }
  }

  /* ---------------- reading the pasted text ---------------- */

  function readPasted() {
    const text = $("riText").value;
    if (!RI()) { status("The recipe reader didn't load. Reload the app and try again.", true); return; }
    if (!text.trim()) { status("Paste a recipe into the box first.", true); $("riText").focus(); return; }
    const p = RI().parse(text);
    if (!p.ok) {
      status((p.flags[0] ? p.flags[0].text : "No ingredients were found.") + " You can also use “Type one in”.", true);
      return;
    }
    st.editId = null; st.orig = null; st.text = text;
    st.name = p.name || ""; st.servings = p.servings; st.steps = RI().stepsText(p.steps);
    st.prepMin = p.prepMin || ""; st.cookMin = p.cookMin || ""; st.notes = p.notes.slice(0, 12);
    st.parsedNote = p.servingsRange ? "The text says “" + p.servingsNote + "”. Choose how many servings this batch makes." : "";
    st.rows = p.ingredients.map(function (i) { return rowFrom(i, null); });
    st.open = true;
    renderEditor();
    const warn = st.rows.filter(function (r) { return r.flags.some(function (f) { return f.level === "warn"; }); }).length;
    status("Found " + p.counts.ingredients + " ingredient" + (p.counts.ingredients === 1 ? "" : "s") + (p.counts.steps ? " and " + p.counts.steps + " step" + (p.counts.steps === 1 ? "" : "s") : "") + (warn ? ". " + warn + " need a look." : ". Nothing to check.") + " Review them below, then save.");
    scheduleDraft();
    const ed = $("riEditor"); if (ed && ed.scrollIntoView) ed.scrollIntoView({ block: "start" });
    const h = $("riEditorH"); if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }

  function startManual() {
    st.editId = null; st.orig = null; st.text = $("riText").value;
    st.name = ""; st.servings = null; st.steps = ""; st.prepMin = ""; st.cookMin = ""; st.notes = []; st.parsedNote = "";
    st.rows = [blankRow()];
    st.open = true;
    renderEditor("#riName");
    status("Type the recipe in below.");
  }

  function openEditor(recipe) {
    if (!recipe) return;
    st.editId = recipe.id; st.orig = JSON.parse(JSON.stringify(recipe));
    st.name = recipe.name || ""; st.servings = Math.max(1, Math.round(Number(recipe.servings) || 1));
    st.steps = recipe.instructions || ""; st.prepMin = recipe.prepMin || ""; st.cookMin = recipe.cookMin || ""; st.notes = []; st.parsedNote = "";
    st.rows = (recipe.ingredients || []).map(function (ing) {
      const base = RI().rowFromIngredient(ing), row = rowFrom({ quantity: base.quantity, name: base.name, note: base.note, optional: base.optional }, ing);
      return row;
    });
    if (!st.rows.length) st.rows = [blankRow()];
    st.open = true;
    const tab = $("addFoodTabRecipe"); if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
    renderEditor("#riName");
    status("Editing “" + recipe.name + "”.");
    const ed = $("riEditor"); if (ed && ed.scrollIntoView) ed.scrollIntoView({ block: "start" });
  }

  function closeEditor(clearDraft) {
    st.open = false; st.editId = null; st.orig = null; st.rows = []; st.name = ""; st.servings = null; st.steps = ""; st.notes = [];
    renderEditor();
    if (clearDraft && window.JarvisFoodDrafts) window.JarvisFoodDrafts.clear("recipeImport");
  }

  /* ---------------- saving ---------------- */

  function rowsForSave() {
    return st.rows.filter(function (r) { return String(r.name).trim(); }).map(function (r) {
      const n = nutritionOf(r), o = { name: r.name, quantity: r.quantity, note: r.note, optional: r.optional };
      if (n.source !== "none") o.nutrition = { calories: n.calories, protein: n.protein, carbs: n.carbs, fat: n.fat, fiber: n.fiber, estimated: n.source === "estimated", state: n.state };
      return o;
    });
  }

  // -> the saved recipe, or null (the problem is shown)
  function save() {
    const c = canSave();
    if (!c.ok) { status(c.why, true); refreshSave(); return null; }
    const rows = rowsForSave();
    const r = RI().toRecipe(rows, { name: st.name, servings: st.servings, steps: RI().stepsFromText(st.steps), prepMin: st.prepMin, cookMin: st.cookMin });
    if (!r.ok) { status(r.errors[0], true); return null; }
    const rec = r.recipe;
    // an unchanged ingredient of a saved recipe keeps what it had (its label and amount from a scanned food, its saved numbers)
    const kept = st.rows.filter(function (x) { return String(x.name).trim(); });
    rec.ingredients = rec.ingredients.map(function (ing, i) {
      const src = kept[i];
      if (src && carryUnchanged(src) && src.carry) {
        const k = src.carry, o = Object.assign({}, ing);
        ["label", "amount", "foodId"].forEach(function (f) { if (k[f] !== undefined) o[f] = k[f]; });
        if (k.label && k.amount) { ["calories", "protein", "carbs", "fat", "fiber"].forEach(function (f) { if (k[f] !== undefined) o[f] = k[f]; }); delete o.est; }
        return o;
      }
      return ing;
    });
    let toSave = rec;
    if (st.orig) {                                           // editing: keep everything else the recipe has (categories, favorite, times, storage, picture, portions…)
      toSave = Object.assign({}, st.orig, rec, { id: st.orig.id, createdAt: st.orig.createdAt });
      if (!rec.prepMin) delete toSave.prepMin; if (!rec.cookMin) delete toSave.cookMin;
    }
    const res = NU().recipes.save(toSave);
    if (!res.ok) { status(res.error || "That couldn't be saved.", true); return null; }
    return res.recipe;
  }

  function afterSaved(recipe, action) {
    const was = st.editId;
    closeEditor(true);
    $("riText").value = "";
    renderList();
    status((was ? "Saved changes to “" : "Saved “") + recipe.name + "”.");
    say((was ? "Saved changes to " : "Saved ") + recipe.name + ".");
    if (action === "prep") toMealPrep(recipe);
    else if (action === "shop") toGroceries(recipe);
    else { const row = document.querySelector('#modalRecipesList [data-id="' + recipe.id + '"] [data-ri="edit"]'); if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" }); }
  }

  /* ---------------- meal prep and the grocery list ---------------- */

  function toMealPrep(recipe) {
    const modal = $("addFoodModal");
    if (modal && !modal.classList.contains("hidden")) core().closeModal("addFoodModal");
    const mp = window.JarvisMealPrep;
    if (!mp || !mp.open) { say("Meal prep isn't available right now."); return; }
    mp.open("plan");
    window.setTimeout(function () {
      if (mp.kit && mp.kit.openMealSheet) mp.kit.openMealSheet({ recipeId: recipe.id });
    }, 150);
  }

  function toGroceries(recipe) {
    const A = window.JarvisPlanApp, G = window.JarvisGroceries;
    if (!G || !G.api || !G.api.addRecipe) { say("The grocery list isn't available right now."); return; }
    const per = Math.max(1, Math.round(Number(recipe.servings) || 1));
    if (!A || !A.openSheet) { const r = G.api.addRecipe(recipe, per); say(groceryMessage(r)); return; }
    A.openSheet({
      title: "Add to grocery list",
      body: '<p class="sp-lead">Put the ingredients of <strong>' + esc(recipe.name) + '</strong> on your grocery list. What you already have at home is taken off, and an ingredient already on the list is added to it.</p>' +
        A.fText("servings", "Servings to shop for", per, { type: "number", mode: "numeric", hint: "The recipe makes " + per + ". Use more to cook for more people, or double a batch." }),
      submit: "Add to list", focus: '[name="servings"]',
      onSubmit: function (v) {
        const n = Number(v.servings);
        if (!(n >= 1 && n <= 200)) return { ok: false, errors: { servings: "Enter 1 to 200." } };
        const r = G.api.addRecipe(recipe, n);
        if (!r.ok) return { ok: false, message: r.error };
        say(groceryMessage(r));
        return { ok: true };
      }
    });
  }
  function groceryMessage(r) {
    if (!r || !r.ok) return (r && r.error) || "That couldn't be added.";
    if (!r.added && !r.combined) return "Nothing to add: you already have everything for it.";
    return "Added " + r.added + " ingredient" + (r.added === 1 ? "" : "s") + " to your grocery list" + (r.combined ? " (" + r.combined + " added to items already there)" : "") + (r.have ? "; " + r.have + " you already have" : "") + ".";
  }

  /* ---------------- your recipes ---------------- */

  function perServing(r) {
    const FA = window.JarvisFoodAmount;
    if (!FA) return 0;
    return FA.perPortion(FA.recipeExact(r.ingredients).totals, r.servings).calories || 0;
  }

  // Called by nutrition.js in place of its plain list.
  function renderList(box, list) {
    const el = box || $("modalRecipesList"), recipes = list || (NU() ? NU().recipes.all() : []);
    if (!el) return;
    el.innerHTML = recipes.length ? recipes.map(function (r) {
      const cal = Math.round(perServing(r));
      const meta = (cal ? cal + " cal/serving · " : "") + r.servings + " serving" + (r.servings === 1 ? "" : "s") + " · " + (r.ingredients || []).length + " ingredient" + ((r.ingredients || []).length === 1 ? "" : "s");
      return '<div class="ri-card" data-id="' + esc(r.id) + '">' +
        '<button type="button" class="picker-list-item ri-log" data-source="recipe" data-id="' + esc(r.id) + '" aria-label="' + esc(r.name + " " + meta + ", log a serving") + '"><span class="picker-list-item-title">' + esc(r.name) + '</span> <span class="picker-list-item-meta">' + esc(meta) + '</span></button>' +
        '<div class="ri-card-actions" role="group" aria-label="Actions for ' + esc(r.name) + '">' +
          '<button type="button" class="btn btn-secondary" data-ri="edit" data-id="' + esc(r.id) + '">Edit</button>' +
          '<button type="button" class="btn btn-secondary" data-ri="dup" data-id="' + esc(r.id) + '">Duplicate</button>' +
          '<button type="button" class="btn btn-secondary" data-ri="prep" data-id="' + esc(r.id) + '">Meal prep</button>' +
          '<button type="button" class="btn btn-secondary" data-ri="shop" data-id="' + esc(r.id) + '">Grocery list</button>' +
          '<button type="button" class="btn btn-secondary danger" data-ri="del" data-id="' + esc(r.id) + '">Delete</button>' +
        '</div></div>';
    }).join("") : '<div class="empty-state">No recipes yet. Paste one above, or type one in.</div>';
  }

  function recipeById(id) { return NU().recipes.all().filter(function (r) { return r.id === id; })[0] || null; }

  function duplicate(id) {
    const r = recipeById(id), mp = MP();
    if (!r || !mp) return;
    const copy = mp.duplicateRecipe(r, core().uid("recipe"), Date.now());
    const res = NU().recipes.save(copy);
    if (!res.ok) { say(res.error); return; }
    renderList();
    say("Duplicated as “" + res.recipe.name + "”.");
    const b = document.querySelector('#modalRecipesList [data-id="' + res.recipe.id + '"] [data-ri="edit"]'); if (b) b.focus();
  }

  function remove(id) {
    const r = recipeById(id);
    if (!r) return;
    if (!window.confirm("Delete “" + r.name + "”? Meals already logged keep their numbers.")) return;
    const res = NU().recipes.remove(id);
    if (!res.ok) { say(res.error); return; }
    renderList();
    say("Deleted “" + r.name + "”.");
  }

  /* ---------------- keeping a draft ---------------- */

  function snapshot() {
    return { text: $("riText") ? $("riText").value : "", open: st.open, name: st.name, servings: st.servings, steps: st.steps, prepMin: st.prepMin, cookMin: st.cookMin, notes: st.notes, parsedNote: st.parsedNote || "",
      rows: st.rows.map(function (r) { return { quantity: r.quantity, name: r.name, note: r.note, optional: r.optional, range: r.range, vague: r.vague, toTaste: r.toTaste, group: r.group, nutrition: r.nutrition }; }) };
  }
  function scheduleDraft() {
    const D = window.JarvisFoodDrafts;
    if (!D || st.editId) return;
    window.clearTimeout(st.draftTimer);
    st.draftTimer = window.setTimeout(function () {
      const d = snapshot();
      if (!d.text.trim() && !st.open) D.clear("recipeImport"); else D.save("recipeImport", d);
    }, 250);
  }
  function restore() {
    const D = window.JarvisFoodDrafts, d = D && D.load("recipeImport");
    if (!d || !RI()) return;
    if ($("riText")) $("riText").value = String(d.text || "");
    if (d.open && Array.isArray(d.rows) && d.rows.length) {
      st.name = String(d.name || ""); st.servings = d.servings === null || d.servings === undefined ? null : Number(d.servings) || null; st.steps = String(d.steps || "");
      st.prepMin = d.prepMin || ""; st.cookMin = d.cookMin || ""; st.notes = Array.isArray(d.notes) ? d.notes.slice(0, 12) : []; st.parsedNote = d.parsedNote || "";
      st.rows = d.rows.slice(0, 80).map(function (r) { const row = rowFrom(r, null); row.nutrition = r.nutrition || null; return row; });
      st.open = true;
      renderEditor();
      status("Picked up where you left off. Your pasted recipe and changes are here; nothing was saved yet.");
    } else if (String(d.text || "").trim()) status("Picked up your pasted text. Tap Read recipe.");
  }

  /* ---------------- wiring ---------------- */

  function rowByUid(uid) { return st.rows.filter(function (r) { return String(r.uid) === String(uid); })[0] || null; }

  function onInput(e) {
    const t = e.target;
    if (!t || !t.id && !t.classList) return;
    if (t.id === "riText") { scheduleDraft(); return; }
    if (t.id === "riName") { st.name = t.value; refreshSave(); scheduleDraft(); return; }
    if (t.id === "riServings") { const n = Math.round(Number(t.value)); st.servings = t.value === "" ? null : (n >= 1 ? Math.min(100, n) : null); st.parsedNote = ""; refreshSave(); scheduleDraft(); return; }
    if (t.id === "riPrep") { st.prepMin = t.value; scheduleDraft(); return; }
    if (t.id === "riCook") { st.cookMin = t.value; scheduleDraft(); return; }
    if (t.id === "riSteps") { st.steps = t.value; scheduleDraft(); return; }
    const row = t.dataset && t.dataset.uid ? rowByUid(t.dataset.uid) : null;
    if (!row) return;
    if (t.classList.contains("ri-q")) { row.quantity = t.value; row.range = null; row.vague = ""; row.toTaste = row.toTaste && !t.value.trim(); }
    else if (t.classList.contains("ri-n")) row.name = t.value;
    else if (t.classList.contains("ri-o")) row.note = t.value;
    else if (t.classList.contains("ri-x")) { row.nutrition = Object.assign({}, row.nutrition || {}); row.nutrition[t.dataset.k] = t.value; }
    row.flags = RI().analyzeRow(row);
    const li = t.closest(".ri-row");
    if (li) {
      const fb = li.querySelector(".ri-flagbox"), nb = li.querySelector(".ri-nutbox");
      if (fb) fb.innerHTML = flagsHtml(row);
      if (nb) nb.innerHTML = nutLine(row);
      li.classList.toggle("is-flagged", row.flags.some(function (f) { return f.level === "warn"; }));
    }
    refreshSave(); scheduleDraft();
  }

  function onClick(e) {
    const b = e.target.closest("[data-ri]");
    if (!b) return;
    const act = b.getAttribute("data-ri"), li = b.closest(".ri-row"), i = li ? Number(li.getAttribute("data-i")) : -1, id = b.getAttribute("data-id");
    if (act === "serv-dec" || act === "serv-inc") {
      const cur = Number(st.servings) >= 1 ? Number(st.servings) : (act === "serv-inc" ? 0 : 2);
      st.servings = Math.max(1, Math.min(100, cur + (act === "serv-inc" ? 1 : -1))); st.parsedNote = "";
      const inp = $("riServings"); if (inp) inp.value = st.servings;
      refreshSave(); scheduleDraft(); return;
    }
    if (act === "add") { st.rows.push(blankRow()); renderEditor(); const last = $("riRows").querySelectorAll(".ri-n"); if (last.length) last[last.length - 1].focus(); scheduleDraft(); return; }
    if (act === "remove" && i >= 0) {
      if (st.rows.length <= 1) { st.rows = [blankRow()]; } else st.rows.splice(i, 1);
      renderEditor(); const names = $("riRows").querySelectorAll(".ri-n"); const t = names[Math.min(i, names.length - 1)]; if (t) t.focus(); scheduleDraft(); return;
    }
    if ((act === "up" && i > 0) || (act === "down" && i >= 0 && i < st.rows.length - 1)) {
      const j = act === "up" ? i - 1 : i + 1, tmp = st.rows[j]; st.rows[j] = st.rows[i]; st.rows[i] = tmp;
      renderEditor(); const btn = $("riRows").querySelector('.ri-row[data-i="' + j + '"] [data-ri="' + act + '"]'); if (btn && !btn.disabled) btn.focus(); scheduleDraft(); return;
    }
    if (act === "save" || act === "save-prep" || act === "save-shop") {
      const rec = save();
      if (rec) afterSaved(rec, act === "save-prep" ? "prep" : act === "save-shop" ? "shop" : "");
      return;
    }
    if (act === "cancel") {
      const dirty = st.rows.some(function (r) { return String(r.name).trim() || String(r.quantity).trim(); });
      if (dirty && !st.editId && !window.confirm("Discard this recipe? What you pasted and changed here will be removed.")) return;
      closeEditor(true); status(""); return;
    }
    if (act === "edit") { openEditor(recipeById(id)); return; }
    if (act === "dup") { duplicate(id); return; }
    if (act === "prep") { const r = recipeById(id); if (r) toMealPrep(r); return; }
    if (act === "shop") { const r = recipeById(id); if (r) toGroceries(r); return; }
    if (act === "del") { remove(id); return; }
  }

  function init() {
    const area = $("riText");
    if (!area || !$("riEditor")) return;
    $("riRead").addEventListener("click", readPasted);
    $("riManual").addEventListener("click", startManual);
    $("riClear").addEventListener("click", function () {
      area.value = ""; status("");
      if (st.open && !st.editId && st.rows.some(function (r) { return String(r.name).trim(); }) && !window.confirm("Also discard the recipe below?")) { scheduleDraft(); area.focus(); return; }
      if (!st.editId) closeEditor(true);
      if (window.JarvisFoodDrafts && !st.open) window.JarvisFoodDrafts.clear("recipeImport");
      area.focus();
    });
    $("riPaste").addEventListener("input", onInput);
    $("riEditor").addEventListener("input", onInput);
    $("riEditor").addEventListener("click", onClick);
    $("modalRecipesList").addEventListener("click", onClick);
    $("addFoodFooter").addEventListener("click", onClick);
    // a field you tap scrolls to the middle of the sheet, clear of the footer
    $("riEditor").addEventListener("focusin", function (e) {
      const el = e.target;
      if (!el || !el.scrollIntoView || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      window.setTimeout(function () { try { el.scrollIntoView({ block: "center", behavior: "auto" }); } catch (x) { /* older browser */ } }, 120);
    });
    restore();
    renderList();
  }

  window.JarvisRecipeUI = { init: init, renderList: renderList, openEditor: openEditor, readPasted: readPasted, state: st, groceryMessage: groceryMessage };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
