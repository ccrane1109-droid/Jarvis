/* ==========================================================================
   JARVIS — a small menu sheet shared by the simplified sections (Workout, Nutrition, Habits, Calendar, Strategy).

   JarvisMenu.open({ title, rows, onPick, opener, onDismiss })
     rows: [{ key, label, sub?, minor?, danger?, current? }]  one tap picks a row: the sheet closes, then onPick(key) runs.
   Escape, a tap outside, or the Close button dismiss it (onDismiss runs, if given) and put focus back where it was. Nothing is stored.
   ========================================================================== */

(function () {
  "use strict";

  let overlay = null, returnFocus = null, returnSig = "", handler = null, onDismiss = null, picked = false;

  // A screen can be drawn again while its menu is open (the Planner does, when something changes), which replaces the button that opened the menu.
  // This notes how to find the new copy of it, so focus still goes back to the same button.
  function sigOf(el) {
    if (!el || !el.getAttribute) return "";
    if (el.id) return "#" + el.id;
    let sel = el.tagName.toLowerCase(), any = false;
    Array.prototype.forEach.call(el.attributes, function (a) { if (/^data-(pl|ai|act|cdp|id|key|tab|date|i)$/.test(a.name)) { sel += "[" + a.name + '="' + String(a.value).replace(/"/g, '\\"') + '"]'; any = true; } });
    if (!any) return "";
    const host = el.parentNode && el.parentNode.closest ? el.parentNode.closest("[id]") : null;      // scoped to the screen it was on, so a copy on another screen is not picked
    return (host ? "#" + host.id + " " : "") + sel;
  }

  function esc(v) {
    return String(v === undefined || v === null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  function close(restore) {
    if (!overlay) return;
    document.removeEventListener("keydown", onKey, true);
    overlay.parentNode && overlay.parentNode.removeChild(overlay);
    const dismiss = !picked && onDismiss ? onDismiss : null;
    overlay = null; handler = null; onDismiss = null; picked = false;
    if (restore !== false) {
      let back = returnFocus && returnFocus.focus && document.contains(returnFocus) ? returnFocus : null;
      if (!back && returnSig) { try { back = document.querySelector(returnSig); } catch (e) { back = null; } }
      if (back && back.focus) back.focus();
    }
    returnFocus = null; returnSig = "";
    if (dismiss) window.setTimeout(dismiss, 0);      // closed without choosing a row
  }

  function onKey(e) {
    if (!overlay) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key !== "Tab") return;
    const items = Array.prototype.slice.call(overlay.querySelectorAll("button:not([disabled])"));
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    if (e.shiftKey && at <= 0) { e.preventDefault(); items[items.length - 1].focus(); }
    else if (!e.shiftKey && at === items.length - 1) { e.preventDefault(); items[0].focus(); }
  }

  function open(o) {
    close(false);
    const rows = (o && o.rows) || [];
    returnFocus = (o && o.opener) || document.activeElement;
    returnSig = sigOf(returnFocus);
    handler = o && o.onPick;
    onDismiss = o && typeof o.onDismiss === "function" ? o.onDismiss : null; picked = false;
    overlay = document.createElement("div");
    overlay.className = "modal-overlay sheet-overlay sm-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", (o && o.title) || "Menu");
    overlay.innerHTML = '<div class="modal-box sheet-box sm-box"><div class="sheet-handle" aria-hidden="true"></div>' +
      '<div class="sm-box-head"><h2 class="sm-box-title">' + esc((o && o.title) || "") + '</h2><button type="button" class="btn-icon sm-close" data-sm-close>Close</button></div>' +
      '<div class="sm-menu" role="group" aria-label="' + esc((o && o.title) || "Menu") + '">' + rows.map(function (r) {
        if (r.heading) return '<p class="sm-menu-heading">' + esc(r.heading) + '</p>';
        return '<button type="button" class="sm-menu-item' + (r.minor ? " is-minor" : "") + (r.danger ? " is-danger" : "") + (r.current ? " is-current" : "") + '" data-sm-key="' + esc(r.key) + '"' + (r.current ? ' aria-current="true"' : "") + '>' +
          '<span class="sm-menu-main">' + esc(r.label) + '</span>' + (r.sub ? '<span class="sm-menu-sub">' + esc(r.sub) + '</span>' : "") + '</button>';
      }).join("") + '</div></div>';
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay || e.target.closest("[data-sm-close]")) { close(); return; }
      const b = e.target.closest("[data-sm-key]");
      if (!b) return;
      const key = b.getAttribute("data-sm-key"), fn = handler, back = returnFocus;
      picked = true;
      close(false);
      // Put focus back on the button that opened the menu before the chosen action runs, so a dialog it opens
      // remembers that button and gives focus back to it when it closes (not to the page behind it).
      if (back && back.focus && document.contains(back)) back.focus();
      if (fn) window.setTimeout(function () { fn(key); }, 0);
    });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    const first = overlay.querySelector(".sm-menu-item.is-current") || overlay.querySelector(".sm-menu-item");
    if (first) first.focus();
  }

  window.JarvisMenu = { open: open, close: close };
})();
