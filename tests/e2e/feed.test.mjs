import { assert, assertEqual, stravaMarker as M } from "./helpers.mjs";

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
        await page.ev(`appendUpdate("u3", 333, "Tempo<br>https://www.strava.com/activities/333")`);
        await page.waitFor(`document.querySelector("#u3 .rogger-strava-chip")`);
        assertEqual(await chips(page, "u3"), ["https://www.strava.com/activities/333"]);
        assertEqual(await chips(page, "u1"), ["https://www.strava.com/activities/111"], "no duplicate chips");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "posts with comments get a comment-count tag next to the date",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-comment-tag")`);
        assertEqual(await page.ev(`document.querySelector("#u1 .rogger-comment-tag").textContent`), "2 comments");
        assert(await page.ev(`document.querySelector("#u1 .rogger-comment-tag").parentElement.classList.contains("workoutStats")`), "inside the stats line");
        assert(await page.ev(`document.querySelector("#u1 .updatedTag").nextElementSibling.classList.contains("rogger-comment-tag")`), "right after rogger's updated tag");
        assertEqual(await page.ev(`new URL(document.querySelector("#u1 .rogger-comment-tag").href).pathname + new URL(document.querySelector("#u1 .rogger-comment-tag").href).hash`), "/workouts/111#commentsDiv");
        await page.waitFor(`__fetches.includes(222)`);
        await new Promise((r) => setTimeout(r, 100));
        assertEqual(await page.ev(`document.querySelectorAll("#u2 .rogger-comment-tag").length`), 0, "no tag without comments");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "posts loaded by scrolling get a comment tag, singular for one",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-comment-tag")`);
        await page.ev(`appendUpdate("u3", 333, "Tempo")`);
        await page.waitFor(`document.querySelector("#u3 .rogger-comment-tag")`);
        assertEqual(await page.ev(`document.querySelector("#u3 .rogger-comment-tag").textContent`), "1 comment");
        assertEqual(await page.ev(`document.querySelector("#u3 .workoutStats").firstElementChild.className`), "rogger-comment-tag", "first in the stats line when there's no updated tag");
        assertEqual(await page.ev(`__fetches.filter((id) => id === 111).length`), 1, "each workout fetched once");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "a workout page that fails to load just gets no comment tag",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.waitFor(`document.querySelector("#u1 .rogger-comment-tag")`);
        await page.ev(`appendUpdate("u4", 444, "Gone")`);
        await page.waitFor(`__fetches.includes(444)`);
        await new Promise((r) => setTimeout(r, 100));
        assertEqual(await page.ev(`document.querySelectorAll("#u4 .rogger-comment-tag").length`), 0);
        assertEqual(page.errors.length, 0, `page errors: ${page.errors}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "a post carrying the invisible marker shows its text, then the chip below it",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        await page.ev(`appendUpdate("u5", 555, ${JSON.stringify(M(555) + "Legs felt good.<br>Second line.")})`);
        await page.waitFor(`document.querySelector("#u5 .rogger-strava-chip")`);
        assertEqual(await chips(page, "u5"), ["https://www.strava.com/activities/555"]);
        const summary = `document.querySelector("#u5 .workoutSummary")`;
        assertEqual(await page.ev(`${summary}.lastElementChild.className`), "rogger-strava-chip-row", "chip row last");
        assert(await page.ev(`${summary}.textContent.trim().startsWith("Legs felt good.")`), "text first");
        assert(!(await page.ev(`/[\u2060-\u2063\u200c]/.test(${summary}.textContent)`)), "marker characters removed");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "without the extension the marker takes up no space",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("feed.html"));
      try {
        // A post as rogger renders it, with no extension to touch it.
        const widths = await page.ev(`(() => {
          const measure = (t) => { const s = document.createElement("span"); s.textContent = t; document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return w; };
          return [measure(${JSON.stringify(M(21213386707))}), measure(${JSON.stringify(M(21213386707) + "Legs")}) - measure("Legs")];
        })()`);
        assertEqual(widths, [0, 0]);
      } finally {
        await page.close();
      }
    },
  },
];
