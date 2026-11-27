// Test stand-in for the extension's background worker: answers
// chrome.runtime.sendMessage like background.js does, driven by window.__fake.
//   __fake.mode: "ok" | "down" (backend unreachable) | "disconnected" (Strava revoked) | "missing" (no snapshot)

window.__fake = {
  mode: "ok",
  connected: false,
  athleteId: 111,
  calls: [],
  runs: [
    { id: 9001, name: "Morning Run", start_date_local: "2026-11-12T07:14:00", distance_mi: 2.5, moving_time_s: 1200 },
    { id: 9000, name: "Easy Run", start_date_local: "2026-11-10T07:00:00", distance_mi: 4.02, moving_time_s: 2050 },
  ],
};

(function () {
  const fail = (code) => ({ ok: false, error: { code, message: code } });
  const handlers = {
    "strava:status": () => ({ ok: true, data: __fake.connected ? { connected: true, firstName: "Owen", athleteId: __fake.athleteId } : { connected: false } }),
    "strava:connect": () => {
      __fake.connected = true;
      return { ok: true, data: { connected: true, firstName: "Owen" } };
    },
    "strava:disconnect": () => {
      __fake.connected = false;
      return { ok: true, data: {} };
    },
    "strava:recentRuns": () => ({ ok: true, data: __fake.runs }),
    "strava:attach": (msg) => {
      const run = __fake.runs.find((r) => String(r.id) === String(msg.activityId));
      return { ok: true, data: { ...window.__FIXTURE_SNAPSHOT, activity_id: run.id, name: run.name,
        start_date_local: run.start_date_local, distance_mi: run.distance_mi, moving_time_s: run.moving_time_s } };
    },
    "strava:deleteSnapshot": () => {
      __fake.mode = "missing";
      return { ok: true, data: {} };
    },
    "strava:getSnapshot": () => ({ ok: true, data: __fake.mode === "missing" ? null : window.__FIXTURE_SNAPSHOT }),
  };
  window.chrome = window.chrome || {};
  window.chrome.runtime = {
    async sendMessage(msg) {
      __fake.calls.push(msg.type);
      await new Promise((r) => setTimeout(r, 20));
      const needsBackend = !["strava:status", "strava:connect"].includes(msg.type);
      if (needsBackend && __fake.mode === "down") return fail("backend_unreachable");
      if (needsBackend && __fake.mode === "disconnected" && msg.type !== "strava:getSnapshot") {
        __fake.connected = false;
        return fail("not_connected");
      }
      if (["strava:recentRuns", "strava:attach"].includes(msg.type) && !__fake.connected) return fail("not_connected");
      return handlers[msg.type](msg);
    },
  };
})();
