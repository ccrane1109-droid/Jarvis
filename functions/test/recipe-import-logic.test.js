"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const R = require("../../js/recipe-import-logic.js");

const CHATGPT = `# Garlic Butter Chicken & Rice

**Serves:** 4
**Prep time:** 15 minutes
**Cook time:** 25 minutes

## Ingredients
- 1 1/2 lb chicken breast, cubed
- 1 cup jasmine rice
- 2 tbsp olive oil
- 4 cloves garlic, minced
- 1 (14.5 oz) can diced tomatoes
- Salt and pepper, to taste
- Fresh parsley, for garnish
- ½ tsp paprika
- 2 large eggs

## Instructions
1. Cook the rice according to the package directions.
2. Heat the oil in a large skillet over medium-high heat.
3. Add the chicken and garlic and cook until golden, about 6 minutes.
4. Stir in the tomatoes and simmer for 10 minutes.

**Notes:**
- Keeps 3 days in the fridge.
`;

const names = (p) => p.ingredients.map((i) => i.name);
const row = (p, name) => p.ingredients.find((i) => i.name === name);
const codes = (i) => i.flags.map((f) => f.code);

test("a ChatGPT-style recipe: name, servings, times, ingredients, steps and notes", () => {
  const p = R.parse(CHATGPT);
  assert.equal(p.ok, true);
  assert.equal(p.name, "Garlic Butter Chicken & Rice");
  assert.equal(p.servings, 4);
  assert.equal(p.prepMin, 15); assert.equal(p.cookMin, 25);
  assert.deepEqual(names(p), ["chicken breast", "jasmine rice", "olive oil", "garlic", "diced tomatoes", "Salt and pepper", "Fresh parsley", "paprika", "eggs"]);
  assert.equal(p.steps.length, 4);
  assert.equal(p.steps[0], "Cook the rice according to the package directions.");
  assert.deepEqual(p.notes, ["Keeps 3 days in the fridge."]);
  assert.equal(p.counts.ingredients, 9); assert.equal(p.counts.steps, 4);
});

test("amounts and units are read and kept as text a recipe can use", () => {
  const p = R.parse(CHATGPT);
  assert.equal(row(p, "chicken breast").quantity, "1 1/2 lb");
  assert.equal(row(p, "chicken breast").note, "cubed");
  assert.equal(row(p, "jasmine rice").quantity, "1 cup");
  assert.equal(row(p, "olive oil").quantity, "2 tbsp");
  assert.equal(row(p, "garlic").quantity, "4 cloves");
  assert.equal(row(p, "garlic").note, "minced");
  assert.equal(row(p, "diced tomatoes").quantity, "1 can (14.5 oz)");
  assert.equal(row(p, "paprika").quantity, "1/2 tsp", "a unicode half is read as 1/2");
  assert.equal(row(p, "eggs").quantity, "2");
  assert.equal(row(p, "eggs").note, "large");
});

test("a clean line has no flags; to-taste and garnish lines are flagged, not dropped", () => {
  const p = R.parse(CHATGPT);
  ["chicken breast", "jasmine rice", "olive oil", "garlic", "diced tomatoes", "paprika", "eggs"].forEach((n) => assert.deepEqual(codes(row(p, n)), [], n + " has no flags"));
  assert.deepEqual(codes(row(p, "Salt and pepper")), ["to-taste"]);
  assert.equal(row(p, "Salt and pepper").quantity, "");
  assert.deepEqual(codes(row(p, "Fresh parsley")), ["to-taste"]);
  assert.equal(p.counts.flagged, 2);
});

test("missing and ambiguous measurements are flagged", () => {
  const p = R.parse(`Ingredients
- Olive oil
- 1 can black beans
- 2 flour
- 1-2 tbsp soy sauce
- a pinch of salt
- some cilantro
- 1 cup milk or water
- 3 eggs
- 1 (15 oz) can chickpeas
- 200 g feta`);
  const by = (n) => p.ingredients.find((i) => i.name.toLowerCase() === n);
  assert.deepEqual(codes(by("olive oil")), ["missing-quantity"]);
  assert.deepEqual(codes(by("black beans")), ["size-unknown"]);
  assert.deepEqual(codes(by("flour")), ["unit-missing"]);
  assert.deepEqual(codes(by("soy sauce")), ["range"]);
  assert.equal(by("soy sauce").quantity, "1 tbsp", "the lower end of a range is used and the range is kept in the note");
  assert.match(by("soy sauce").note, /range 1-2/);
  assert.deepEqual(codes(by("salt")), ["vague-amount"]);
  assert.deepEqual(codes(by("cilantro")), ["vague-amount"]);
  assert.deepEqual(codes(by("milk or water")), ["alternatives"]);
  assert.deepEqual(codes(by("eggs")), [], "a count of whole foods is clear");
  assert.deepEqual(codes(by("chickpeas")), [], "a can with its size is clear");
  assert.deepEqual(codes(by("feta")), []);
});

