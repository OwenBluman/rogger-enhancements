// Strava features on rogger pages (isolated world).
//
// - /workouts/new: a bar above the log editor to connect Strava and attach a run,
//   which auto-fills the form and inserts the run's distance + Strava link into the log.
// - /workouts/<id>: the run panel (map, stats, splits, elevation) — see run-panel.js.
//
// Talks to background.js via chrome.runtime.sendMessage and to the MAIN-world editor
// bridge in content.js via window.postMessage. Nothing here can block rogger's form:
// every failure becomes a message in the bar.

(() => {
  const BRIDGE = "rogger-ext";
  const F = window.RoggerFormat;
  const STRAVA_ACTIVITY_URL = "https://www.strava.com/activities/";

  const ERROR_MESSAGES = {
    backend_unreachable: "Couldn't reach the Strava service. Your log will still save normally.",
    rate_limited: "Strava is busy right now. Try again in a few minutes.",
    strava_error: "Strava returned an error. Try again.",
    connect_cancelled: "Strava connection was cancelled.",
    not_found: "That run couldn't be found on Strava.",
    bridge: "Couldn't update the log editor.",
  };

  // ---------------------------------------------------------- messaging

  async function send(type, extra = {}) {
    try {
      const reply = await chrome.runtime.sendMessage({ type, ...extra });
      return reply || { ok: false, error: { code: "strava_error" } };
    } catch (err) {
      return { ok: false, error: { code: "strava_error", message: String(err) } };
    }
  }

  function bridge(type, payload = {}) {
    return new Promise((resolve) => {
      const id = Math.random().toString(36).slice(2);
      const timer = setTimeout(() => done({ ok: false, error: "timeout" }), 6000);
      function done(result) {
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        resolve(result);
      }
      function onMessage(e) {
        const d = e.data;
        if (e.source === window && d && d.source === BRIDGE && d.type === "editor:result" && d.id === id) done(d);
      }
      window.addEventListener("message", onMessage);
      window.postMessage({ source: BRIDGE, type, id, ...payload }, "*");
    });
  }

  // ------------------------------------------------------------ helpers

  function pageType() {
    const override = document.documentElement.dataset.roggerPageOverride;
    if (override) return override;
    if (/\/workouts\/new\/?$/.test(location.pathname)) return "new";
    if (/\/workouts\/\d+\/?$/.test(location.pathname)) return "entry";
    return null;
  }

  async function waitForEditorElement(timeoutMs = 5000) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const el = document.querySelector(".CodeMirror");
      if (el) return el;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const child of children) if (child) node.append(child);
    return node;
  }

  // Set a rogger form field and fire `input` so rogger's own handlers (pace) run.
  function setField(id, value) {
    const input = document.getElementById(id);
    if (!input) return;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // ------------------------------------------------- new-workout page bar

  const newPage = {
    bar: null,
    preview: null,
    runs: [],

    async init(editorEl) {
      this.bar?.remove();
      this.preview?.remove();
      this.bar = el("div", { class: "rogger-strava-bar" });
      this.preview = el("div", { class: "rogger-strava-preview" });
      editorEl.before(this.bar);
      editorEl.after(this.preview);
      await this.refresh();
    },

    setState(state, content, message = "") {
      this.bar.dataset.state = state;
      this.bar.replaceChildren(
        el("span", { class: "rogger-strava-logo", text: "Strava" }),
        ...content,
        el("span", { class: "rogger-strava-msg", text: message })
      );
    },

    showError(code) {
      if (code === "not_connected") return this.showDisconnected();
      this.setState("error", [el("button", { type: "button", class: "rogger-strava-retry", text: "Retry", onclick: () => this.refresh() })],
        ERROR_MESSAGES[code] || ERROR_MESSAGES.strava_error);
    },

    showDisconnected(message = "") {
      this.setState("disconnected", [
        el("button", { type: "button", class: "rogger-strava-connect", text: "Connect Strava", onclick: () => this.connect() }),
        el("span", { class: "rogger-strava-hint", text: "to attach a run with its map, splits and elevation" }),
      ], message);
    },

    async refresh() {
      this.setState("loading", [], "Loading…");
      const status = await send("strava:status");
      if (!status.ok) return this.showError(status.error.code);
      if (!status.data.connected) return this.showDisconnected();
      const runs = await send("strava:recentRuns");
      if (!runs.ok) return this.showError(runs.error.code);
      this.runs = runs.data;
      this.showConnected(status.data.firstName);
    },

    async connect() {
      this.setState("loading", [], "Waiting for Strava…");
      const r = await send("strava:connect");
      if (!r.ok) return this.showDisconnected(ERROR_MESSAGES[r.error.code] || ERROR_MESSAGES.strava_error);
      await this.refresh();
    },

    async disconnect() {
      await send("strava:disconnect");
      this.showDisconnected();
    },

    showConnected(firstName, message = "") {
      if (!this.runs.length) {
        return this.setState("connected", [el("span", { class: "rogger-strava-hint", text: "No recent runs on Strava." })], message);
      }
      const select = el("select", { class: "rogger-strava-runs", "aria-label": "Choose a Strava run" },
        this.runs.map((r) => el("option", { value: String(r.id), text: `${F.shortDate(r.start_date_local)} · ${r.name} · ${F.miles(r.distance_mi)} mi` })));
      const add = el("button", { type: "button", class: "rogger-strava-add", text: "Add latest run", onclick: () => this.attach(select.value, add) });
      select.addEventListener("change", () => {
        add.textContent = select.selectedIndex === 0 ? "Add latest run" : "Add this run";
      });
      this.setState("connected", [
        add,
        select,
        el("button", { type: "button", class: "rogger-strava-disconnect", text: firstName ? `Disconnect ${firstName}` : "Disconnect", onclick: () => this.disconnect() }),
      ], message);
    },

    async attach(activityId, button) {
      button.disabled = true;
      button.textContent = "Adding…";
      const r = await send("strava:attach", { activityId });
      if (!r.ok) {
        button.disabled = false;
        button.textContent = "Add latest run";
        if (r.error.code === "not_connected") return this.showDisconnected();
        this.bar.querySelector(".rogger-strava-msg").textContent = ERROR_MESSAGES[r.error.code] || ERROR_MESSAGES.strava_error;
        return;
      }
      const snap = r.data;
      // Duration first, so rogger's pace calculation sees it when the log text changes.
      const { h, m, s } = F.hms(snap.moving_time_s);
      setField("durationHours", String(h));
      setField("durationMinutes", String(m));
      setField("durationSeconds", F.pad(s));
      if (!document.getElementById("titleText")?.value.trim()) setField("titleText", snap.name);
      setField("dateText", F.roggerDate(snap.start_date_local));
      const applied = await bridge("editor:applyAttachment", {
        distanceMi: snap.distance_mi,
        activityUrl: STRAVA_ACTIVITY_URL + snap.activity_id,
      });
      button.disabled = false;
      button.textContent = "Add latest run";
      const msg = this.bar.querySelector(".rogger-strava-msg");
      if (!applied.ok) {
        msg.textContent = ERROR_MESSAGES.bridge;
        return;
      }
      msg.textContent = `Added ${snap.name} (${F.miles(snap.distance_mi)} mi).`;
      window.RoggerPanel?.renderRunPanel(this.preview, snap);
    },
  };

  // ------------------------------------------- workout page: run panel

  const entryPage = {
    host: null,

    async init(editorEl) {
      this.host?.remove();
      this.host = null;
      const text = await bridge("editor:getText");
      const activityId = text.ok ? window.RoggerPanel.findActivityId(text.text) : null;
      if (!activityId) return;
      this.host = el("div", { class: "rogger-run-panel-host" });
      editorEl.after(this.host);
      await this.load(activityId);
    },

    async load(activityId) {
      const host = this.host;
      const P = window.RoggerPanel;
      P.renderState(host, "loading");
      const r = await send("strava:getSnapshot", { activityId });
      if (!r.ok) return P.renderState(host, "error", { onRetry: () => this.load(activityId) });
      if (r.data === null) return P.renderState(host, "missing", { activityUrl: P.STRAVA_ACTIVITY_URL + activityId });
      // Only the run's owner (connected as the same Strava athlete) can stop sharing it.
      const status = await send("strava:status");
      const isOwner = status.ok && status.data.connected && status.data.athleteId === r.data.athlete_id;
      P.renderRunPanel(host, r.data, isOwner ? { onUnshare: (e) => this.unshare(activityId, e.target) } : {});
      // Editing your own workout: keep the run's distance when you type "+1mi" etc.
      // (ignored on read-only pages).
      bridge("editor:setStravaDistance", { distanceMi: r.data.distance_mi });
    },

    async unshare(activityId, button) {
      if (!window.confirm("Stop sharing this run? People viewing this log will no longer see its map and splits.")) return;
      button.disabled = true;
      const r = await send("strava:deleteSnapshot", { activityId });
      if (!r.ok) {
        button.disabled = false;
        button.textContent = "Couldn't stop sharing \u2014 retry";
        return;
      }
      window.RoggerPanel.renderState(this.host, "missing", { activityUrl: window.RoggerPanel.STRAVA_ACTIVITY_URL + activityId });
    },
  };

  // ------------------------------------------------------------- startup

  async function init() {
    const type = pageType();
    if (!type) return;
    const editorEl = await waitForEditorElement();
    if (!editorEl) return;
    if (type === "new") await newPage.init(editorEl);
    else if (type === "entry") await entryPage.init(editorEl);
  }

  window.RoggerStravaUI = { init };
  init();
})();
