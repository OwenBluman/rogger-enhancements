// The run panel shown under a workout log: header, stats, Leaflet route map,
// elevation chart and per-mile split table, rendered from a backend snapshot.
(() => {
  const F = window.RoggerFormat;
  const STRAVA_ACTIVITY_URL = "https://www.strava.com/activities/";
  const ACTIVITY_RE = /https?:\/\/(?:www\.)?strava\.com\/activities\/(\d+)(?!\w)/; // "12abc" is malformed, not run 12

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

  // A log's attached Strava run -> its numeric id (string), else null: the invisible
  // marker (strava-ref.js), else the first Strava activity link (older posts).
  function findActivityId(text) {
    const ref = self.RoggerStravaRef?.decode(text);
    if (ref) return ref;
    const m = ACTIVITY_RE.exec(text || "");
    return m ? m[1] : null;
  }

  function stat(label, value) {
    return el("div", { class: "rogger-run-stat" }, [
      el("div", { class: "rogger-run-stat-value", text: value }),
      el("div", { class: "rogger-run-stat-label", text: label }),
    ]);
  }

  function renderMap(container, route) {
    const map = L.map(container, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      // rogger.co sends "Referrer-Policy: same-origin", which strips the Referer from tile requests,
      // and OSM's tile servers answer such browser requests with "Access blocked" (403).
      referrerPolicy: "strict-origin-when-cross-origin",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    const latlngs = route.coordinates.map(([lng, lat]) => [lat, lng]);
    const line = L.polyline(latlngs, { color: "#fc4c02", weight: 4, opacity: 0.9 }).addTo(map);
    L.circleMarker(latlngs[0], { radius: 5, color: "#fff", weight: 2, fillColor: "#2e9e44", fillOpacity: 1 }).addTo(map);
    L.circleMarker(latlngs[latlngs.length - 1], { radius: 5, color: "#fff", weight: 2, fillColor: "#b42318", fillOpacity: 1 }).addTo(map);
    map.fitBounds(line.getBounds(), { padding: [16, 16] });
    // Scroll-zoom only after the user clicks the map, so the page scrolls normally.
    map.on("click", () => map.scrollWheelZoom.enable());
    container.addEventListener("mouseleave", () => map.scrollWheelZoom.disable());
    return map;
  }

  function splitsTable(splits) {
    const hasHr = splits.some((s) => s.avg_heartrate != null);
    const hasElev = splits.some((s) => s.elev_change_ft != null);
    const head = ["Mile", "Pace", hasHr && "HR", hasElev && "Elev"].filter(Boolean);
    const rows = splits.map((s) => {
      const partial = s.distance_mi < 0.995;
      const cells = [partial ? `${F.miles(s.distance_mi)} mi` : String(s.mile), F.pace(s.pace_s_per_mi)];
      if (hasHr) cells.push(s.avg_heartrate == null ? "–" : String(s.avg_heartrate));
      if (hasElev) cells.push(s.elev_change_ft == null ? "–" : `${s.elev_change_ft > 0 ? "+" : ""}${s.elev_change_ft} ft`);
      return el("tr", {}, cells.map((c) => el("td", { text: c })));
    });
    return el("table", { class: "rogger-run-splits" }, [
      el("thead", {}, [el("tr", {}, head.map((h) => el("th", { text: h })))]),
      el("tbody", {}, rows),
    ]);
  }

  // options.onUnshare: shown only to the run's owner as a "Stop sharing" button.
  function renderRunPanel(container, snap, { onUnshare } = {}) {
    const url = STRAVA_ACTIVITY_URL + snap.activity_id;
    container.dataset.state = "ready";
    const stats = [
      stat("Distance", `${F.miles(snap.distance_mi)} mi`),
      stat("Moving time", F.duration(snap.moving_time_s)),
      stat("Avg pace", `${F.pace(snap.avg_pace_s_per_mi)} /mi`),
      stat("Elevation gain", `${snap.elevation_gain_ft} ft`),
      snap.avg_heartrate != null && stat("Avg heart rate", `${snap.avg_heartrate} bpm`),
    ];
    const mapEl = snap.route ? el("div", { class: "rogger-run-map" }) : null;
    const elevEl = snap.elevation_profile?.length > 1 ? el("div", { class: "rogger-run-elev" }) : null;
    const panel = el("section", { class: "rogger-run-panel", "aria-label": "Strava run" }, [
      el("header", { class: "rogger-run-header" }, [
        el("div", {}, [
          el("h3", { class: "rogger-run-name", text: snap.name || "Run" }),
          el("div", { class: "rogger-run-sub", text: [F.shortDate(snap.start_date_local), snap.athlete_first_name].filter(Boolean).join(" · ") }),
        ]),
        el("div", { class: "rogger-run-actions" }, [
          onUnshare && el("button", { type: "button", class: "rogger-run-unshare", text: "Stop sharing", onclick: onUnshare }),
          el("a", { class: "rogger-run-strava", href: url, target: "_blank", rel: "noopener", text: "View on Strava" }),
        ]),
      ]),
      el("div", { class: "rogger-run-stats" }, stats),
      mapEl,
      elevEl,
      snap.splits?.length ? splitsTable(snap.splits) : null,
    ]);
    container.replaceChildren(panel);
    if (mapEl) renderMap(mapEl, snap.route);
    if (elevEl) window.RoggerElevation.render(elevEl, snap.elevation_profile);
  }

  // Non-ready states: "loading" | "error" | "missing".
  function renderState(container, state, { onRetry, activityUrl } = {}) {
    container.dataset.state = state;
    if (state === "loading") {
      container.replaceChildren(el("div", { class: "rogger-run-skeleton", text: "Loading run…" }));
    } else if (state === "error") {
      container.replaceChildren(
        el("div", { class: "rogger-run-message" }, [
          el("span", { text: "Couldn't load run data. " }),
          el("button", { type: "button", class: "rogger-run-retry", text: "Retry", onclick: onRetry }),
        ])
      );
    } else if (state === "missing") {
      container.replaceChildren(
        el("div", { class: "rogger-run-message" }, [
          el("span", { text: "This run is no longer shared here. " }),
          el("a", { href: activityUrl, target: "_blank", rel: "noopener", text: "View on Strava" }),
        ])
      );
    }
  }

  window.RoggerPanel = { findActivityId, renderRunPanel, renderState, STRAVA_ACTIVITY_URL };
})();