test("servings: stated, a range, a 'makes', and missing are each handled without a guess", () => {
  assert.equal(R.parse("Soup\nServes 6\nIngredients\n- 1 cup rice").servings, 6);
  assert.equal(R.parse("Soup\nServings: 8\nIngredients\n- 1 cup rice").servings, 8);
  assert.equal(R.parse("Soup\nYield: 5 servings\nIngredients\n- 1 cup rice").servings, 5);
  const range = R.parse("Soup\nServes 4-6\nIngredients\n- 1 cup rice");
  assert.equal(range.servings, null); assert.deepEqual(range.servingsRange, [4, 6]);
  assert.ok(range.flags.some((f) => f.code === "no-servings" && /Serves 4-6/.test(f.text)));
  const makes = R.parse("Cookies\nMakes 12 cookies\nIngredients\n- 1 cup flour");
  assert.equal(makes.servings, 12); assert.ok(makes.flags.some((f) => f.code === "servings-note"));
  const none = R.parse("Soup\nIngredients\n- 1 cup rice");
  assert.equal(none.servings, null); assert.ok(none.flags.some((f) => f.code === "no-servings"));
  assert.equal(R.readServings("Serves 4 minutes"), null);
});

test("no headings at all: amounts are ingredients, sentences are steps", () => {
  const p = R.parse(`Quick Tuna Pasta
2 cups cooked pasta
1 can (5 oz) tuna, drained
1/4 cup mayonnaise
Mix everything together in a bowl.
Season and serve cold.`);
  assert.equal(p.name, "Quick Tuna Pasta");
  assert.deepEqual(names(p), ["cooked pasta", "tuna", "mayonnaise"]);
  assert.equal(p.steps.length, 2);
});

test("sub-headings group ingredients; juice and zest; optional; numbering and checkboxes", () => {
  const p = R.parse(`Ingredients
For the sauce:
- 1/4 cup soy sauce
- Juice of 1 lemon
For the bowl:
1. 2 cups rice
- [ ] 1 avocado (optional)
- 2 cloves garlic`);
  assert.deepEqual(p.ingredients.map((i) => i.group), ["sauce", "sauce", "bowl", "bowl", "bowl"]);
  const lemon = p.ingredients.find((i) => /lemon/.test(i.name));
  assert.equal(lemon.name, "lemon (juice)"); assert.equal(lemon.quantity, "1");
  const avo = p.ingredients.find((i) => /avocado/.test(i.name));
  assert.equal(avo.optional, true); assert.ok(avo.flags.some((f) => f.code === "optional" && f.level === "info"));
  assert.equal(p.ingredients.find((i) => /rice/.test(i.name)).quantity, "2 cups", "a leading 1. list number is not an amount");
});

test("units: weights, volumes, spoons, fractions, decimals and plurals", () => {
  const q = (t) => R.parseIngredient(t).quantity;
  assert.equal(q("500 g chicken"), "500 g");
  assert.equal(q("1.5 kg potatoes"), "1.5 kg");
  assert.equal(q("2 fl oz lime juice"), "2 fl oz");
  assert.equal(q("3 tablespoons olive oil"), "3 tbsp");
  assert.equal(q("1/2 teaspoon salt"), "1/2 tsp");
  assert.equal(q("1 cups rice"), "1 cup");
  assert.equal(q("2 cup oats"), "2 cups");
  assert.equal(q("4 slices bread"), "4 slices");
  assert.equal(q("1 slice bread"), "1 slice");
  assert.equal(q("one onion"), "1");
  assert.equal(q("half an onion"), "1/2");
  assert.equal(R.parseIngredient("2 chicken breasts (about 1.5 lb total)").note, "about 1.5 lb total");
  assert.equal(R.parseIngredient("2 chicken breasts (about 1.5 lb total)").name, "chicken breasts");
});

test("an edited row is flagged again from what it says now", () => {
  assert.deepEqual(R.analyzeRow({ name: "rice", quantity: "1 cup" }), []);
  assert.deepEqual(R.analyzeRow({ name: "rice", quantity: "" }).map((f) => f.code), ["missing-quantity"]);
  assert.deepEqual(R.analyzeRow({ name: "", quantity: "1 cup" }).map((f) => f.code), ["no-name"]);
  assert.deepEqual(R.analyzeRow({ name: "rice", quantity: "lots" }).map((f) => f.code), ["vague-amount"]);
  assert.deepEqual(R.analyzeRow({ name: "rice", quantity: "xyz" }).map((f) => f.code), ["unreadable-amount"]);
  assert.deepEqual(R.analyzeRow({ name: "salt", quantity: "", note: "to taste" }).map((f) => f.code), ["to-taste"]);
});

