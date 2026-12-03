import { assert, assertEqual, stravaMarker as M } from "./helpers.mjs";

const LOG = "Great tempo today.\nhttps://www.strava.com/activities/9001";

async function openView(chrome, pageUrl, { mode = "ok", text = LOG, setup = "" } = {}) {
  const page = await chrome.newPage(pageUrl("view.html", `?readonly=1&text=${encodeURIComponent(text)}`));
  await page.ev(`__fake.mode = ${JSON.stringify(mode)}; ${setup}; window.RoggerStravaUI.init()`);
  return page;
}

const has = (page, sel) => page.ev(`!!document.querySelector(${JSON.stringify(sel)})`);

export default [
  {
    name: "findActivityId handles multiple URLs, query strings and malformed links",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", "?readonly=1"));
      try {
        const ids = await page.ev(`[
          "a https://www.strava.com/activities/123 b https://www.strava.com/activities/456",
          "https://www.strava.com/activities/789?share=1",
          "https://www.strava.com/activities/abc then https://strava.com/activities/42",
          "no link here",
          "https://www.strava.com/activities/12abc",
          "https://www.strava.com/activities/555/",
          ${JSON.stringify(M(9001) + "marker wins over https://www.strava.com/activities/1")},
          ${JSON.stringify("text " + M(31415926535) + " in the middle")},
          ${JSON.stringify("\u2060\u2063\u2063\u2060 not a digit")},
        ].map((t) => RoggerPanel.findActivityId(t))`);
        assertEqual(ids, ["123", "789", "42", null, null, "555", "9001", "31415926535", null]);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "renders map, stats, splits and elevation chart below the log",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl);
      try {
        await page.waitFor(`document.querySelector(".rogger-run-panel")`);
        assert(await page.ev(`document.querySelector(".CodeMirror").nextElementSibling.classList.contains("rogger-run-panel-host")`), "panel right below editor");
        assert(await has(page, ".rogger-run-map.leaflet-container"), "leaflet map");
        assert(await has(page, ".rogger-run-map .leaflet-overlay-pane path"), "route line drawn");
        const stats = await page.ev(`document.querySelector(".rogger-run-stats").textContent`);
        for (const s of ["2.50", "20:00", "8:00", "98", "150"]) assert(stats.includes(s), `stats include ${s}: ${stats}`);
        const rows = await page.ev(`[...document.querySelectorAll(".rogger-run-splits tbody tr")].map((tr) => [...tr.cells].map((c) => c.textContent))`);
        assertEqual(rows.length, 3, "split rows");
        assertEqual(rows[0][0], "1");
        assertEqual(rows[0][1], "8:00");
        assertEqual(rows[2][0], "0.50 mi");
        assert(await has(page, ".rogger-run-elev svg path.rogger-elev-area"), "elevation area path");
        assertEqual(await page.ev(`document.querySelector(".rogger-run-panel a.rogger-run-strava").href`), "https://www.strava.com/activities/9001");
        assert(page.errors.length === 0, `page errors: ${page.errors}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "map tiles send a Referer despite rogger's same-origin referrer policy",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl);
      try {
        await page.waitFor(`document.querySelector(".rogger-run-map img.leaflet-tile")`);
        // rogger.co sends "Referrer-Policy: same-origin"; OSM's tile servers block browsers that send no Referer.
        assertEqual(await page.ev(`document.querySelector('meta[name="referrer"]').content`), "same-origin", "mock mirrors rogger");
        const policies = await page.ev(`[...new Set([...document.querySelectorAll(".rogger-run-map img.leaflet-tile")].map((i) => i.referrerPolicy))]`);
        assertEqual(policies, ["strict-origin-when-cross-origin"]);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "on your own editable workout, distances you type add to the run's distance",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?text=${encodeURIComponent(LOG)}`));
      try {
        await page.ev(`document.getElementById("distanceInput").value = "2.50"; window.RoggerStravaUI.init()`);
        await page.waitFor(`document.querySelector(".rogger-run-panel")`);
        await new Promise((r) => setTimeout(r, 200)); // let the panel hand the distance to the editor
        await page.ev(`ed.replaceRange(" +1mi", {line: 0, ch: 18}, undefined, "+input")`);
        await page.waitFor(`document.getElementById("distanceInput").value === "3.50"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "a log carrying the invisible marker gets the run panel",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { text: M(9001) + "Great tempo today." });
      try {
        await page.waitFor(`document.querySelector(".rogger-run-panel")`);
        assertEqual(await page.ev(`document.querySelector(".rogger-run-panel a.rogger-run-strava").href`), "https://www.strava.com/activities/9001");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "elevation chart shows a readout on hover",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl);
      try {
        await page.waitFor(`document.querySelector(".rogger-run-elev svg")`);
        await page.ev(`(() => { const svg = document.querySelector(".rogger-run-elev svg"); const r = svg.getBoundingClientRect();
          svg.dispatchEvent(new MouseEvent("mousemove", { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true })); })()`);
        const readout = await page.ev(`document.querySelector(".rogger-elev-readout").textContent`);
        assert(/^\d+\.\d{2} mi · \d+ ft$/.test(readout), `readout: ${readout}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "a run without GPS shows stats and splits but no map",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { setup: "__FIXTURE_SNAPSHOT.route = null; __FIXTURE_SNAPSHOT.has_gps = false" });
      try {
        await page.waitFor(`document.querySelector(".rogger-run-panel")`);
        assert(!(await has(page, ".rogger-run-map")), "no map");
        assert(await has(page, ".rogger-run-splits"), "splits still shown");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "backend down shows Retry, which recovers",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { mode: "down" });
      try {
        await page.waitFor(`document.querySelector(".rogger-run-panel-host[data-state=error]")`);
        assert((await page.ev(`document.querySelector(".rogger-run-panel-host").textContent`)).includes("Couldn't load run data"), "error text");
        await page.ev(`__fake.mode = "ok"`);
        await page.click(".rogger-run-retry");
        await page.waitFor(`document.querySelector(".rogger-run-panel")`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "unshared run shows only the Strava link",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { mode: "missing" });
      try {
        await page.waitFor(`document.querySelector(".rogger-run-panel-host[data-state=missing]")`);
        assert(!(await has(page, ".rogger-run-panel")), "no panel");
        assertEqual(await page.ev(`document.querySelector(".rogger-run-panel-host a").href`), "https://www.strava.com/activities/9001");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "logs without a Strava link get no panel",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { text: "Just an easy jog." });
      try {
        await page.sleep(500);
        assert(!(await has(page, ".rogger-run-panel-host")), "no panel host");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "attaching on the new page shows a preview panel",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`__fake.connected = true; RoggerStravaUI.init()`);
        await page.waitFor(`document.querySelector(".rogger-strava-bar").dataset.state === "connected"`);
        await page.click(".rogger-strava-add");
        await page.waitFor(`document.querySelector(".rogger-strava-preview .rogger-run-panel .rogger-run-splits")`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "the run's owner can stop sharing it",
    async run({ chrome, pageUrl }) {
      const page = await openView(chrome, pageUrl, { setup: "__fake.connected = true; window.confirm = () => true" });
      try {
        await page.waitFor(`document.querySelector(".rogger-run-unshare")`);
        await page.click(".rogger-run-unshare");
        await page.waitFor(`document.querySelector(".rogger-run-panel-host[data-state=missing]")`);
        assert((await page.ev(`document.querySelector(".rogger-run-panel-host").textContent`)).includes("no longer shared"), "unshared message");
        assert((await page.ev(`__fake.calls`)).includes("strava:deleteSnapshot"), "delete requested");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "other viewers don't get a Stop sharing button",
    async run({ chrome, pageUrl }) {
      for (const setup of ["__fake.connected = false", "__fake.connected = true; __fake.athleteId = 222"]) {
        const page = await openView(chrome, pageUrl, { setup });
        try {
          await page.waitFor(`document.querySelector(".rogger-run-panel")`);
          await page.sleep(200);
          assert(!(await page.ev(`!!document.querySelector(".rogger-run-unshare")`)), `no button (${setup})`);
        } finally {
          await page.close();
        }
      }
    },
  },
];
