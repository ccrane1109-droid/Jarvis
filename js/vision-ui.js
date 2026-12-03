/* ==========================================================================
   JARVIS — Vision Board (the screen): the card at the top of Planning › Habits › Progress › Goals, the full-screen viewer, and
   the small preview on Home. The rules and the storage shapes are in vision-logic.js.

   What you can do: look at the board large; tap it to see it full screen (with zoom); add pictures from your photos or camera,
   replace one, caption it, choose which one Home previews, reorder and remove them (Undo for a few seconds); write your five-year
   vision and its target date; see how long is left and your long-term goals with their progress; fold the card away.

   Pictures are shrunk on this phone before they are saved (longest side 1600 px, about 350 KB at most) and stored in the app's own
   storage, which is backed up to your account like the rest of your data, so the board is the same on every device you sign in on.
   If the phone has no room left the picture is not added and the screen says so. Nothing is reported as saved unless it was.
   ========================================================================== */

(function () {
  "use strict";

  const V = window.JarvisVisionLogic;
  if (!V) return;
  const K = V.KEYS;
  const UNDO_MS = 8000;

  let board = V.readBoard(null), images = [], data = {}, ui = { folded: false };
  let started = false, editing = false, active = "", confirmRemove = "", status = "", statusTone = "", busy = false, fileMode = "add", undo = null, undoTimer = 0;
  let viewer = null, viewerIndex = 0, zoomed = false, lastFocus = null;

  function $(id) { return document.getElementById(id); }
  function core() { return window.JarvisCore; }
  function esc(s) { return core().escapeHtml(s); }
  function now() { return Date.now(); }
  function today() { return core().todayISODate(); }

  /* ---------------- storage ---------------- */

  function readKey(key, fallback) { try { const v = window.localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch (e) { return fallback; } }
  function writeKey(key, value) { return core().saveJSON(key, value); }
  function load() {
    board = V.readBoard(readKey(K.board, null));
    const rawImgs = readKey(K.images, []), rawData = readKey(K.data, {});
    images = Array.isArray(rawImgs) ? rawImgs : [];
    data = rawData && typeof rawData === "object" && !Array.isArray(rawData) ? rawData : {};
    const ui0 = readKey(K.ui, {});
    ui = { folded: !!(ui0 && ui0.folded) };
    const seeded = V.seed(board, images);
    if (seeded.seeded) { board = seeded.board; images = seeded.images; writeKey(K.images, images); writeKey(K.board, board); }
    // markers older than 30 days, and the empty data of pictures that are gone
    const p = V.purge(images, data, now());
    if (p.images.length !== images.length || Object.keys(p.data).length !== Object.keys(data).length) { images = p.images; data = p.data; writeKey(K.images, images); writeKey(K.data, data); }
  }
  function changed() { try { document.dispatchEvent(new CustomEvent("jarvis-vision-changed")); } catch (e) { /* nothing is listening */ } }
  function list() { return V.readImages(images); }
  function activeImage() {
    const l = list();
    return l.filter(function (r) { return r.id === active; })[0] || V.primary(board, images) || l[0] || null;
  }
  function srcOf(img, thumb) {
    if (!img) return "";
    if (img.builtin) return thumb && img.builtin === V.BUILTIN.builtin ? V.BUILTIN.thumb : img.builtin;
    return V.dataFor(data, img.id);
  }
  function label(img) { return img ? (img.caption || img.name || "Vision board picture") : "Vision board"; }
  function fmtDate(d) { return V.isDate(d) ? new Date(d + "T12:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : ""; }

  function say(text, tone) {
    status = text || ""; statusTone = tone || "";
    const el = $("vbStatus"); if (el) { el.textContent = status; el.className = "vb-status" + (statusTone ? " vb-" + statusTone : ""); }
  }

  /* ---------------- drawing the card in Goals ---------------- */

  function goalsHtml() {
    const h = window.JarvisHabits && window.JarvisHabits.getGoals ? window.JarvisHabits : null;
    const goals = V.longTermGoals(h ? h.getGoals() : [], today(), 3);
    if (!goals.length) return '<p class="vb-muted">No long-term goals yet. Describe one to JARVIS and it becomes a SMART goal with a plan behind it.</p>';
    return '<ul class="vb-goals">' + goals.map(function (g) {
      return '<li class="vb-goal"><div class="vb-goal-row"><span class="vb-goal-name">' + esc(g.name) + (g.ai ? ' <span class="vb-ai" title="Made with JARVIS AI">AI</span>' : '') + '</span>' +
        '<span class="vb-goal-pct">' + (g.pct === null ? "No progress data yet" : g.pct + "%") + '</span></div>' +
        '<div class="vb-bar" aria-hidden="true"><span style="width:' + (g.pct === null ? 0 : g.pct) + '%"></span></div>' +
        (g.due ? '<span class="vb-goal-due">Due ' + esc(fmtDate(g.due)) + '</span>' : '') + '</li>';
    }).join("") + '</ul>';
  }

  function statementHtml() {
    if (editing) {
      return '<form class="vb-form" id="vbEditForm" novalidate>' +
        '<label class="vb-label" for="vbStatement">My five-year vision</label>' +
        '<textarea id="vbStatement" class="vb-input" rows="5" maxlength="' + V.STATEMENT_MAX + '" placeholder="In five years, I…">' + esc(board.statement) + '</textarea>' +
        '<label class="vb-label" for="vbTarget">Target date</label>' +
        '<input type="date" id="vbTarget" class="vb-input" value="' + esc(board.targetDate) + '">' +
        '<p class="vb-error" id="vbFormError" role="alert"></p>' +
        '<div class="vb-row"><button type="submit" class="btn btn-primary">Save</button><button type="button" class="btn btn-secondary" data-vb="cancel-edit">Cancel</button></div></form>';
    }
    const cd = V.countdown(board.targetDate, today());
    return '<div class="vb-vision">' +
      (board.statement ? '<p class="vb-statement">' + esc(board.statement) + '</p>' : '<p class="vb-muted">Write the vision these pictures stand for, and the date you are aiming for.</p>') +
      (board.targetDate ? '<p class="vb-target"><strong>Target:</strong> ' + esc(fmtDate(board.targetDate)) + (cd.label ? ' · <span class="vb-count vb-' + cd.tone + '">' + esc(cd.label) + '</span>' : '') + '</p>' : '') +
      '<button type="button" class="vb-link" data-vb="edit">' + (board.statement || board.targetDate ? "Edit vision" : "Write my vision") + '</button></div>';
  }

  function render() {
    const root = $("vbRoot");
    if (!root) return;
    const l = list(), img = activeImage();
    if (img) active = img.id;
    const primaryId = (V.primary(board, images) || {}).id;
    const keepFocus = document.activeElement && root.contains(document.activeElement) ? document.activeElement.getAttribute("data-vb") || document.activeElement.id : "";
    let h = '<div class="vb-head"><h2 class="vb-title" id="vbTitle">Vision Board</h2>' +
      '<button type="button" class="vb-fold" id="vbFold" data-vb="fold" aria-expanded="' + (ui.folded ? "false" : "true") + '" aria-controls="vbBody">' + (ui.folded ? "Show" : "Hide") + '</button></div>';
    if (ui.folded) {
      const p = V.primary(board, images);
      h += '<div id="vbBody" class="vb-folded">' + (p && srcOf(p, true) ? '<img class="vb-mini" alt="" src="' + esc(srcOf(p, true)) + '">' : '') +
        '<p class="vb-folded-text">' + esc(board.statement ? board.statement.slice(0, 120) + (board.statement.length > 120 ? "…" : "") : "Your vision board is hidden.") + '</p></div>';
      root.innerHTML = h; return;
    }
    h += '<div id="vbBody">';
    if (!l.length) {
      // no pictures (you removed them all): the vision and the long-term goals are still shown
      h += '<div class="vb-main"><div class="vb-media"><p class="vb-muted">No pictures yet. Add the images that remind you why you work.</p></div><div class="vb-side">' + statementHtml() + '<h3 class="vb-sub">Long-term goals</h3>' + goalsHtml() + '</div></div>';
    } else if (img) {
      const src = srcOf(img, false);
      h += '<div class="vb-main"><div class="vb-media">' +
        (src ? '<button type="button" class="vb-hero" data-vb="view" aria-label="View full screen: ' + esc(label(img)) + '"><img class="vb-img" alt="' + esc(label(img)) + '" src="' + esc(src) + '" width="' + (img.w || 1122) + '" height="' + (img.h || 1402) + '"></button><span class="vb-hint">Tap the picture to see it full screen</span>'
          : '<div class="vb-hero vb-missing" role="img" aria-label="Picture not on this device yet"><p>This picture is still syncing to this device.</p></div>') +
        '</div><div class="vb-side">' + statementHtml() + '<h3 class="vb-sub">Long-term goals</h3>' + goalsHtml() + '</div></div>';
      h += '<div class="vb-thumbs" role="group" aria-label="Pictures on the board">' + l.map(function (r) {
        const t = srcOf(r, true);
        return '<button type="button" class="vb-thumb' + (r.id === img.id ? ' is-active' : '') + '" data-vb="pick" data-id="' + esc(r.id) + '" aria-label="' + esc(label(r)) + (r.id === primaryId ? ", shown on Home" : "") + '" aria-pressed="' + (r.id === img.id ? "true" : "false") + '">' +
          (t ? '<img alt="" src="' + esc(t) + '">' : '<span class="vb-thumb-empty">…</span>') + (r.id === primaryId ? '<span class="vb-home-dot" title="Shown on Home"></span>' : '') + '</button>';
      }).join("") + '</div>';
      h += '<div class="vb-caption"><label class="vb-label" for="vbCaption">Caption</label><input type="text" id="vbCaption" class="vb-input" maxlength="' + V.CAPTION_MAX + '" value="' + esc(img.caption) + '" placeholder="What this picture reminds me of"></div>';
      const idx = l.findIndex(function (r) { return r.id === img.id; });
      h += '<div class="vb-actions">' +
        '<button type="button" class="btn btn-secondary" data-vb="replace"' + (busy ? " disabled" : "") + '>Replace picture</button>' +
        (img.id !== primaryId ? '<button type="button" class="btn btn-secondary" data-vb="primary">Show on Home</button>' : '') +
        (idx > 0 ? '<button type="button" class="btn btn-secondary" data-vb="left" aria-label="Move picture earlier">←</button>' : '') +
        (idx < l.length - 1 ? '<button type="button" class="btn btn-secondary" data-vb="right" aria-label="Move picture later">→</button>' : '') +
        (confirmRemove === img.id ? '<span class="vb-confirm" role="group" aria-label="Remove this picture?"><span>Remove it?</span><button type="button" class="btn btn-secondary vb-danger" data-vb="remove-yes">Remove</button><button type="button" class="btn btn-secondary" data-vb="remove-no">Keep</button></span>'
          : '<button type="button" class="btn btn-secondary" data-vb="remove">Remove</button>') + '</div>';
    }
    h += '<div class="vb-add"><button type="button" class="btn btn-primary" data-vb="add"' + (busy ? " disabled" : "") + '>' + (busy ? "Adding…" : "Add picture") + '</button>' +
      '<span class="vb-muted">' + l.length + ' of ' + V.MAX_IMAGES + ' pictures</span></div>';
    h += '<input type="file" id="vbFile" class="visually-hidden" accept="image/*" tabindex="-1" aria-label="Choose a picture">';
    h += '<p class="vb-status' + (statusTone ? " vb-" + statusTone : "") + '" id="vbStatus" role="status" aria-live="polite">' + esc(status) + '</p>';
    if (undo) h += '<div class="vb-undo" role="status"><span>' + esc(undo.text) + '</span><button type="button" class="vb-link" data-vb="undo">Undo</button></div>';
    h += '</div>';
    root.innerHTML = h;
    if (keepFocus) { const t = root.querySelector('[data-vb="' + keepFocus + '"]') || document.getElementById(keepFocus); if (t && t.focus) t.focus(); }
  }

  /* ---------------- Home preview ---------------- */

  function renderHome() {
    const card = $("hmVisionCard"), root = $("hmVisionBody");
    if (!card || !root) return;
    const p = V.primary(board, images);
    if (!p) { card.classList.add("hidden"); return; }
    card.classList.remove("hidden");
    const src = srcOf(p, true), cd = V.countdown(board.targetDate, today());
    root.innerHTML = (src ? '<button type="button" class="hm-vision-thumb" data-vb-home="view" aria-label="View my vision board full screen"><img alt="" src="' + esc(src) + '"></button>' : '') +
      '<div class="hm-vision-text">' +
      (board.statement ? '<p class="hm-vision-statement">' + esc(board.statement) + '</p>' : '<p class="hm-vision-statement hm-muted">Why you do this: add your vision.</p>') +
      (cd.label ? '<p class="hm-vision-count">' + esc(cd.label) + '</p>' : '') +
      '<button type="button" class="btn btn-secondary hm-vision-open" data-vb-home="open">Open Vision Board</button></div>';
  }

  /* ---------------- adding pictures ---------------- */

  function decode(file) {
    const viaImage = function () {
      return new Promise(function (resolve, reject) {
        const url = URL.createObjectURL(file), im = new Image();
        im.onload = function () { URL.revokeObjectURL(url); resolve({ source: im, w: im.naturalWidth, h: im.naturalHeight }); };
        im.onerror = function () { URL.revokeObjectURL(url); reject(new Error("decode")); };
        im.src = url;
      });
    };
    if (window.createImageBitmap) {
      return window.createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bmp) { return { source: bmp, w: bmp.width, h: bmp.height, bmp: bmp }; }, viaImage);
    }
    return viaImage();
  }
  // -> Promise<{ dataUrl, w, h }>; rejects with { code: "format" | "size" }
  function compress(file) {
    return decode(file).then(function (d) {
      if (!(d.w > 0 && d.h > 0)) throw { code: "format" };
      const base = V.fitSize(d.w, d.h, V.MAX_EDGE);
      for (let i = 0; i < V.ATTEMPTS.length; i++) {
        const a = V.ATTEMPTS[i], w = Math.max(1, Math.round(base.w * a[0])), h = Math.max(1, Math.round(base.h * a[0]));
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const g = c.getContext("2d"); g.fillStyle = "#ffffff"; g.fillRect(0, 0, w, h); g.drawImage(d.source, 0, 0, w, h);
        const url = c.toDataURL("image/jpeg", a[1]);
        if (url.indexOf("data:image/jpeg") === 0 && url.length <= V.MAX_DATA_CHARS) { if (d.bmp && d.bmp.close) d.bmp.close(); return { dataUrl: url, w: w, h: h }; }
      }
      if (d.bmp && d.bmp.close) d.bmp.close();
      throw { code: "size" };
    });
  }
  function nameOf(file) { return String(file && file.name ? file.name : "Picture").replace(/\.[A-Za-z0-9]+$/, "").slice(0, V.CAPTION_MAX) || "Picture"; }

  function handleFile(file) {
    if (!file) return;
    const mode = fileMode, target = mode === "replace" ? active : "";
    if (!/^image\//.test(file.type || "") && !/\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name || "")) { say("That file isn't a picture.", "error"); return; }
    busy = true; say("Preparing the picture…"); render();
    compress(file).then(function (c) {
      const t = now(), oldImages = images, oldData = data;
      let nextImages, id = target;
      if (mode === "replace" && target) {
        nextImages = V.replaceImage(images, target, { name: nameOf(file), w: c.w, h: c.h }, t);
      } else {
        id = core().uid("vb");
        const add = V.addImage(images, { id: id, name: nameOf(file), w: c.w, h: c.h }, t);
        if (!add.ok) throw { code: "limit", message: add.error };
        nextImages = add.images;
      }
      const nextData = V.addData(data, id, c.dataUrl, t);
      if (!writeKey(K.data, nextData)) throw { code: "room" };
      if (!writeKey(K.images, nextImages)) { writeKey(K.data, oldData); throw { code: "room" }; }
      data = nextData; images = nextImages; active = id; confirmRemove = "";
      undo = { text: mode === "replace" ? "Picture replaced." : "Picture added.", restore: function () { images = oldImages; data = oldData; writeKey(K.images, images); writeKey(K.data, data); active = ""; changed(); } };
      armUndo();
      busy = false; say(""); render(); renderHome(); changed();
    }).catch(function (err) {
      busy = false;
      const code = err && err.code;
      say(code === "limit" ? err.message : code === "room" ? "There isn't enough room on this phone to keep that picture. Remove one you don't need and try again." :
        code === "size" ? "That picture is too large to keep, even after shrinking it. Try a smaller one." : "That picture couldn't be read. Try a JPEG or PNG.", "error");
      render();
    });
  }

  function armUndo() { window.clearTimeout(undoTimer); undoTimer = window.setTimeout(function () { undo = null; render(); }, UNDO_MS); }

  /* ---------------- actions ---------------- */

  function persistImages(next, text, restoreList) {
    const prev = images;
    if (!writeKey(K.images, next)) { say("This phone couldn't save that change.", "error"); render(); return false; }
    images = next;
    if (text) { undo = { text: text, restore: function () { images = restoreList || prev; writeKey(K.images, images); changed(); } }; armUndo(); }
    changed(); return true;
  }
  function act(a, el) {
    const t = now(), img = activeImage();
    switch (a) {
      case "fold": ui.folded = !ui.folded; writeKey(K.ui, ui); render(); break;
      case "view": openViewer(img ? img.id : ""); break;
      case "pick": active = el.getAttribute("data-id") || active; confirmRemove = ""; render(); break;
      case "edit": editing = true; render(); { const x = $("vbStatement"); if (x) x.focus(); } break;
      case "cancel-edit": editing = false; render(); break;
      case "add": fileMode = "add"; { const f = $("vbFile"); if (f) { f.value = ""; f.click(); } } break;
      case "replace": fileMode = "replace"; { const f = $("vbFile"); if (f) { f.value = ""; f.click(); } } break;
      case "primary":
        if (img) { const nb = V.setPrimary(board, img.id, t); if (writeKey(K.board, nb)) { board = nb; say("This picture now shows on Home.", "ok"); render(); renderHome(); changed(); } else say("This phone couldn't save that change.", "error"); }
        break;
      case "left": case "right":
        if (img) { const next = V.move(images, img.id, a === "left" ? -1 : 1, t); if (persistImages(next)) render(); }
        break;
      case "remove": confirmRemove = img ? img.id : ""; render(); break;
      case "remove-no": confirmRemove = ""; render(); break;
      case "remove-yes":
        if (img) {
          const oldData = data, id = img.id, before = images;
          const next = V.removeImage(images, id, t), nd = V.clearData(data, id, t);
          if (!writeKey(K.data, nd)) { say("This phone couldn't save that change.", "error"); render(); break; }
          if (!writeKey(K.images, next)) { writeKey(K.data, oldData); say("This phone couldn't save that change.", "error"); render(); break; }
          images = next; data = nd; confirmRemove = ""; active = "";
          // the removed picture's data is gone from storage; Undo puts it back
          undo = { text: "Picture removed.", restore: function () { images = V.restoreImage(before, id, now()); data = oldData; writeKey(K.images, images); writeKey(K.data, data); active = id; changed(); } };
          armUndo(); render(); renderHome(); changed();
        }
        break;
      case "undo": if (undo) { const u = undo; undo = null; window.clearTimeout(undoTimer); u.restore(); render(); renderHome(); } break;
      default: break;
    }
  }

  function saveVision(e) {
    e.preventDefault();
    const r = V.setStatement(board, $("vbStatement").value, $("vbTarget").value, now()), err = $("vbFormError");
    if (!r.ok) { if (err) err.textContent = r.error; return; }
    if (!writeKey(K.board, r.board)) { if (err) err.textContent = "This phone couldn't save that. Try again."; return; }
    board = r.board; editing = false; say("Vision saved.", "ok"); render(); renderHome(); changed();
  }

  /* ---------------- full-screen viewer ---------------- */

  function viewerHtml() {
    const l = list(), img = l[viewerIndex];
    if (!img) return "";
    const src = srcOf(img, false);
    return '<div class="vb-vtop"><span class="vb-vcount" aria-live="polite">' + (viewerIndex + 1) + ' of ' + l.length + '</span>' +
      '<span class="vb-vbtns"><button type="button" class="vb-vbtn" data-vv="zoom" aria-pressed="' + (zoomed ? "true" : "false") + '">' + (zoomed ? "Fit" : "Zoom") + '</button>' +
      '<button type="button" class="vb-vbtn" data-vv="close" aria-label="Close full screen view">Close</button></span></div>' +
      '<div class="vb-vscroll' + (zoomed ? ' is-zoomed' : '') + '" tabindex="0" aria-label="Picture, scrollable when zoomed">' +
      (src ? '<img class="vb-vimg" alt="' + esc(label(img)) + '" src="' + esc(src) + '">' : '<p class="vb-vmissing">This picture is still syncing to this device.</p>') + '</div>' +
      '<div class="vb-vbottom">' + (img.caption ? '<p class="vb-vcaption">' + esc(img.caption) + '</p>' : '') +
      (l.length > 1 ? '<span class="vb-vnav"><button type="button" class="vb-vbtn" data-vv="prev"' + (viewerIndex === 0 ? " disabled" : "") + ' aria-label="Previous picture">←</button><button type="button" class="vb-vbtn" data-vv="next"' + (viewerIndex >= l.length - 1 ? " disabled" : "") + ' aria-label="Next picture">→</button></span>' : '') + '</div>';
  }
  function openViewer(id) {
    const l = list(); if (!l.length) return;
    viewerIndex = Math.max(0, l.findIndex(function (r) { return r.id === id; }));
    if (viewerIndex < 0) viewerIndex = 0;
    zoomed = false; lastFocus = document.activeElement;
    if (!viewer) {
      viewer = document.createElement("div"); viewer.id = "vbViewer"; viewer.className = "vb-viewer"; viewer.setAttribute("role", "dialog"); viewer.setAttribute("aria-modal", "true"); viewer.setAttribute("aria-label", "Vision board, full screen");
      viewer.addEventListener("click", function (e) {
        const b = e.target.closest("[data-vv]"); if (!b) { if (e.target === viewer) closeViewer(); return; }
        const v = b.getAttribute("data-vv"), n = list().length;
        if (v === "close") closeViewer();
        else if (v === "zoom") { zoomed = !zoomed; redrawViewer("zoom"); }
        else if (v === "prev" && viewerIndex > 0) { viewerIndex--; zoomed = false; redrawViewer("prev"); }
        else if (v === "next" && viewerIndex < n - 1) { viewerIndex++; zoomed = false; redrawViewer("next"); }
      });
      document.body.appendChild(viewer);
    }
    viewer.hidden = false; document.body.classList.add("vb-lock");
    redrawViewer("close");
  }
  function redrawViewer(focusKey) {
    if (!viewer) return;
    viewer.innerHTML = viewerHtml();
    const t = viewer.querySelector('[data-vv="' + focusKey + '"]:not([disabled])') || viewer.querySelector('[data-vv="close"]');
    if (t) t.focus();
  }
  function closeViewer() {
    if (!viewer || viewer.hidden) return;
    viewer.hidden = true; viewer.innerHTML = ""; document.body.classList.remove("vb-lock");
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  function viewerKeys(e) {
    if (!viewer || viewer.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); closeViewer(); return; }
    if (e.key === "ArrowRight" && viewerIndex < list().length - 1) { viewerIndex++; zoomed = false; redrawViewer("next"); }
    if (e.key === "ArrowLeft" && viewerIndex > 0) { viewerIndex--; zoomed = false; redrawViewer("prev"); }
    if (e.key === "Tab") {       // keep focus inside the dialog
      const f = Array.prototype.slice.call(viewer.querySelectorAll("button:not([disabled]), [tabindex='0']"));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  /* ---------------- navigation and start ---------------- */

  function openBoard() {
    const b = $("navBtnHabits"); if (b) b.click();
    const g = $("habitsSubNavGoals"); if (g) g.click();
    window.setTimeout(function () { const r = $("vbRoot"); if (r && r.scrollIntoView) r.scrollIntoView({ block: "start" }); }, 60);
  }

  function init() {
    if (started) return;
    started = true;
    load();
    const root = $("vbRoot");
    if (root) {
      root.addEventListener("click", function (e) { const b = e.target.closest("[data-vb]"); if (b && root.contains(b)) act(b.getAttribute("data-vb"), b); });
      root.addEventListener("submit", function (e) { if (e.target && e.target.id === "vbEditForm") saveVision(e); });
      root.addEventListener("change", function (e) {
        if (e.target && e.target.id === "vbFile") handleFile(e.target.files && e.target.files[0]);
        if (e.target && e.target.id === "vbCaption") {
          const img = activeImage();
          if (img) { const next = V.setCaption(images, img.id, e.target.value, now()); if (persistImages(next)) { say("Caption saved.", "ok"); render(); renderHome(); } }
        }
      });
    }
    const home = $("hmVisionCard");
    if (home) home.addEventListener("click", function (e) {
      const b = e.target.closest("[data-vb-home]"); if (!b) return;
      if (b.getAttribute("data-vb-home") === "view") { const p = V.primary(board, images); openViewer(p ? p.id : ""); } else openBoard();
    });
    document.addEventListener("keydown", viewerKeys);
    ["jarvis-goals-changed", "jarvis-habits-changed"].forEach(function (ev) { document.addEventListener(ev, function () { if (!editing) { render(); } }); });
    // the goals list is read when the Goals screen opens, and once more shortly after start (Habits loads its goals in the same step)
    const panel = $("habits-goals");
    if (panel && window.MutationObserver) new MutationObserver(function () { if (panel.classList.contains("active") && !editing) render(); }).observe(panel, { attributes: true, attributeFilter: ["class"] });
    window.setTimeout(function () { if (!editing) render(); }, 500);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) { renderHome(); } });
    render(); renderHome();
  }

  document.addEventListener("jarvis-ready-to-start", init);
  window.JarvisVision = {
    init: init, open: openBoard, view: function () { const p = V.primary(board, images); openViewer(p ? p.id : ""); },
    summary: function () { return { statement: board.statement, targetDate: board.targetDate, pictures: list().length }; },
    refresh: function () { load(); render(); renderHome(); }
  };
})();
