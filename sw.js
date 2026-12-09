/* ==========================================================================
   JARVIS — service worker
   Network-first with cache fallback, so the app still opens offline once
   it's been loaded at least once, but never serves stale content while
   online. All user data lives in localStorage, not in this cache.

   CACHE_NAME and the ?v=N query string on every local <link>/<script> tag
   in index.html should be bumped together on every deploy that changes CSS
   or JS. Belt and suspenders: CACHE_NAME rotates this worker's own Cache
   API storage, and the ?v=N query string changes the actual URL being
   requested, which busts the *browser's* HTTP cache (and any CDN edge
   cache in front of GitHub Pages) independently of this service worker or
   its cache:"no-store" fetch below — that combination is what actually
   fixed a real bug where a stale cached style.css shipped alongside a
   fresh index.html, leaving brand-new CSS classes completely unstyled.
   ========================================================================== */

const CACHE_NAME = "jarvis-cache-v109";
const APP_SHELL = [
  "./",
  "./index.html",
  "./style.css?v=109",
  "./manifest.json",
  "./icon.svg",
  "./js/vendor/qrcode/qrcode.js",
  "./js/vendor/qrcode/qrcode_UTF8.js",
  "./js/firebase-config.js?v=109",
  "./js/backup-logic.js?v=109",
  "./js/live-refresh.js?v=109",
  "./js/cloud-backup.js?v=109",
  "./js/auth.js?v=109",
  "./js/app.js?v=109",
  "./js/menu-ui.js?v=109",
  "./js/exercises.js?v=109",
  "./js/workout-logic.js?v=109",
  "./js/exercise-logic.js?v=109",
  "./js/exercise-guides.js?v=109",
  "./js/musclemap-art.js?v=109",
  "./js/workout.js?v=109",
  "./js/workout-ui.js?v=109",
  "./js/routine-logic.js?v=109",
  "./js/routines-ui.js?v=109",
  "./js/progress-logic.js?v=109",
  "./js/insights-logic.js?v=109",
  "./js/charts.js?v=109",
  "./js/history-ui.js?v=109",
  "./js/insights-ui.js?v=109",
  "./js/library-ui.js?v=109",
  "./js/progress-ui.js?v=109",
  "./js/formcheck-logic.js?v=109",
  "./js/form-check.js?v=109",
  "./js/nutrition.js?v=109",
  "./js/nutrition-label-parse.js?v=109",
  "./js/food-amount-logic.js?v=109",
  "./js/nutrition-label-scan.js?v=109",
  "./js/food-flow-ui.js?v=109",
  "./js/groceries.js?v=109",
  "./js/mealprep-foods.js?v=109",
  "./js/mealprep-logic.js?v=109",
  "./js/sheet-fit.js?v=109",
  "./js/food-drafts.js?v=109",
  "./js/recipe-import-logic.js?v=109",
  "./js/food-search-logic.js?v=109",
  "./js/food-create-ui.js?v=109",
  "./js/recipe-import-ui.js?v=109",
  "./js/habit-logic.js?v=109",
  "./js/task-kind-logic.js?v=109",
  "./js/habit-plan-logic.js?v=109",
  "./js/habit-schedule-logic.js?v=109",
  "./js/planning-core-logic.js?v=109",
  "./js/goals-logic.js?v=109",
  "./js/goal-sources-logic.js?v=109",
  "./js/dayplan-logic.js?v=109",
  "./js/habits.js?v=109",
  "./js/dayplan-ui.js?v=109",
  "./js/calendar-logic.js?v=109",
  "./js/schedule-logic.js?v=109",
  "./js/schedule-core-logic.js?v=109",
  "./js/schedule-service.js?v=109",
  "./js/schedule-habit-ui.js?v=109",
  "./js/ics-logic.js?v=109",
  "./js/assistant-logic.js?v=109",
  "./js/calendar-ui.js?v=109",
  "./js/assistant-ui.js?v=109",
  "./js/calendar-reminders-logic.js?v=109",
  "./js/calendar-reminders-ui.js?v=109",
  "./js/ics-ui.js?v=109",
  "./js/home-ui.js?v=109",
  "./js/discipline-logic.js?v=109",
  "./js/discipline-program.js?v=109",
  "./js/discipline-habits.js?v=109",
  "./js/discipline-insights.js?v=109",
  "./js/discipline-charts.js?v=109",
  "./js/discipline-delivery.js?v=109",
  "./js/discipline.js?v=109",
  "./js/wakecheck-logic.js?v=109",
  "./js/wakecheck.js?v=109",
  "./functions/lib/reminder-spec.js?v=109",
  "./functions/lib/reminder-events.js?v=109",
  "./js/reminders.js?v=109",
  "./js/push-handlers.js?v=109",
  "./icon-192.png",
  "./apple-touch-icon.png",
  "./js/video-api-client.js?v=109",
  "./js/video-connections.js?v=109",
  "./js/retired-data.js?v=109",
  "./js/retired-ui.js?v=109",
  "./js/shopify-ui.js?v=109",
  "./js/learning-srs.js?v=109",
  "./js/learning-logic.js?v=109",
  "./js/learning-cards-logic.js?v=109",
  "./js/learning-goals-logic.js?v=109",
  "./js/learning-links-logic.js?v=109",
  "./js/learning-reading-logic.js?v=109",
  "./js/learning-notebook-logic.js?v=109",
  "./js/learning-weekly-logic.js?v=109",
  "./js/learning-overview-logic.js?v=109",
  "./js/learning-store.js?v=109",
  "./js/learning-ui.js?v=109",
  "./js/learning-books-ui.js?v=109",
  "./js/learning-research-ui.js?v=109",
  "./js/learning-library-ui.js?v=109",
  "./js/learning-actions-ui.js?v=109",
  "./js/learning-review-ui.js?v=109",
  "./js/learning-study-ui.js?v=109",
  "./js/learning-topics-ui.js?v=109",
  "./js/learning-goals-ui.js?v=109",
  "./js/learning-reading-ui.js?v=109",
  "./js/learning-notebook-ui.js?v=109",
  "./js/learning-capture-ui.js?v=109",
  "./js/learning-overview-ui.js?v=109",
  "./js/plan-logic.js?v=109",
  "./js/planner-logic.js?v=109",
  "./js/plan-store.js?v=109",
  "./js/plan-charts.js?v=109",
  "./js/plan-ui.js?v=109",
  "./js/plan-yearly-ui.js?v=109",
  "./js/plan-quarterly-ui.js?v=109",
  "./js/plan-dash-ui.js?v=109",
  "./js/plan-breakdown-ui.js?v=109",
  "./js/plan-week-logic.js?v=109",
  "./js/intentions-logic.js?v=109",
  "./js/day-planner-logic.js?v=109",
  "./js/plan-insights-logic.js?v=109",
  "./js/plan-week-ui.js?v=109",
  "./js/plan-intentions-ui.js?v=109",
  "./js/goals-page-ui.js?v=109",
  "./js/plan-insights-ui.js?v=109",
  "./js/plan-home-ui.js?v=109",
  "./js/checkin-logic.js?v=109",
  "./js/checkin-ui.js?v=109",
  "./js/calendar-planner-ui.js?v=109",
  "./js/planning-sync-ui.js?v=109",
  "./js/focus-logic.js?v=109",
  "./js/focus-ui.js?v=109",
  "./js/goals-ui.js?v=109",
  "./js/vision-logic.js?v=109",
  "./js/vision-ui.js?v=109",
  "./js/ai-schemas.js?v=109",
  "./js/ai-context-logic.js?v=109",
  "./js/ai-apply-logic.js?v=109",
  "./js/ai-run-logic.js?v=109",
  "./js/ai-core.js?v=109",
  "./js/ai-review-ui.js?v=109",
  "./js/ai-ui.js?v=109",
  "./vision/gratiel-vision-board.jpg",
  "./vision/gratiel-vision-board-thumb.jpg",
  "./js/mealprep-ui.js?v=109",
  "./js/mealprep-plan-ui.js?v=109",
  "./js/mealprep-recipes-ui.js?v=109",
  "./js/mealprep-grocery-ui.js?v=109",
  "./js/mealprep-tracker-ui.js?v=109",
  "./js/health-overview-ui.js?v=109",
  "./js/planning-overview-logic.js?v=109",
  "./js/plan-routine-logic.js?v=109",
  "./js/planning-quick-ui.js?v=109",
  "./js/plan-routine-ui.js?v=109",
  "./js/energy-schedule-logic.js?v=109",
  "./js/planner-ui.js?v=109",
  "./js/smart-goal-logic.js?v=109",
  "./js/smart-progress-logic.js?v=109",
  "./js/smart-roadmap-logic.js?v=109",
  "./js/smart-adapt-logic.js?v=109",
  "./js/goal-overview-logic.js?v=109",
  "./js/goal-planner-logic.js?v=109",
  "./js/goal-plan-ui.js?v=109",
  "./js/smart-wizard-ui.js?v=109",
  "./js/smart-review-ui.js?v=109",
  "./js/smart-adapt-ui.js?v=109",
  "./js/smart-dash-ui.js?v=109",
  "./js/goal-overview-ui.js?v=109",
  "./js/planner-week-ui.js?v=109",
  "./js/planner-month-ui.js?v=109"
];

