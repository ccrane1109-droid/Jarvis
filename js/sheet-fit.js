/* ==========================================================================
   JARVIS — Sheet fit: keeps bottom sheets (Add Food, the food sheet) inside the part of the screen you can actually see.

   On a phone the on-screen keyboard covers the lower part of the page without resizing it, so a sheet fixed to the bottom ends up
   behind the keyboard and the field you are typing in can't be reached. This tells the CSS how tall and where the visible area is
   (--vvh and --vvt), and the sheets marked "kb-fit" shrink to it, so the fields scroll inside the sheet above the keyboard.
   Nothing is stored. Where the browser has no visual viewport the sheets simply keep their usual size.
   ========================================================================== */

(function () {
  "use strict";
  const vv = window.visualViewport, root = document.documentElement;
  if (!vv || !root) return;
  let raf = 0;
  function apply() {
    raf = 0;
    root.style.setProperty("--vvh", Math.round(vv.height) + "px");
    root.style.setProperty("--vvt", Math.round(vv.offsetTop) + "px");
  }
  function schedule() { if (!raf) raf = window.requestAnimationFrame(apply); }
  vv.addEventListener("resize", schedule);
  vv.addEventListener("scroll", schedule);
  apply();
})();
