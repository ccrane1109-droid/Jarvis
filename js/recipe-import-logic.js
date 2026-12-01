/* ==========================================================================
   JARVIS — Recipe import (pure functions: no page, storage or network, so they can be tested outside the browser).

   Reads a recipe pasted from ChatGPT or anywhere else (markdown, bullets, numbered steps, or plain lines) and splits it into
     name · servings · prep and cook time · ingredients (amount, unit, name, note) · steps · notes
   and FLAGS what it could not be sure of, so nothing is guessed silently:

     missing-quantity   an ingredient with no amount at all
     to-taste           "to taste", "as needed", "for serving": kept, but it has no measured amount
     vague-amount       a pinch, a dash, a handful, "some", "a few"
     range              "1-2 cups": the lower number is used and the range is kept in the note
     unit-missing       a number with no unit for a food that is measured ("2 flour")
     size-unknown       "1 can", "1 package" with no size, so nutrition and shopping can't be exact
     alternatives       "milk or water"
     unreadable-amount  something where an amount should be that is not one
     no-name            an amount with no ingredient
     optional           marked optional (information only)

   Nothing here knows any nutrition: it only reads text. The editor decides what to do with the flags (a recipe can still be saved with
   them; they are there so you look). The servings number is NOT guessed: if the text does not say, it is left empty and flagged.
   ========================================================================== */