test("not a recipe: nothing is invented", () => {
  const empty = R.parse("   ");
  assert.equal(empty.ok, false); assert.equal(empty.flags[0].code, "empty");
  const prose = R.parse("Hello! Here is how my week went. It was long and tiring.");
  assert.equal(prose.ok, false); assert.deepEqual(prose.ingredients, []);
  assert.ok(prose.flags.some((f) => f.code === "no-ingredients"));
});

test("toRecipe: validates the name and servings, keeps amounts and notes, estimates only when asked and only what it can", () => {
  const rows = R.parse(CHATGPT).ingredients;
  const bad = R.toRecipe(rows, { name: "", servings: 0 });
  assert.equal(bad.ok, false); assert.equal(bad.errors.length, 2);
  assert.equal(R.toRecipe([], { name: "X", servings: 2 }).ok, false);
  const est = (n, q) => (/rice/.test(n) ? { calories: 200, protein: 4, carbs: 44, fat: 0, state: "cooked" } : { error: "No typical value" });
  const r = R.toRecipe(rows, { name: "Garlic Chicken", servings: 4, steps: R.parse(CHATGPT).steps, prepMin: 15, cookMin: 25, estimate: est });
  assert.equal(r.ok, true);
  assert.equal(r.recipe.servings, 4); assert.equal(r.recipe.prepMin, 15); assert.equal(r.recipe.cookMin, 25);
  assert.match(r.recipe.instructions, /^1\. Cook the rice/); assert.match(r.recipe.instructions, /\n4\. Stir in/);
  const rice = r.recipe.ingredients.find((i) => i.name === "jasmine rice");
  assert.deepEqual([rice.calories, rice.est, rice.state], [200, true, "cooked"]);
  const oil = r.recipe.ingredients.find((i) => i.name === "olive oil");
  assert.deepEqual([oil.calories, oil.est], [0, undefined], "an ingredient with no typical value is left empty, not guessed");
  assert.equal(r.recipe.ingredients.find((i) => i.name === "garlic").note, "minced");
  // numbers typed in the editor win over the estimate
  const typed = R.toRecipe([{ name: "rice", quantity: "1 cup", nutrition: { calories: 300, protein: 6 } }], { name: "R", servings: 2, estimate: est });
  assert.equal(typed.recipe.ingredients[0].calories, 300); assert.equal(typed.recipe.ingredients[0].est, undefined);
});

test("a saved recipe reads back as editable rows and steps", () => {
  const row = R.rowFromIngredient({ name: "garlic", quantity: "4 cloves", note: "minced, optional" });
  assert.deepEqual([row.name, row.quantity, row.note, row.optional], ["garlic", "4 cloves", "minced, optional", true]);
  assert.deepEqual(R.stepsFromText("1. Chop.\n2. Cook.\n\n3) Serve"), ["Chop.", "Cook.", "Serve"]);
  assert.equal(R.stepsText(["Only one"]), "Only one");
});

test("more real pastes: chatty intro and outro, emoji facts on one line, inline nutrition, a title with servings", () => {
  const p = R.parse(`Sure! Here's a high-protein recipe you can meal prep:

**High-Protein Turkey Chili**

⏱️ **Prep Time:** 10 min | **Cook Time:** 40 min
🍽️ **Servings:** 6

**Ingredients:**
* 1 lb (450 g) lean ground turkey
* 2–3 cloves garlic, minced
* Salt & pepper to taste

**Instructions:**
1) Brown the turkey.
2) Simmer 30 minutes.

**Nutrition (per serving):** ~320 calories, 32g protein

Enjoy! Let me know if you'd like a vegetarian version.`);
  assert.equal(p.name, "High-Protein Turkey Chili");
  assert.equal(p.servings, 6); assert.equal(p.prepMin, 10); assert.equal(p.cookMin, 40);
  assert.equal(p.steps.length, 2, "the chatty last line is not a step");
  assert.deepEqual(p.notes, ["~320 calories, 32g protein"]);
  assert.equal(p.ingredients[0].quantity, "1 lb (450 g)");
  assert.deepEqual(p.ingredients[1].flags.map((f) => f.code), ["range"]);
  assert.equal(p.ingredients[1].quantity, "2 cloves");
  const t = R.parse("Chicken Stir Fry (serves 4)\n\nIngredients:\n- 500g chicken breast, sliced\n- 1 red bell pepper\n\nMethod:\nStep 1: Toss.\nStep 2: Fry.");
  assert.equal(t.name, "Chicken Stir Fry"); assert.equal(t.servings, 4);
  assert.deepEqual(t.ingredients[1].flags.map((f) => f.code), [], "a bell pepper is a count, not a measured spice");
  assert.deepEqual(t.steps, ["Toss.", "Fry."]);
  const oats = R.parse("Overnight Oats\nServes 1\nIngredients\n1/2 cup rolled oats\n2 cups milk");
  assert.deepEqual(oats.ingredients.map((i) => i.quantity), ["1/2 cup", "2 cups"], "a half is a cup, two are cups");
});
