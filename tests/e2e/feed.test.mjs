import { assert, assertEqual } from "./helpers.mjs";

const chips = (page, id) => page.ev(`[...document.querySelectorAll("#${id} .rogger-strava-chip")].map((a) => a.href)`);
const text = (page, id) => page.ev(`document.querySelector("#${id} .workoutSummary").textContent.trim()`);

export default [
  {
    name: "a log line that is just a Strava link shows as a chip in the feed",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-strava-chip")`);
        assertEqual(await chips(page, "u1"), ["https://www.strava.com/activities/111"]);
        assert(!(await text(page, "u1")).includes("strava.com"), "raw URL hidden");
        assert((await text(page, "u1")).startsWith("Legs felt good."), "log text kept");
        assertEqual(await page.ev(`document.querySelector("#u1 .rogger-strava-chip").target`), "_blank");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "links in the middle of a sentence stay as text in the feed",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-strava-chip")`);
        assertEqual(await chips(page, "u2"), []);
        assert((await text(page, "u2")).includes("strava.com/activities/222"), "sentence untouched");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "posts loaded by scrolling get chips too",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-strava-chip")`);
        await page.ev(`appendUpdate("u3", "Tempo<br>https://www.strava.com/activities/333")`);
        await page.waitFor(`document.querySelector("#u3 .rogger-strava-chip")`);
        assertEqual(await chips(page, "u3"), ["https://www.strava.com/activities/333"]);
        assertEqual(await chips(page, "u1"), ["https://www.strava.com/activities/111"], "no duplicate chips");
      } finally {
        await page.close();
      }
    },
  },
];