(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.JarvisRecipeImport = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_INGREDIENTS = 80, MAX_STEPS = 60, NAME_MAX = 80, TEXT_MAX = 20000;

  /* ---------------- vocabulary ---------------- */

  // word -> canonical unit. "mass" and "volume" convert; "count" units are things (a can, a clove) and "vague" ones have no size.
  const UNIT_WORDS = {};
  function addUnits(canon, kind, words) { words.forEach(function (w) { UNIT_WORDS[w] = { canon: canon, kind: kind }; }); }
  addUnits("g", "mass", ["g", "gm", "gms", "gram", "grams"]);
  addUnits("kg", "mass", ["kg", "kgs", "kilogram", "kilograms", "kilo", "kilos"]);
  addUnits("oz", "mass", ["oz", "ounce", "ounces"]);
  addUnits("lb", "mass", ["lb", "lbs", "pound", "pounds"]);
  addUnits("ml", "volume", ["ml", "mls", "milliliter", "milliliters", "millilitre", "millilitres"]);
  addUnits("l", "volume", ["l", "liter", "liters", "litre", "litres"]);
  addUnits("tsp", "volume", ["tsp", "tsps", "teaspoon", "teaspoons"]);
  addUnits("tbsp", "volume", ["tbsp", "tbsps", "tbs", "tbl", "tablespoon", "tablespoons"]);
  addUnits("cup", "volume", ["cup", "cups", "c"]);
  addUnits("pt", "volume", ["pt", "pint", "pints"]);
  addUnits("qt", "volume", ["qt", "quart", "quarts"]);
  addUnits("gal", "volume", ["gal", "gallon", "gallons"]);
  addUnits("can", "count", ["can", "cans", "tin", "tins"]);
  addUnits("jar", "count", ["jar", "jars"]);
  addUnits("package", "count", ["package", "packages", "pkg", "pkgs", "packet", "packets", "pack", "packs"]);
  addUnits("bag", "count", ["bag", "bags"]);
  addUnits("bottle", "count", ["bottle", "bottles"]);
  addUnits("box", "count", ["box", "boxes"]);
  addUnits("bunch", "count", ["bunch", "bunches"]);
  addUnits("head", "count", ["head", "heads"]);
  addUnits("clove", "count", ["clove", "cloves"]);
  addUnits("stalk", "count", ["stalk", "stalks"]);
  addUnits("sprig", "count", ["sprig", "sprigs"]);
  addUnits("slice", "count", ["slice", "slices"]);
  addUnits("piece", "count", ["piece", "pieces", "pc", "pcs"]);
  addUnits("stick", "count", ["stick", "sticks"]);
  addUnits("fillet", "count", ["fillet", "fillets", "filet", "filets"]);
  addUnits("sheet", "count", ["sheet", "sheets"]);
  addUnits("cube", "count", ["cube", "cubes"]);
  addUnits("scoop", "count", ["scoop", "scoops"]);
  addUnits("ear", "count", ["ear", "ears"]);
  addUnits("rib", "count", ["rib", "ribs"]);
  addUnits("wedge", "count", ["wedge", "wedges"]);
  addUnits("leaf", "count", ["leaf", "leaves"]);
  addUnits("pinch", "vague", ["pinch", "pinches"]);
  addUnits("dash", "vague", ["dash", "dashes"]);
  addUnits("handful", "vague", ["handful", "handfuls"]);
  addUnits("splash", "vague", ["splash", "splashes"]);
  addUnits("drizzle", "vague", ["drizzle", "drizzles"]);
  addUnits("knob", "vague", ["knob", "knobs"]);
  addUnits("glug", "vague", ["glug", "glugs"]);
  addUnits("sprinkle", "vague", ["sprinkle", "sprinkles"]);

  // "1 fl oz", "2 fluid ounces": two words that mean one unit
  const TWO_WORD = [[/^fl\.?\s*(?:oz|ounces?)\b/i, "floz"], [/^fluid\s+ounces?\b/i, "floz"]];
  const SIZE_WORDS = ["large", "medium", "small", "extra-large", "extra large", "big", "jumbo", "heaping", "heaped", "level", "scant", "generous", "packed", "rounded"];
  const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, half: 0.5, dozen: 12 };
  const FRACTION_CHARS = { "½": "1/2", "¼": "1/4", "¾": "3/4", "⅓": "1/3", "⅔": "2/3", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8", "⅕": "1/5" };
  // foods that are measured, so a bare number with no unit ("2 flour") is unclear. Whole foods (eggs, onions) are fine as a count.
  const MEASURED = /\b(flour|sugar|rice|oil|milk|water|butter|salt|black pepper|ground pepper|white pepper|cayenne|cheese|yogurt|yoghurt|broth|stock|cream|oats|oatmeal|pasta|vinegar|honey|syrup|juice|wine|sauce|quinoa|lentils|beans|cocoa|powder|spice|spices|cumin|paprika|oregano|cinnamon|vanilla|mayo|mayonnaise|mustard|ketchup|nuts|almonds|walnuts|cereal|breadcrumbs|cornstarch|baking soda|baking powder|yeast|coconut milk|tomato paste|peanut butter)\b/i;
  const TO_TASTE = /(?:^|[\s,;(-])(to taste|as needed|as desired|as required|to your liking|for (?:serving|garnish|garnishing|frying|dusting|greasing|brushing|drizzling|topping|sprinkling|the pan|coating)|if needed|if desired|for the pan)\b\)?/i;
  const VAGUE_WORDS = /^(?:some|a few|a couple(?: of)?|a bit(?: of)?|a little|several|plenty(?: of)?|lots(?: of)?|enough)\b\s*(?:of\s+)?/i;

  /* ---------------- small helpers ---------------- */

  function str(v) { return typeof v === "string" ? v : (v === undefined || v === null ? "" : String(v)); }
  function oneLine(s) { return str(s).replace(/\s+/g, " ").trim(); }
  function round(n, p) { const f = Math.pow(10, p); return Math.round(n * f) / f; }
  function num(v) { const n = Number(v); return isFinite(n) ? n : NaN; }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // "1 1/2", "1/2", "0.5", "1,5" -> number. NaN when it is not one.
  function toNumber(tok) {
    const t = oneLine(tok).replace(",", ".");
    let m = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : NaN;
    m = t.match(/^(\d+)\/(\d+)$/);
    if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : NaN;
    return /^\d*\.?\d+$/.test(t) ? Number(t) : NaN;
  }

  // Unicode fractions into "1/2" so "1½ cups" reads as "1 1/2 cups".
  function normalizeFractions(s) {
    return str(s).replace(/(\d)\s*([½¼¾⅓⅔⅛⅜⅝⅞⅕])/g, function (m, d, f) { return d + " " + FRACTION_CHARS[f]; })
      .replace(/[½¼¾⅓⅔⅛⅜⅝⅞⅕]/g, function (f) { return FRACTION_CHARS[f]; })
      .replace(/[–—‒]/g, "-").replace(/ /g, " ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  }

  const AMOUNT_RE = "(\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:[.,]\\d+)?)";

  /* ---------------- reading an amount ---------------- */

  // Plural-aware word for a unit: 1 cup, 2 cups; tbsp and oz do not change.
  const NO_PLURAL = { g: 1, kg: 1, oz: 1, lb: 1, ml: 1, l: 1, tsp: 1, tbsp: 1, pt: 1, qt: 1, gal: 1, floz: 1, pinch: 0, dash: 0 };
  const PLURALS = { pinch: "pinches", dash: "dashes", box: "boxes", bunch: "bunches", leaf: "leaves", sprinkle: "sprinkles", splash: "splashes" };
  function unitWord(canon, amount) {
    if (!canon) return "";
    if (canon === "floz") return "fl oz";
    if (NO_PLURAL[canon] === 1) return canon;
    if (amount === undefined || amount <= 1) return canon;
    return PLURALS[canon] || canon + "s";
  }

  // A quantity as typed ("1 1/2 cups", "2", "1 can (15 oz)", "1-2 tbsp", "a pinch", "to taste")
  // -> { amount, unit, kind, size: { amount, unit } | null, range: [lo, hi] | null, vague, amountText } or null when it is not a quantity.
  // amount is a number (the LOWER end of a range); unit is "" for a plain count.
  function readQuantity(text) {
    let s = oneLine(normalizeFractions(text)).toLowerCase();
    if (!s) return null;
    const vague = VAGUE_WORDS.exec(s);
    if (vague) return { amount: null, unit: "", kind: "vague", size: null, range: null, vague: true, amountText: oneLine(s) };
    let amount = null, range = null, amountText = "";
    const word = /^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|dozen)\b\s*/.exec(s);
    const lead = new RegExp("^" + AMOUNT_RE + "(?:\\s*(?:-|to)\\s*" + AMOUNT_RE + ")?\\s*").exec(s);
    if (lead) {
      const lo = toNumber(lead[1]), hi = lead[2] ? toNumber(lead[2]) : NaN;
      if (!(lo >= 0)) return null;
      amount = lo; amountText = oneLine(lead[1]);
      if (hi > lo) range = [lo, hi];
      s = s.slice(lead[0].length);
    } else if (word) {
      amount = NUMBER_WORDS[word[1]]; amountText = amount === 0.5 ? "1/2" : String(amount);
      s = s.slice(word[0].length);
      if (/^of\s+a?\s*/.test(s)) s = s.replace(/^of\s+a?\s*/, "");
    } else if (/^(pinch|dash|handful|splash|drizzle|knob|glug|sprinkle)\b/.test(s)) {
      amount = 1; amountText = "1";
    } else return null;
    // a size in brackets: "(15 oz)" before or after the unit
    let size = null;
    const parenSize = /^\(\s*(\d[^)]*?)\s*\)\s*/.exec(s);
    if (parenSize) { size = readSize(parenSize[1]); s = s.slice(parenSize[0].length); }
    let unit = "", kind = "";
    for (let i = 0; i < TWO_WORD.length; i++) if (TWO_WORD[i][0].test(s)) { unit = TWO_WORD[i][1]; kind = "volume"; s = s.replace(TWO_WORD[i][0], "").replace(/^\s*/, ""); break; }
    if (!unit) {
      const w = /^([a-z]+)\.?(?=\s|$|\()/.exec(s);
      if (w && UNIT_WORDS[w[1]]) { unit = UNIT_WORDS[w[1]].canon; kind = UNIT_WORDS[w[1]].kind; s = s.slice(w[0].length).replace(/^\s*/, ""); }
    }
    const afterSize = /^\(\s*(\d[^)]*?)\s*\)\s*/.exec(s);
    if (afterSize && !size) { size = readSize(afterSize[1]); s = s.slice(afterSize[0].length); }
    const rest = oneLine(s);
    return { amount: amount, unit: unit, kind: kind || (unit ? "count" : "count"), size: size, range: range, vague: kind === "vague", amountText: amountText, rest: rest };
  }

  // "15 oz", "14.5-oz", "400g", "15 ounce" -> { amount, unit }
  function readSize(text) {
    const m = new RegExp("^" + AMOUNT_RE + "\\s*-?\\s*([a-z]+)\\.?").exec(oneLine(normalizeFractions(text)).toLowerCase());
    if (!m) return null;
    const u = UNIT_WORDS[m[2]];
    if (!u || (u.kind !== "mass" && u.kind !== "volume")) return null;
    const a = toNumber(m[1]);
    return a > 0 ? { amount: a, unit: u.canon } : null;
  }

  // The text a recipe keeps for an amount: "1 1/2 cups", "2", "1 can (15 oz)", "1 pinch".
  function formatQuantity(q) {
    if (!q) return "";
    if (q.vague && q.amount === null) return q.amountText || "";
    let amt = q.amountText || (q.amount === null || q.amount === undefined ? "" : String(round(q.amount, 3)));
    if (q.range) amt = String(round(q.range[0], 3)) === amt ? amt : (q.amountText || String(round(q.range[0], 3)));
    const n = q.amount === null || q.amount === undefined ? undefined : q.amount;
    let out = amt + (q.unit ? " " + unitWord(q.unit, n) : "");
    if (q.size) out += " (" + String(round(q.size.amount, 3)) + " " + unitWord(q.size.unit, q.size.amount) + ")";
    return out.trim();
  }

  /* ---------------- one ingredient ---------------- */

  function flag(code, level, text) { return { code: code, level: level, text: text }; }

  // The flags for one row (quantity text, name, note), used when a line is read and again each time the row is edited.
  function analyzeRow(row) {
    const flags = [];
    const quantity = oneLine(row && row.quantity), name = oneLine(row && row.name), note = oneLine(row && row.note);
    const q = quantity ? readQuantity(quantity) : null;
    const tasteNote = TO_TASTE.test(" " + name + " " + note + " " + quantity);
    if (!name) flags.push(flag("no-name", "warn", "This line has an amount but no ingredient name."));
    if (!quantity && row && row.vague && name) {
      flags.push(flag("vague-amount", "warn", "“" + oneLine(row.vague) + "” has no fixed size. Give an amount (like 1/4 cup) or leave it and it is left out of the numbers."));
    } else if (!quantity) {
      if (tasteNote || (row && row.toTaste)) flags.push(flag("to-taste", "warn", "No measured amount (“to taste”). It stays in the recipe, but nutrition and shopping amounts leave it out unless you add one."));
      else if (name) flags.push(flag("missing-quantity", "warn", "No amount. Add one, like 1 cup or 200 g."));
    } else if (!q) {
      if (tasteNote) flags.push(flag("to-taste", "warn", "No measured amount (“to taste”). It stays in the recipe, but nutrition and shopping amounts leave it out unless you add one."));
      else flags.push(flag("unreadable-amount", "warn", "“" + quantity + "” isn't an amount JARVIS can read. Use a number and a unit, like 2 tbsp."));
    } else {
      if (q.vague) flags.push(flag("vague-amount", "warn", "“" + quantity + "” has no fixed size. Give an amount (like 1/4 tsp) or leave it and it is left out of the numbers."));
      if (q.range) flags.push(flag("range", "warn", "A range (" + q.range[0] + "–" + q.range[1] + "). The lower amount, " + q.range[0] + ", is used. Change it if you meant the other."));
    }
    if (row && Array.isArray(row.range) && row.range.length === 2 && !(q && q.range)) {          // the line gave a range and its lower end was kept
      flags.push(flag("range", "warn", "The line gave a range (" + row.range[0] + "–" + row.range[1] + "). The lower amount, " + row.range[0] + ", is used. Change it if you meant the other."));
    }
    if (q && !(q.range)) {
      if (!q.unit && !q.vague && MEASURED.test(name)) flags.push(flag("unit-missing", "warn", "“" + quantity + "” has no unit. Say how much: cups, grams, tablespoons…"));
      if (q.unit && /^(can|jar|package|bag|bottle|box)$/.test(q.unit) && !q.size && !/\d\s*(?:g|kg|oz|lb|ml|l)\b/i.test(name + " " + note)) {
        flags.push(flag("size-unknown", "warn", "How big is the " + q.unit + "? Without a size, nutrition can't be worked out and the shopping list will just say " + (q.amount === 1 ? "1 " : q.amount + " ") + unitWord(q.unit, q.amount) + "."));
      }
    }
    if (/\bor\b/i.test(name) && !/\b(oregano|origin|organic)\b/i.test(name) && name.split(/\s+or\s+/i).length > 1) flags.push(flag("alternatives", "warn", "Two choices (“" + name + "”). Keep the one you use."));
    if (row && row.optional) flags.push(flag("optional", "info", "Optional."));
    return flags;
  }

  // One ingredient line -> { raw, quantity, name, note, optional, flags, group }.  null when the line is empty.
  function parseIngredient(line, group) {
    const raw = str(line);
    let s = oneLine(normalizeFractions(raw))
      .replace(/^(?:[-*•◦▪▫●✓✔☐☑☒]+|\[[ xX]?\])\s*/, "")
      .replace(/^\d+[.)]\s+(?=\S)/, "")
      .replace(/\*\*|__/g, "").replace(/^[*_]+|[*_]+$/g, "")
      .trim();
    if (!s) return null;
    const out = { raw: oneLine(raw), quantity: "", name: "", note: "", optional: false, toTaste: false, group: group || "", flags: [] };
    // "(optional)" anywhere, or a trailing "optional"
    if (/\(\s*optional\s*\)|,\s*optional\b|\boptional\s*$/i.test(s)) { out.optional = true; s = s.replace(/\(\s*optional\s*\)|,\s*optional\b|\boptional\s*$/ig, "").trim(); }
    // juice / zest of N things
    let m = /^(juice|zest)\s+of\s+(.+)$/i.exec(s);
    let juiceOf = "";
    if (m) { juiceOf = m[1].toLowerCase(); s = m[2]; }
    const q = readQuantity(s);
    let rest = s, qtyText = "";
    if (q && q.vague && q.amount === null) {                // "some", "a few", "a couple of"
      qtyText = ""; rest = oneLine(s.replace(VAGUE_WORDS, ""));
      out.toTaste = false;
      out._vague = oneLine(s.slice(0, s.length - rest.length));
    } else if (q) { qtyText = formatQuantity(q); rest = q.rest; }
    // size adjectives belong to the name: "2 large eggs" -> eggs, note "large"
    let sizeAdj = "";
    const adj = new RegExp("^(" + SIZE_WORDS.join("|") + ")\\b\\s*", "i").exec(rest);
    if (adj && q) { sizeAdj = adj[1].toLowerCase(); rest = rest.slice(adj[0].length); }
    rest = rest.replace(/^of\s+/i, "");
    // text in brackets and after the first comma is a note ("chopped", "about 1.5 lb total")
    const notes = [];
    rest = rest.replace(/\(([^)]*)\)/g, function (all, inner) { if (oneLine(inner)) notes.push(oneLine(inner)); return " "; });
    const comma = rest.indexOf(",");
    if (comma !== -1) { const after = oneLine(rest.slice(comma + 1)); if (after) notes.push(after); rest = rest.slice(0, comma); }
    // "salt to taste", "olive oil for drizzling"
    const tt = TO_TASTE.exec(" " + rest);
    if (tt) { out.toTaste = true; rest = oneLine((" " + rest).slice(0, tt.index)); notes.push(oneLine(tt[1])); }
    if (!out.toTaste) { const nt = notes.join(", "); if (TO_TASTE.test(" " + nt)) out.toTaste = true; }
    let name = oneLine(rest).replace(/[.;:]+$/, "");
    if (juiceOf) name = (name || "") + " (" + juiceOf + ")";
    if (sizeAdj) notes.unshift(sizeAdj);
    if (q && q.range) { notes.push("range " + q.range[0] + "-" + q.range[1]); out.range = q.range; }
    if (out._vague) { notes.unshift(out._vague); out.vague = out._vague; }
    delete out._vague;
    out.quantity = qtyText;
    out.name = name.slice(0, NAME_MAX);
    out.note = oneLine(notes.join(", ")).slice(0, NAME_MAX);
    out.flags = analyzeRow(out);
    if (out.optional && !out.note) out.note = "optional"; else if (out.optional) out.note = oneLine(out.note + ", optional").slice(0, NAME_MAX);
    return out;
  }

  /* ---------------- sections, name, servings, times ---------------- */

  function stripMd(s) {
    return oneLine(str(s).replace(/^[^\p{L}\p{N}#*_>\-\u2022(\[]+/u, "").replace(/^#{1,6}\s*/, "").replace(/\*\*|__/g, "").replace(/^[*_`>]+|[*_`]+$/g, "").replace(/^[\s:]+|[\s:]+$/g, ""));
  }
  function isHeadingOf(line, re) { return re.test(stripMd(line).replace(/[:\-]+$/, "").trim()); }
  // "Sure! Here's a recipe:", "Enjoy!", "Let me know if you'd like…": the assistant talking, not the recipe
  const CHATTER = /^(?:sure|certainly|absolutely|of course|great|okay|ok|happy to|here(?:'s| is| are)|below is|this recipe|enjoy|hope (?:this|you)|let me know|feel free|would you like|want me to|i can also|bon app|if you(?:'d| would) like|tip:?\s*you can)\b/i;
  function isChatter(line) { const t = stripMd(line); return CHATTER.test(t) || (/!$/.test(t) && t.split(" ").length > 4); }
  const ING_HEAD = /^(?:the\s+)?ingredients?(?:\s+list)?(?:\s*\(.*\))?$|^what you(?:'ll| will)? need$|^you(?:'ll| will) need$|^shopping list$/i;
  const STEP_HEAD = /^(?:cooking\s+)?(?:instructions?|directions?|method|steps?|preparation|procedure|how to make(?: it)?|to make|assembly)$/i;
  const NOTE_HEAD = /^(?:notes?|tips?|storage|nutrition(?:al)?(?:\s+(?:info|information|facts))?(?:\s+per\s+serving)?|macros?|variations?|serving suggestions?|chef'?s? notes?)$/i;

  // "Serves 4", "Servings: 4", "Makes 12 muffins", "Yield: 6 servings", "Serves 4-6"
  // -> { servings, text, range } | null
  function readServings(line) {
    const s = oneLine(normalizeFractions(stripMd(line))).toLowerCase();
    let m = /^(?:servings?|serves|yields?|makes|portions?)(?:\s*[:\-]?\s*|\s+)(?:about\s+|approximately\s+|approx\.?\s+)?(\d+)(?:\s*(?:-|to)\s*(\d+))?\s*(.*)$/.exec(s);
    if (!m) m = /^(?:number of servings|serving size)\s*[:\-]?\s*(\d+)(?:\s*(?:-|to)\s*(\d+))?\s*(.*)$/.exec(s);
    if (!m) return null;
    const lo = Number(m[1]), hi = m[2] ? Number(m[2]) : 0, tail = oneLine(m[3] || "");
    if (!(lo >= 1) || lo > 200) return null;
    if (/^(?:minutes?|mins?|hours?|hrs?)\b/.test(tail)) return null;          // "Serves 4 minutes" is not servings
    return { servings: lo, range: hi > lo ? [lo, hi] : null, text: oneLine(line), tail: tail };
  }

  // "Prep time: 15 minutes", "Cook: 1 hr 10 min" -> { kind: "prep" | "cook" | "total", minutes }
  function readTime(line) {
    const s = oneLine(stripMd(line)).toLowerCase();
    const m = /^(prep(?:aration)?(?:\s+time)?|cook(?:ing)?(?:\s+time)?|total(?:\s+time)?|bake(?:\s+time)?)\s*[:\-]\s*(.+)$/.exec(s);
    if (!m) return null;
    let min = 0, any = false;
    const h = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/.exec(m[2]);
    const mm = /(\d+)\s*(?:minutes?|mins?|m)\b/.exec(m[2]);
    if (h) { min += Math.round(Number(h[1]) * 60); any = true; }
    if (mm) { min += Number(mm[1]); any = true; }
    if (!any && /^\d+$/.test(m[2].trim())) { min = Number(m[2].trim()); any = true; }
    if (!any || min <= 0 || min > 1440) return null;
    return { kind: /^prep/.test(m[1]) ? "prep" : /^total/.test(m[1]) ? "total" : "cook", minutes: min };
  }

  function titleFrom(lines) {
    const is = function (i) { return lines[i] !== undefined; };
    let seen = 0;
    for (let i = 0; i < lines.length && seen < 8; i++) {
      const raw = lines[i], t = stripMd(raw);
      if (!t) continue;
      seen++;
      if (isChatter(raw)) continue;
      const m = /^(?:recipe|title|name)\s*[:\-]\s*(.+)$/i.exec(t);
      if (m) return { name: oneLine(m[1]).slice(0, 70), at: i };
      const heading = isHeadingOf(raw, ING_HEAD) || isHeadingOf(raw, STEP_HEAD) || isHeadingOf(raw, NOTE_HEAD);
      if (/^#{1,3}\s/.test(raw.trim()) && !heading) return { name: t.slice(0, 70), at: i };
      if (/^\*\*[^*]+\*\*\s*$/.test(raw.trim().replace(/^[^\p{L}\p{N}#*]+/u, "")) && !heading && !readServings(t) && !readTime(t) && !/:$/.test(raw.trim().replace(/\*\*/g, ""))) return { name: t.slice(0, 70), at: i };
      if (heading || readServings(t) || readTime(t)) return null;
      if (t.length <= 70 && !/^\d/.test(t) && !/[.!?:]$/.test(t) && !/^[-*\u2022]/.test(raw.trim())) return { name: t, at: i };
      return null;
    }
    return null;
  }

  /* ---------------- the whole text ---------------- */

  function cleanStep(line) {
    return oneLine(normalizeFractions(line))
      .replace(/^(?:[-*•◦▪]+|\[[ xX]?\])\s*/, "")
      .replace(/^(?:step\s*)?\d+\s*[.):\-]\s*/i, "")
      .replace(/\*\*|__/g, "").trim();
  }

  // The pasted text -> { ok, name, servings, servingsRange, servingsNote, prepMin, cookMin, ingredients, steps, notes, flags, counts }.
  function parse(text) {
    const src = str(text).slice(0, TEXT_MAX).replace(/\r\n?/g, "\n");
    const lines = src.split("\n");
    const out = { ok: false, name: "", servings: null, servingsRange: null, servingsNote: "", prepMin: 0, cookMin: 0, ingredients: [], steps: [], notes: [], flags: [], counts: { ingredients: 0, flagged: 0, steps: 0 } };
    if (!oneLine(src)) { out.flags.push(flag("empty", "warn", "Paste a recipe first.")); return out; }

    const title = titleFrom(lines);
    if (title) {
      out.name = title.name;
      const inTitle = /\(\s*(serves|makes|yields?|servings?)\s*:?\s*(\d+)[^)]*\)\s*$/i.exec(out.name);
      if (inTitle) { out.name = oneLine(out.name.replace(inTitle[0], "")); out.servings = Number(inTitle[2]); }
    }
    let section = "", group = "";
    const meta = function (seg) {
      const t2 = stripMd(seg);
      const sv2 = readServings(t2);
      if (sv2 && out.servings === null && !out.servingsRange) { if (sv2.range) { out.servingsRange = sv2.range; out.servingsNote = sv2.text; } else { out.servings = sv2.servings; if (sv2.tail && !/^servings?$|^portions?$|^people$|^persons?$|^adults?$/.test(sv2.tail)) out.servingsNote = sv2.text; } return; }
      const tm2 = readTime(t2);
      if (tm2) { if (tm2.kind === "prep") out.prepMin = tm2.minutes; else if (tm2.kind === "cook") out.cookMin = tm2.minutes; else if (!out.cookMin) out.cookMin = tm2.minutes; }
    };
    let sawIngHead = false;
    const pendingLoose = [];                                    // lines before any heading: sorted by what they look like
    lines.forEach(function (rawLine, idx) {
      const line = rawLine.replace(/\s+$/, ""), t = stripMd(line);
      if (!t) return;
      if (title && idx === title.at) return;
      if (/^[-_*=]{3,}$/.test(t)) return;
      if (isChatter(line)) return;
      // several facts on one line: "Prep Time: 10 min | Cook Time: 40 min"
      if (/\|/.test(t) && (readTime(t.split("|")[0]) || readServings(t.split("|")[0]) || readTime(t.split("|").slice(-1)[0]) || readServings(t.split("|").slice(-1)[0]))) {
        t.split("|").forEach(function (seg) { meta(seg); });
        return;
      }
      // "Nutrition (per serving): ~320 calories", "Notes: keeps 3 days": a heading with its text on the same line
      const inline = /^(notes?|tips?|storage|nutrition(?:al)?(?:\s+(?:info|information|facts))?(?:\s*\([^)]*\))?|macros?)\s*:\s*(.+)$/i.exec(t);
      if (inline) { out.notes.push(cleanStep(inline[2])); section = "note"; return; }
      // headings
      if (isHeadingOf(line, ING_HEAD)) { section = "ing"; sawIngHead = true; group = ""; return; }
      if (isHeadingOf(line, STEP_HEAD)) { section = "step"; group = ""; return; }
      if (isHeadingOf(line, NOTE_HEAD)) { section = "note"; group = ""; return; }
      // meta lines can be anywhere
      const sv = readServings(t);
      if (sv && out.servings === null && !out.servingsRange) {
        if (sv.range) { out.servingsRange = sv.range; out.servingsNote = sv.text; }
        else { out.servings = sv.servings; if (sv.tail && !/^servings?$|^portions?$|^people$|^persons?$|^adults?$/.test(sv.tail)) out.servingsNote = sv.text; }
        return;
      }
      const tm = readTime(t);
      if (tm) { if (tm.kind === "prep") out.prepMin = tm.minutes; else if (tm.kind === "cook") out.cookMin = tm.minutes; else if (!out.cookMin) out.cookMin = tm.minutes; return; }
      if (section === "note") { out.notes.push(cleanStep(line)); return; }
      if (section === "step") { const st = cleanStep(line); if (st) out.steps.push(st); return; }
      if (section === "ing") {
        // "For the sauce:" style sub-headings
        const withColon = oneLine(line).replace(/\*\*|__/g, "").replace(/^#{1,6}\s*/, "").replace(/^[-*\u2022]\s+/, "").trim();
        if (/^(?:for\s+(?:the\s+)?[^:]+|[a-z][a-z' &/-]{2,30})\s*:\s*$/i.test(withColon) && !readQuantity(withColon.replace(/:\s*$/, ""))) { group = withColon.replace(/^for\s+(?:the\s+)?/i, "").replace(/\s*:\s*$/, ""); return; }
        const ing = parseIngredient(line, group);
        if (ing && (ing.name || ing.quantity)) out.ingredients.push(ing);
        return;
      }
      pendingLoose.push(line);
    });

    // text before any heading (or a paste with no headings at all): amounts at the start are ingredients, sentences are steps
    if (pendingLoose.length) {
      pendingLoose.forEach(function (line) {
        const t = stripMd(line);
        const looksLikeAmount = !!readQuantity(cleanStep(line).replace(/^\d+[.)]\s*/, "")) && /^(?:[-*•]\s*)?(?:\d|[½¼¾⅓⅔]|a\s|an\s|one\s|half\s)/i.test(oneLine(line));
        const sentence = t.length > 70 || /[.!?]$/.test(t) || /^(?:step\s*)?\d+[.)]\s+[A-Z]/.test(t);
        if (looksLikeAmount && !sentence && !sawIngHead) { const ing = parseIngredient(line, ""); if (ing && (ing.name || ing.quantity)) out.ingredients.push(ing); }
        else if (sentence || /^[-*•]\s/.test(line.trim())) { const st = cleanStep(line); if (st) out.steps.push(st); }
        else if (!out.name) out.name = t.slice(0, 70);
      });
    }

    if (out.ingredients.length > MAX_INGREDIENTS) { out.ingredients = out.ingredients.slice(0, MAX_INGREDIENTS); out.flags.push(flag("too-many", "warn", "Only the first " + MAX_INGREDIENTS + " ingredients were kept.")); }
    if (out.steps.length > MAX_STEPS) out.steps = out.steps.slice(0, MAX_STEPS);
    if (!out.ingredients.length) out.flags.push(flag("no-ingredients", "warn", "No ingredients were found. Look for a list with amounts, like “2 cups rice”, or add them below."));
    if (!out.name) out.flags.push(flag("no-name", "warn", "No recipe name was found. Give it one."));
    if (out.servings === null) out.flags.push(flag("no-servings", "warn", out.servingsRange ? "The text says “" + out.servingsNote + "”. Choose how many servings this batch makes." : "The text doesn't say how many servings this makes. Choose the number for this batch."));
    else if (out.servingsNote) out.flags.push(flag("servings-note", "info", "The text says “" + out.servingsNote + "”. Change the servings if one serving is more than one of those."));
    out.counts = { ingredients: out.ingredients.length, flagged: out.ingredients.filter(function (i) { return i.flags.some(function (f) { return f.level === "warn"; }); }).length, steps: out.steps.length };
    out.ok = out.ingredients.length > 0;
    return out;
  }

  /* ---------------- into a recipe ---------------- */

  // Steps as the text a recipe keeps: one per line, numbered when there is more than one.
  function stepsText(steps) {
    const list = (steps || []).map(oneLine).filter(Boolean);
    return list.length > 1 ? list.map(function (s, i) { return (i + 1) + ". " + s; }).join("\n") : (list[0] || "");
  }

  // rows: [{ name, quantity, note, optional?, nutrition? }] edited in the screen. opts { name, servings, steps, prepMin, cookMin, estimate(name, quantity) -> {calories,...}|{error} }
  // -> { ok, recipe, errors } for jarvisNutritionRecipes (id and times are added when it is saved)
  function toRecipe(rows, opts) {
    const o = opts || {}, errors = [];
    const name = oneLine(o.name).slice(0, 70), servings = Math.round(num(o.servings));
    if (!name) errors.push("Give the recipe a name.");
    if (!(servings >= 1 && servings <= 100)) errors.push("Choose how many servings this makes (1 to 100).");
    const ingredients = [];
    (rows || []).forEach(function (r) {
      const n = oneLine(r && r.name).slice(0, NAME_MAX);
      if (!n) return;
      const ing = { name: n, quantity: oneLine(r.quantity).slice(0, 40), calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
      if (oneLine(r.note)) ing.note = oneLine(r.note).slice(0, NAME_MAX);
      const nu = r.nutrition && typeof r.nutrition === "object" ? r.nutrition : null;
      if (nu && !nu.error) {
        ["calories", "protein", "carbs", "fat", "fiber"].forEach(function (k) { const v = num(nu[k]); if (v > 0) ing[k] = round(v, 3); });
        if (nu.estimated) ing.est = true;
        if (nu.state === "raw" || nu.state === "cooked" || nu.state === "packaged") ing.state = nu.state;
      } else if (typeof o.estimate === "function" && ing.quantity) {
        const e = o.estimate(n, ing.quantity);
        if (e && !e.error) { ing.calories = e.calories || 0; ing.protein = e.protein || 0; ing.carbs = e.carbs || 0; ing.fat = e.fat || 0; ing.est = true; if (e.state) ing.state = e.state; }
      }
      ingredients.push(ing);
    });
    if (!ingredients.length) errors.push("Add at least one ingredient.");
    if (errors.length) return { ok: false, errors: errors };
    const recipe = { name: name, servings: servings, instructions: stepsText(o.steps), ingredients: ingredients };
    if (num(o.prepMin) > 0) recipe.prepMin = Math.min(1440, Math.round(num(o.prepMin)));
    if (num(o.cookMin) > 0) recipe.cookMin = Math.min(1440, Math.round(num(o.cookMin)));
    return { ok: true, recipe: recipe, errors: [] };
  }

  // How a saved recipe's ingredient reads back as an editable row (so a saved recipe can be edited in the same screen).
  function rowFromIngredient(ing) {
    const i = ing || {}, row = { name: oneLine(i.name), quantity: oneLine(i.quantity), note: oneLine(i.note), optional: /\boptional\b/i.test(i.note || "") };
    row.flags = analyzeRow(row);
    return row;
  }
  // steps text back into lines for editing
  function stepsFromText(text) { return str(text).split("\n").map(cleanStep).filter(Boolean); }

  return {
    parse: parse, parseIngredient: parseIngredient, analyzeRow: analyzeRow, readQuantity: readQuantity, formatQuantity: formatQuantity, readServings: readServings, readTime: readTime,
    toRecipe: toRecipe, stepsText: stepsText, stepsFromText: stepsFromText, rowFromIngredient: rowFromIngredient, unitWord: unitWord,
    UNIT_WORDS: UNIT_WORDS, MAX_INGREDIENTS: MAX_INGREDIENTS
  };
});
