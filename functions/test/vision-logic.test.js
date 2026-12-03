"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const V = require("../../js/vision-logic.js");

const NOW = Date.UTC(2026, 11, 3, 15);

test("the board record reads safely and never invents a statement or date", () => {
  assert.deepEqual(V.readBoard(null), { statement: "", targetDate: "", seeded: false, primaryId: "", updatedAt: 0 });
  assert.deepEqual(V.readBoard("junk"), V.readBoard(null));
  const b = V.readBoard({ statement: "  Build   Gratiel\r\n", targetDate: "2031-12-01", seeded: true, primaryId: "x", updatedAt: 5, extra: 1 });
  assert.equal(b.statement, "Build   Gratiel");
  assert.equal(V.readBoard({ targetDate: "2031-13-40" }).targetDate, "", "an impossible date is not kept");
});

test("setting the vision checks its length and date and stamps the change", () => {
  const ok = V.setStatement({}, "In five years Gratiel is a brand people trust.", "2031-12-01", NOW);
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.board.statement, ok.board.targetDate, ok.board.updatedAt], ["In five years Gratiel is a brand people trust.", "2031-12-01", NOW]);
  assert.equal(V.setStatement({}, "x".repeat(801), "", NOW).ok, false);
  assert.match(V.setStatement({}, "ok", "2031-02-31", NOW).error, /valid target date/);
  assert.equal(V.setStatement({ seeded: true, primaryId: "a" }, "", "", NOW).board.primaryId, "a", "clearing the text keeps the rest of the record");
});

test("the first open adds the attached board as the first picture, once", () => {
  const s = V.seed(null, []);
  assert.equal(s.seeded, true);
  assert.equal(s.images.length, 1);
  assert.equal(s.images[0].id, "vb_builtin");
  assert.equal(s.images[0].builtin, "vision/gratiel-vision-board.jpg");
  assert.equal(s.board.primaryId, "vb_builtin");
  const again = V.seed(s.board, s.images);
  assert.equal(again.seeded, false);
  assert.equal(again.images.length, 1);
  // removed on purpose: it is not added back
  const removed = V.removeImage(s.images, "vb_builtin", NOW + 2);
  assert.equal(V.seed(s.board, removed).images.length, 1);
  assert.equal(V.readImages(removed).length, 0);
});

test("seeding never outranks what another device already has", () => {
  const s = V.seed(null, []);
  assert.equal(s.images[0].updatedAt, 0, "the built-in record has stamp 0");
  assert.equal(s.board.updatedAt, 0, "so does the board record, until you change something");
  // the merge rule used for the list and for the board: the higher stamp wins
  const B = require("../../js/backup-logic.js");
  const cloudBoard = { statement: "Real vision", targetDate: "2031-12-03", seeded: true, primaryId: "vb_1", updatedAt: 1000 };
  const mergedBoard = JSON.parse(B.mergeText("jarvisVisionBoard", JSON.stringify(s.board), JSON.stringify(cloudBoard)).text);
  assert.equal(mergedBoard.statement, "Real vision", "the real board is kept");
  const removed = [{ id: "vb_builtin", name: "x", deletedAt: 900, updatedAt: 900 }];
  const mergedList = JSON.parse(B.mergeText("jarvisVisionImages", JSON.stringify(s.images), JSON.stringify(removed)).text);
  assert.ok(mergedList.find((r) => r.id === "vb_builtin").deletedAt, "a removal made on another device is not undone by a fresh phone");
});

test("two devices that both seed end up with one built-in picture", () => {
  const a = V.seed(null, []).images, b = V.seed(null, a);
  assert.equal(b.images.length, 1, "an existing built-in record is kept, not doubled");
});

test("adding, captioning, replacing, moving and removing pictures", () => {
  let img = V.seed(null, []).images;
  const add = V.addImage(img, { id: "vb_1", name: "Goal house.jpg", w: 1200, h: 800 }, NOW + 1);
  assert.equal(add.ok, true);
  img = add.images;
  assert.deepEqual(V.readImages(img).map((r) => r.id), ["vb_builtin", "vb_1"]);
  img = V.setCaption(img, "vb_1", "  The   house  ", NOW + 2);
  assert.equal(V.readImages(img)[1].caption, "The house");
  img = V.replaceImage(img, "vb_builtin", { name: "New board.jpg", w: 900, h: 1200 }, NOW + 3);
  const rep = V.readImages(img)[0];
  assert.deepEqual([rep.id, rep.builtin, rep.w, rep.name], ["vb_builtin", "", 900, "New board.jpg"], "same place and id, no longer the shipped file");
  img = V.move(img, "vb_1", -1, NOW + 4);
  assert.deepEqual(V.readImages(img).map((r) => r.id), ["vb_1", "vb_builtin"]);
  img = V.removeImage(img, "vb_1", NOW + 5);
  assert.deepEqual(V.readImages(img).map((r) => r.id), ["vb_builtin"]);
  assert.ok(img.find((r) => r.id === "vb_1").deletedAt, "a marker remains so the removal can sync");
  img = V.restoreImage(img, "vb_1", NOW + 6);
  assert.equal(V.readImages(img).length, 2);
});

