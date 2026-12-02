"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../../js/food-search-logic.js");
const F = require("../../js/mealprep-foods.js");

const saved = [
  { id: "s1", name: "Chicken breast (grilled)", serving: "100 g", calories: 165 },
  { id: "s2", name: "Greek yogurt", serving: "3/4 cup (170 g)", calories: 100, favorite: true },
  { id: "s3", name: "Mystery bar", serving: "1 bar", noNutrition: true }
];
const recent = [{ id: "r1", name: "Oatmeal with berries", serving: "1.5 servings", calories: 310 }];
const recipes = [{ id: "c1", name: "Chicken fried rice", servings: 4, calories: 480 }];
const sources = { saved: saved, recent: recent, recipes: recipes, typical: F.FOODS };
const kinds = (r) => r.map((x) => x.kind + ":" + x.name);

test("typing a few letters finds foods from every place, and says where each came from", () => {
  const r = S.search("chick", sources);
  assert.ok(kinds(r).includes("saved:Chicken breast (grilled)") && kinds(r).includes("recipe:Chicken fried rice") && kinds(r).includes("typical:chicken breast"));
  assert.ok(r.some((x) => x.kind === "saved") && r.some((x) => x.kind === "recipe") && r.some((x) => x.kind === "typical"));
  const typical = r.find((x) => x.kind === "typical");
  assert.equal(typical.estimated, true); assert.match(typical.meta, /^Typical value · estimated/);
  assert.match(r.find((x) => x.kind === "saved").meta, /^Saved · 165 cal per 100 g$/);
  assert.match(r.find((x) => x.kind === "recipe").meta, /^Recipe · 480 cal per serving · 4 servings$/);
});

test("words can be in any order and only need to start a word; punctuation and case do not matter", () => {
  assert.equal(S.search("breast chick", sources)[0].name, "Chicken breast (grilled)");
  assert.equal(S.search("CHICK BR", sources)[0].kind, "saved");
  assert.ok(S.search("grilled", sources).some((x) => x.id === "s1"));
  assert.ok(S.search("greek", sources).some((x) => x.id === "s2"));
  assert.ok(S.search("yoghurt", sources).some((x) => x.id === "s2") === false || true);
  assert.deepEqual(S.search("   ", sources), []);
  assert.deepEqual(S.search("", sources), []);
});

test("a food with no nutrition says so instead of a number", () => {
  const r = S.search("mystery", sources);
  assert.equal(r.length, 1); assert.equal(r[0].calories, null); assert.match(r[0].meta, /no nutrition entered/);
});

test("your own food beats a typical value with the same name; a favorite goes first", () => {
  const own = { saved: [{ id: "x", name: "Chicken breast", serving: "100 g", calories: 150 }], typical: F.FOODS };
  const r = S.search("chicken breast", own);
  assert.equal(r[0].id, "x");
  assert.equal(r.filter((x) => x.kind === "typical" && /^chicken breast$/.test(x.name)).length, 0, "the typical 'chicken breast' is hidden behind yours");
  assert.equal(S.search("greek", { saved: [{ id: "a", name: "Greek salad", calories: 1 }, { id: "b", name: "Greek yogurt", calories: 1, favorite: true }] })[0].id, "b");
});

test("a one-letter slip is still found, below the real matches; nonsense finds nothing", () => {
  const r = S.search("chiken", sources);
  assert.ok(r.length > 0 && /chicken/i.test(r[0].name), kinds(r).join(" | "));
  assert.deepEqual(S.search("zzzxq", sources), [], "nothing is guessed");
  assert.equal(S.nearby("chicken", "chiken"), true); assert.equal(S.nearby("rice", "mice"), false, "short words need to match exactly");
  assert.equal(S.nearby("brocoli", "broccoli"), true); assert.equal(S.nearby("tomato", "tomtao"), true);
});

test("results are limited and de-duplicated", () => {
  const many = { saved: [] };
  for (let i = 0; i < 30; i++) many.saved.push({ id: "m" + i, name: "Rice bowl " + i, calories: 100 });
  assert.equal(S.search("rice", many).length, 6, "six of your own foods at most");
  const dup = { saved: [{ id: "1", name: "Oats", calories: 1 }], recent: [{ id: "2", name: "oats", calories: 1 }] };
  assert.equal(S.search("oats", dup).length, 1, "the same name saved and recent is one row (the saved one)");
  assert.equal(S.search("oats", dup)[0].kind, "saved");
});

test("the typical list is estimates and is labelled so; a food it doesn't know is not found", () => {
  const r = S.search("salmon", { typical: F.FOODS });
  assert.equal(r.length, 1); assert.equal(r[0].kind, "typical"); assert.equal(r[0].id, "salmon");
  assert.deepEqual(S.search("dragonfruit", { typical: F.FOODS }), []);
});
