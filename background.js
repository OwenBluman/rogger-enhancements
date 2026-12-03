// Background service worker: the only part of the extension that talks to the
// backend. Page scripts send it messages; it holds the session token.
//
// Message API (chrome.runtime.sendMessage({type, ...})):
//   strava:status                -> {connected, firstName?, athleteId?}
//   strava:connect               -> {connected, firstName?, athleteId?}   (opens Strava's consent screen)
//   strava:disconnect            -> {}
//   strava:recentRuns            -> RunSummary[]
//   strava:attach {activityId}   -> Snapshot                  (publishes the run)
//   strava:getSnapshot {activityId} -> Snapshot | null
//   strava:deleteSnapshot {activityId} -> {}                  (owner stops sharing a run)
// Every reply is {ok: true, data} or {ok: false, error: {code, message}} with code one of
// not_connected | backend_unreachable | not_found | rate_limited | strava_error | connect_cancelled.

importScripts("config.js");

const SESSION_KEY = "stravaSession"; // {token, firstName, athleteId}
const REQUEST_TIMEOUT_MS = 20000;

class ExtError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

async function getSession() {
  const stored = await chrome.storage.local.get(SESSION_KEY);
  return stored[SESSION_KEY] || null;
}

async function setSession(session) {
  if (session) await chrome.storage.local.set({ [SESSION_KEY]: session });
  else await chrome.storage.local.remove(SESSION_KEY);
}

// Call the backend; map HTTP failures to the error codes above.
async function backend(path, { method = "GET", auth = false } = {}) {
  const headers = {};
  if (auth) {
    const session = await getSession();
    if (!session) throw new ExtError("not_connected");
    headers.Authorization = `Bearer ${session.token}`;
  }
  let resp;
  try {
    resp = await fetch(self.ROGGER_CONFIG.backendUrl + path, {
      method,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new ExtError("backend_unreachable", String(err));
  }
  if (resp.ok) return resp.json();
  let code = "";
  try {
    code = (await resp.json()).error || "";
  } catch {
    // non-JSON error body
  }
  if (resp.status === 401) {
    await setSession(null); // session expired or Strava access revoked
    throw new ExtError("not_connected", code);
  }
  if (resp.status === 404) throw new ExtError("not_found", code);
  if (resp.status === 503) throw new ExtError("rate_limited", code);
  throw new ExtError("strava_error", `${resp.status} ${code}`);
}

async function connect() {
  const extRedirect = chrome.identity.getRedirectURL(); // https://<id>.chromiumapp.org/
  const startUrl = `${self.ROGGER_CONFIG.backendUrl}/auth/start?ext_redirect=${encodeURIComponent(extRedirect)}`;
  let finalUrl;
  try {
    finalUrl = await chrome.identity.launchWebAuthFlow({ url: startUrl, interactive: true });
  } catch (err) {
    throw new ExtError("connect_cancelled", String(err));
  }
  const params = new URLSearchParams(new URL(finalUrl).hash.slice(1));
  if (params.get("error") || !params.get("session")) {
    throw new ExtError("connect_cancelled", params.get("error") || "no session");
  }
  const session = {
    token: params.get("session"),
    firstName: params.get("athlete") || "",
    athleteId: Number(params.get("athlete_id")) || null,
  };
  await setSession(session);
  return { connected: true, firstName: session.firstName, athleteId: session.athleteId };
}

const handlers = {
  async "strava:status"() {
    const session = await getSession();
    return session
      ? { connected: true, firstName: session.firstName, athleteId: session.athleteId ?? null }
      : { connected: false };
  },
  "strava:connect": connect,
  async "strava:disconnect"() {
    try {
      await backend("/auth/disconnect", { method: "POST", auth: true });
    } finally {
      await setSession(null);
    }
    return {};
  },
  "strava:recentRuns": () => backend("/runs/recent", { auth: true }),
  "strava:deleteSnapshot": (msg) =>
    backend(`/snapshots/${encodeURIComponent(msg.activityId)}`, { method: "DELETE", auth: true }),
  "strava:attach": (msg) => backend(`/snapshots/${encodeURIComponent(msg.activityId)}`, { method: "POST", auth: true }),
  async "strava:getSnapshot"(msg) {
    try {
      return await backend(`/snapshots/${encodeURIComponent(msg.activityId)}`);
    } catch (err) {
      if (err.code === "not_found") return null;
      throw err;
    }
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handler = msg && handlers[msg.type];
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) =>
      sendResponse({ ok: false, error: { code: err.code || "strava_error", message: err.message || String(err) } })
    );
  return true; // keep the channel open for the async reply
});
