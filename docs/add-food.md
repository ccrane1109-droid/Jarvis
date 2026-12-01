# Add Food: search while typing, any unit, optional nutrition, paste a recipe

**Nutrition › Today › + Log Food** keeps its dark look and its four tabs: **Recent · Saved · Create · Recipe** (and **Scan a label** above them). This update changes what is inside Create and Recipe, and how the sheet fits a phone.

## Create

```
Food name   [ chick…                         ]   ← results appear as you type
              Chicken salad      Saved · 300 cal per 1 cup
              Chicken fried rice Recipe · 480 cal per serving · 4 servings
              chicken breast     Typical value · estimated · 120 cal per 100 g raw
Meal        [ Breakfast ]       How much  [ 6 ] [ oz ▾ ]
Nutrition for this amount  (optional)
   [ Fill in typical values (estimated) ]
   Calories  Protein  Carbs  Fat  Fiber   · More nutrition information
[x] Save this food for next time                    [ Add to Log ]
```

* **Search while you type.** It looks at four places and says which each result is from: your **saved foods** (a label you scanned, or numbers you typed), what you **logged lately**, your **recipes**, and a small built-in list of **typical foods** (about 50 ordinary foods, from `mealprep-foods.js`). Words can be in any order and only need to start a word ("chick br" finds "Chicken breast"); a one-letter slip ("chiken") is found, ranked below real matches. Arrow keys move through the results, Enter picks, Escape closes. A saved, recent or recipe result opens the food sheet at **How much?**; a typical result fills this form.
* **No food database and no internet lookup.** If a food is not in one of those four places, it is not found: the screen says "Nothing found" and you type it. Typical values are **estimates** (typical, rounded figures; brands, cuts and cooking differ), always marked *estimated*, and a package label always wins. Typing over any number makes it yours.
* **Any unit.** g, oz, lb, kg · mL, fl oz, cup, tbsp, tsp, L · serving, piece, slice. Type "1 1/2", "½", "2 tbsp" or "3 slices" in the box and it is understood. Weights convert exactly with weights and volumes with volumes (1 cup = 236.588 mL, 1 tbsp = 14.787 mL, 1 oz = 28.3495 g). The amount is kept as a **label** (for example *1.5 cup (355 mL)*), so the same food can be logged later in any unit of the same kind, and **Change amount** on the log line works.
* **Grams and cups are never mixed.** A food you give in grams can be logged in g, oz, lb or servings; one you give in mL or cups can be logged in mL, fl oz, cup, tbsp, tsp or servings. Turning grams into cups needs the density of the food, which JARVIS doesn't know, so it says so instead of guessing. (Typical-value estimates are the exception: that list knows grams per cup, tablespoon or piece for the foods it has.)
* **Nutrition is optional.** Leave the numbers empty and the food is logged as **"no nutrition entered"**: it shows that on the log row and in the Saved tab, and counts for nothing in the day's totals. Enter only some (say, just protein) and the others stay empty, not guessed.
* **Save this food for next time** (on by default) keeps it in your saved foods with its label. The same name updates the saved food; it never saves twice.
* **Edit** on a logged line (⋮ menu) opens this form with the line's own amount, unit and numbers. A line made from a label keeps its label and its saved food while you only rename it; change a number and it becomes its own food.
* **Your typing is kept.** What is in the form is kept as a draft on this phone until you add the food, so a refresh doesn't lose it ("Picked up where you left off · Start over").

## Recipe

* **Paste a whole recipe** (ChatGPT, a website, anywhere) into the large box and tap **Read recipe**. It finds the **name**, **servings**, **prep and cook time**, the **ingredients** (amount, unit, name, note), the **steps**, and any **notes**. It copes with markdown headings, bullets and checkboxes, numbered lines, "Ingredients:" with or without a heading, sub-headings ("For the sauce:"), a chatty opening or closing line, emoji labels, and plain pastes with no headings. A line like "Nutrition (per serving): …" is kept as a note and **not used**: numbers come from the ingredients.
* **An editable list appears before anything is saved.** Each row has Amount, Ingredient, Note, move up/down and remove; you can add rows and edit the steps. Nothing is stored until you tap Save.
* **Missing or unclear amounts are flagged on the row, in words:**

  | Flag | Meaning |
  |---|---|
  | No amount | an ingredient with no amount at all |
  | to taste | "to taste", "as needed", "for serving": kept, but it has no measured amount |
  | no fixed size | "a pinch", "a handful", "some", "a few" |
  | range | "1–2 cups": the lower number is used and the range is kept in the note |
  | no unit | "2 flour": how much? |
  | size unknown | "1 can" with no size: nutrition can't be worked out and the list will say "1 can" |
  | two choices | "milk or water" |
  | no name | an amount with no ingredient |

  Fixing the amount clears its flag at once. A flagged recipe can still be saved.