// Push notifications (reminders). The rules live in js/push-handlers.js so they can be tested.
importScripts("./js/push-handlers.js?v=109");

// Every push must show a notification, even a damaged one: Apple removes the push
// permission from a web app that keeps receiving pushes that show nothing.
self.addEventListener("push", function (event) {
  const H = self.JarvisPushHandlers;
  let raw = "";
  try { raw = event.data ? event.data.text() : ""; } catch (e) { raw = ""; }
  const n = H.notificationFor(H.parsePush(raw), self.registration.scope);
  event.waitUntil(self.registration.showNotification(n.title, n.options));
});

// A tap brings JARVIS forward (or opens it) and tells the page which reminder it was.
self.addEventListener("notificationclick", function (event) {
  const H = self.JarvisPushHandlers;
  const data = event.notification.data || {};
  const scope = self.registration.scope;
  const target = H.targetUrl(data, scope);
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      const i = H.appWindow(list.map(function (c) { return c.url; }), scope);
      if (i === -1) return self.clients.openWindow(target);
      return list[i].focus().then(function (client) {
        if (client && client.postMessage) client.postMessage({ type: "jarvis-open-reminder", id: data.id || "", kind: data.kind || "reminder", url: target });
        return client;
      });
    })
  );
});

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(APP_SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  // cache: "no-store" bypasses the browser's own HTTP cache, not just this
  // service worker's cache — without it, a stale disk-cached response could
  // satisfy this fetch and the "network-first" promise above would be broken.
  event.respondWith(
    fetch(event.request, { cache: "no-store" })
      .then(function (response) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
        return response;
      })
      .catch(function () { return caches.match(event.request); })
  );
});
