// Unit tests for background.js, run in a Node VM with fake chrome.* and fetch.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { assertEqual } from "./helpers.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = fs.readFileSync(path.join(root, "background.js"), "utf8");

function loadBackground({ fetchImpl, authResult } = {}) {
  const store = {};
  let listener;
  const ctx = {
    console,
    URL,
    URLSearchParams,
    AbortSignal,
    fetch: fetchImpl || (async () => { throw new Error("no network"); }),
    importScripts() { ctx.ROGGER_CONFIG = { backendUrl: "http://backend" }; },
    chrome: {
      storage: { local: {
        async get(k) { return k in store ? { [k]: store[k] } : {}; },
        async set(o) { Object.assign(store, o); },
        async remove(k) { delete store[k]; },
      } },
      runtime: { onMessage: { addListener(fn) { listener = fn; } } },
      identity: {
        getRedirectURL: () => "https://abc.chromiumapp.org/",
        launchWebAuthFlow: async () => authResult,
      },
    },
  };
  ctx.self = ctx;
  vm.runInNewContext(source, ctx);
  const send = (msg) => new Promise((resolve) => listener(msg, {}, resolve));
  return { send, store };
}

const json = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });

export default [
  {
    name: "status is disconnected without a session",
    async run() {
      const { send } = loadBackground();
      assertEqual(await send({ type: "strava:status" }), { ok: true, data: { connected: false } });
    },
  },
  {
    name: "connect stores the session from the redirect fragment",
    async run() {
      const { send, store } = loadBackground({ authResult: "https://abc.chromiumapp.org/#session=tok123&athlete=Owen&athlete_id=111" });
      assertEqual(await send({ type: "strava:connect" }), { ok: true, data: { connected: true, firstName: "Owen", athleteId: 111 } });
      assertEqual(store.stravaSession, { token: "tok123", firstName: "Owen", athleteId: 111 });
      assertEqual(await send({ type: "strava:status" }), { ok: true, data: { connected: true, firstName: "Owen", athleteId: 111 } });
    },
  },
  {
    name: "connect reports a denied consent",
    async run() {
      const { send } = loadBackground({ authResult: "https://abc.chromiumapp.org/#error=access_denied" });
      const r = await send({ type: "strava:connect" });
      assertEqual(r.error.code, "connect_cancelled");
    },
  },
  {
    name: "recent runs without a session is not_connected",
    async run() {
      const { send } = loadBackground();
      assertEqual((await send({ type: "strava:recentRuns" })).error.code, "not_connected");
    },
  },
  {
    name: "a 401 from the backend clears the session (revoked Strava access)",
    async run() {
      const { send, store } = loadBackground({ fetchImpl: json(401, { error: "strava_disconnected" }) });
      store.stravaSession = { token: "t", firstName: "Owen" };
      assertEqual((await send({ type: "strava:recentRuns" })).error.code, "not_connected");
      assertEqual(store.stravaSession, undefined);
      assertEqual(await send({ type: "strava:status" }), { ok: true, data: { connected: false } });
    },
  },
  {
    name: "missing snapshot is null, unreachable backend is an error",
    async run() {
      let { send } = loadBackground({ fetchImpl: json(404, { error: "not_found" }) });
      assertEqual(await send({ type: "strava:getSnapshot", activityId: "1" }), { ok: true, data: null });
      ({ send } = loadBackground());
      assertEqual((await send({ type: "strava:getSnapshot", activityId: "1" })).error.code, "backend_unreachable");
    },
  },
  {
    name: "deleteSnapshot sends an authenticated DELETE",
    async run() {
      const seen = [];
      const { send, store } = loadBackground({ fetchImpl: async (url, opts) => { seen.push([url, opts.method, opts.headers.Authorization]); return { ok: true, status: 200, json: async () => ({}) }; } });
      store.stravaSession = { token: "t", firstName: "Owen", athleteId: 111 };
      assertEqual(await send({ type: "strava:deleteSnapshot", activityId: "9001" }), { ok: true, data: {} });
      assertEqual(seen, [["http://backend/snapshots/9001", "DELETE", "Bearer t"]]);
    },
  },
  {
    name: "rate limiting maps to rate_limited",
    async run() {
      const { send, store } = loadBackground({ fetchImpl: json(503, { error: "rate_limited" }) });
      store.stravaSession = { token: "t", firstName: "Owen" };
      assertEqual((await send({ type: "strava:attach", activityId: "9" })).error.code, "rate_limited");
    },
  },
];
