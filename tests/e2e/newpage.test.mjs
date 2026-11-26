import { assert, assertEqual } from "./helpers.mjs";

const val = (page, id) => page.ev(`document.getElementById(${JSON.stringify(id)}).value`);
const barText = (page) => page.ev(`document.querySelector(".rogger-strava-bar")?.textContent || ""`);

async function openNew(chrome, pageUrl, { connected = true, mode = "ok" } = {}) {
  const page = await chrome.newPage(pageUrl("new.html"));
  // Configure the fake background, then let the UI (re)initialise against it.
  await page.ev(`__fake.connected = ${connected}; __fake.mode = ${JSON.stringify(mode)}; window.RoggerStravaUI.init()`);
  await page.waitFor(`document.querySelector(".rogger-strava-bar[data-state]") && document.querySelector(".rogger-strava-bar").dataset.state !== "loading"`);
  return page;
}

export default [
  {
    name: "shows Connect Strava when not connected; connecting lists runs",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl, { connected: false });
      try {
        assertEqual(await page.ev(`document.querySelector(".rogger-strava-bar").dataset.state`), "disconnected");
        assert((await barText(page)).includes("Connect Strava"), "connect button shown");
        // The bar sits directly above the log editor.
        assert(await page.ev(`document.querySelector(".rogger-strava-bar").nextElementSibling.classList.contains("CodeMirror")`), "bar above editor");
        await page.click(".rogger-strava-connect");
        await page.waitFor(`document.querySelector(".rogger-strava-bar").dataset.state === "connected"`);
        const options = await page.ev(`[...document.querySelectorAll(".rogger-strava-runs option")].map((o) => o.textContent)`);
        assertEqual(options, ["Nov 12 · Morning Run · 2.50 mi", "Nov 10 · Easy Run · 4.02 mi"]);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "Add latest run auto-fills title, date, time and distance",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl);
      try {
        await page.ev(`ed.setValue("Legs felt good.")`);
        await page.click(".rogger-strava-add");
        await page.waitFor(`document.getElementById("distanceInput").value === "2.50"`);
        assertEqual(await val(page, "titleText"), "Morning Run");
        assertEqual(await val(page, "dateText"), "2026.11.12");
        assertEqual([await val(page, "durationHours"), await val(page, "durationMinutes"), await val(page, "durationSeconds")], ["0", "20", "00"]);
        assertEqual(await page.ev("ed.getValue()"), "+2.50mi Legs felt good.\nhttps://www.strava.com/activities/9001");
        assert((await page.ev(`document.getElementById("distanceLabel").textContent`)).includes("8:00"), "rogger pace label");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "attaching does not overwrite a title the user typed",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl);
      try {
        await page.ev(`document.getElementById("titleText").value = "Tempo Tuesday"`);
        await page.click(".rogger-strava-add");
        await page.waitFor(`document.getElementById("distanceInput").value === "2.50"`);
        assertEqual(await val(page, "titleText"), "Tempo Tuesday");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "picking an older run from the dropdown attaches that run",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl);
      try {
        await page.ev(`const s = document.querySelector(".rogger-strava-runs"); s.value = "9000"; s.dispatchEvent(new Event("change"))`);
        await page.click(".rogger-strava-add");
        await page.waitFor(`document.getElementById("distanceInput").value === "4.02"`);
        assert((await page.ev("ed.getValue()")).endsWith("/activities/9000"), "older run linked");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "backend down: shows an error and the form still submits",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl, { mode: "down" });
      try {
        assertEqual(await page.ev(`document.querySelector(".rogger-strava-bar").dataset.state`), "error");
        assert((await barText(page)).includes("log will still save"), `message: ${await barText(page)}`);
        await page.click("#saveEntryButton");
        await page.waitFor("window.__submitted === true");
        assert(page.errors.length === 0, `page errors: ${page.errors}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "revoked Strava access falls back to Connect Strava",
    async run({ chrome, pageUrl }) {
      const page = await openNew(chrome, pageUrl, { mode: "disconnected" });
      try {
        assertEqual(await page.ev(`document.querySelector(".rogger-strava-bar").dataset.state`), "disconnected");
      } finally {
        await page.close();
      }
    },
  },
];