* **Servings in this batch** is yours to set, with − and + (1 to 100). It is **never guessed**: if the text doesn't say (or says "Serves 4–6"), it starts empty with a note, and Save waits until you pick a number. "Makes 12 cookies" reads as 12 servings with a note, in case a serving is more than one.
* **Nutrition per ingredient** is an estimate from the typical-values list when the row has a weight, a cup or spoon, or a piece (a can with its size counts: "1 can (15 oz)" is 15 oz), or your own numbers if you type them under *Type its numbers*; otherwise "No numbers yet", left empty. The summary says **"At least 330 cal per serving … only 3 of 8 ingredients have numbers"** while any are missing, so a low total is never passed off as the real one.
* **Save recipe** puts it in your recipes (the same list Foods › Recipes and Meal Prep use). **Save + meal prep** opens the meal prep planner on it. **Save + groceries** puts its ingredients on the grocery list.
* **Your recipes** are listed below with **Edit, Duplicate, Meal prep, Grocery list, Delete** (delete asks first). **Edit** opens the same editable list; everything else the recipe has (categories, favorite, times, storage notes, picture, portions) is kept, and an ingredient you didn't change keeps its own numbers exactly. Tapping the name logs a serving, as before.
* **Your typing is kept** (the pasted text, the edited list, the amounts you changed) as a draft on this phone until you save or cancel.

### The grocery list

**Grocery list** on a recipe asks how many servings to shop for (the recipe's own by default) and adds its ingredients scaled to that: the same ingredient already on the list is **added to** (a weight with a weight, a volume with a volume), what you **already have at home** is taken off, an ingredient with no amount is added as 1, and each line says which recipe it is for. The Groceries tab shows the result. (Meals you plan in Meal Prep still add their groceries automatically, as before.)

## Fixes

* **Scanned food information.** A label's serving text (up to 60 characters) was cut at 40 when saved with the food, so the food and its label disagreed; a logged "1.5x …" line was cut too. Both now keep the whole text. A scan you have read but not saved is now **kept** (closing the sheet, going back, or a reload no longer loses it): the next time you open **Scan a label** it offers **Continue it** or **Discard it**. Closing no longer stops to ask.
* **Amounts survive a refresh.** The Create form, the pasted recipe and the Foods › Recipe form (ingredients with their quantities) are kept as drafts. The amount you had of a scanned or created food is stored on the log line and remembered on the saved food (it is offered again). The Foods recipe form no longer turns **0.4 servings into 0**, no longer drops an ingredient that has an amount but no name without a word, and no longer says "Recipe saved" when the browser refused to save.
* **The Add button can't cover a field.** The sheet is a column: the scrolling middle and a **footer below it** with the buttons, so the Add to Log / Save buttons are never on top of an input. A field you tap scrolls to the middle, clear of the footer. On a phone the sheet fits the visible area above the keyboard.
* **Every field is reachable.** One scroll area for the whole sheet (no scroll inside a scroll), 44 px touch targets, 16 px text so iPhones don't zoom, nothing wider than the screen. On a short screen (keyboard open, or turned sideways) the footer is one slim row.

## What is stored

No new data key for foods or recipes. New optional fields, all absent unless used (so everything saved before reads as it did): on a food or a log line `noNutrition`, `estimated`, and `source: "typical"`; on a recipe ingredient `note`. **`jarvisFoodDrafts`** (this device only, not synced; dropped after 30 days or when saved) holds the drafts. Servings text on foods and lines is kept to 80 characters (it was 40).

## Limits (said plainly)

* The typical-values list covers about 50 foods and is approximate. For anything else you type the numbers (or scan the label).
* There is **no online food database**. I could not check a public one from where this was built, and JARVIS has never looked anything up; adding one would send what you type to a third party, so it is a decision for you.
* Pasted recipes: a line that isn't an ingredient but looks like one can slip in (delete the row); an unusual layout may need a few edits. The flags exist so you look.
* A range ("1–2 cups") uses the lower number; "to taste" and a pinch have no amount, so they add nothing to nutrition and are added to the grocery list as 1.
* Tested in Chromium at phone and desktop sizes, including a short window to stand in for the keyboard being open. **Not tested on a real iPhone**, where the keyboard's behavior can differ.

## Where the code is

`js/food-create-ui.js` (Create) · `js/food-search-logic.js` (search) · `js/recipe-import-logic.js` (the reader) · `js/recipe-import-ui.js` (Recipe tab) · `js/food-drafts.js` · `js/sheet-fit.js` (keyboard fit) · `js/nutrition.js` (`createFood`, `searchSources`, recipe form fixes) · `js/groceries.js` (`addRecipe`) · `js/food-amount-logic.js` (cup, tbsp, tsp, lb) · `js/food-flow-ui.js` (scan drafts). Tests: `functions/test/food-search-logic.test.js`, `recipe-import-logic.test.js`, `food-amount-logic.test.js`.