test("the board holds a limited number of pictures", () => {
  let img = V.seed(null, []).images;
  for (let i = 0; i < V.MAX_UPLOADED; i++) img = V.addImage(img, { id: "u" + i, name: "p", w: 10, h: 10 }, NOW + i).images;
  assert.equal(V.readImages(img).length, V.MAX_IMAGES);
  const over = V.addImage(img, { id: "x", name: "p", w: 1, h: 1 }, NOW);
  assert.equal(over.ok, false);
  assert.match(over.error, /holds 10 pictures/);
});

test("the primary picture falls back to the first when the chosen one is gone", () => {
  let img = V.addImage(V.seed(null, []).images, { id: "vb_1", name: "a", w: 1, h: 1 }, NOW + 1).images;
  assert.equal(V.primary({ primaryId: "vb_1" }, img).id, "vb_1");
  img = V.removeImage(img, "vb_1", NOW + 2);
  assert.equal(V.primary({ primaryId: "vb_1" }, img).id, "vb_builtin");
  assert.equal(V.primary({}, []), null);
});

test("picture data lives apart, is validated, and a removal empties it", () => {
  let d = V.addData({}, "vb_1", "data:image/jpeg;base64,AAAA", NOW);
  assert.equal(V.dataFor(d, "vb_1"), "data:image/jpeg;base64,AAAA");
  assert.equal(V.dataFor(d, "nope"), "");
  assert.equal(V.dataFor({ a: { data: "javascript:alert(1)" } }, "a"), "", "only image data URLs are ever used");
  d = V.clearData(d, "vb_1", NOW + 1);
  assert.deepEqual(d.vb_1, { data: "", updatedAt: NOW + 1 });
  assert.equal(V.dataFor(d, "vb_1"), "");
});

test("old markers and empty data are cleaned up after 30 days", () => {
  const old = NOW - 31 * 86400000, recent = NOW - 2 * 86400000;
  const imgs = [{ id: "a", deletedAt: old, updatedAt: old }, { id: "b", deletedAt: recent, updatedAt: recent }, { id: "c", updatedAt: NOW }];
  const data = { a: { data: "", updatedAt: old }, b: { data: "", updatedAt: recent }, c: { data: "data:image/jpeg;base64,AA", updatedAt: NOW }, z: { data: "data:image/jpeg;base64,BB", updatedAt: NOW } };
  const p = V.purge(imgs, data, NOW);
  assert.deepEqual(p.images.map((r) => r.id), ["b", "c"]);
  assert.deepEqual(Object.keys(p.data).sort(), ["b", "c", "z"], "a's empty entry is gone; z's real data is kept");
});

test("pictures are shrunk, never enlarged", () => {
  assert.deepEqual(V.fitSize(3200, 2400), { w: 1600, h: 1200 });
  assert.deepEqual(V.fitSize(1000, 1400), { w: 1000, h: 1400 });
  assert.deepEqual(V.fitSize(0, 5), { w: 0, h: 0 });
  assert.ok(V.ATTEMPTS.every((a, i, arr) => i === 0 || a[0] <= arr[i - 1][0] && a[1] <= arr[i - 1][1]), "each try is no bigger than the last");
});

test("the countdown says what is left in plain words", () => {
  assert.equal(V.countdown("2031-12-03", "2026-12-03").label, "5 years left");
  assert.equal(V.countdown("2031-02-20", "2026-12-03").label, "4 years, 2 months left");
  assert.equal(V.countdown("2026-12-20", "2026-12-03").label, "17 days left");
  assert.equal(V.countdown("2026-12-04", "2026-12-03").label, "1 day left");
  assert.equal(V.countdown("2026-12-03", "2026-12-03").label, "Target date is today");
  assert.equal(V.countdown("2026-01-01", "2026-12-03").tone, "past");
  assert.deepEqual(V.countdown("", "2026-12-03"), { label: "", tone: "none", days: null });
});

test("long-term goals are the open ones marked long-term or due a year or more away", () => {
  const goals = [
    { id: "g1", name: "Reach $100k", targetDate: "2028-12-01", hasNumericTarget: true, startValue: 0, currentValue: 25000, targetValue: 100000, trackMode: "numeric", smart: { specific: "x" } },
    { id: "g2", name: "Read 12 books", targetDate: "2027-12-20", trackMode: "manual", manualProgressPct: 40 },
    { id: "g3", name: "Finish essay", targetDate: "2026-12-20", trackMode: "manual", manualProgressPct: 10 },
    { id: "g4", name: "Done long goal", targetDate: "2029-01-01", completed: true, longTerm: true },
    { id: "g5", name: "Marked long", longTerm: true, trackMode: "manual", manualProgressPct: 0 }
  ];
  const out = V.longTermGoals(goals, "2026-12-03");
  assert.deepEqual(out.map((g) => g.id), ["g2", "g1", "g5"], "soonest due first; undated last; short and completed goals left out");
  assert.equal(out.find((g) => g.id === "g1").pct, 25);
  assert.equal(V.longTermGoals(goals, "2026-12-03", 1).length, 1);
  assert.deepEqual(V.longTermGoals(null, "2026-12-03"), []);
});
