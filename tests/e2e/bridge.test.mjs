import { assert, assertEqual, bridge } from "./helpers.mjs";

const URL_A = "https://www.strava.com/activities/111";
const URL_B = "https://www.strava.com/activities/222";

export default [
  {
    name: "applyAttachment inserts distance token and Strava line",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Felt great today.")`);
        const r = await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        assert(r.ok, `bridge reply: ${JSON.stringify(r)}`);
        assertEqual(await page.ev("ed.getValue()"), `+6.21mi Felt great today.\n${URL_A}`);
        assertEqual(await page.ev(`document.getElementById("distanceInput").value`), "6.21", "rogger distance");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "re-attaching replaces the previous token and line",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Hills.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        await bridge(page, "editor:applyAttachment", { distanceMi: 3.1, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), `+3.10mi Hills.\n${URL_B}`);
        assertEqual(await page.ev(`document.getElementById("distanceInput").value`), "3.10");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "attach still works after the user deleted the inserted text",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.ev(`ed.setValue("my own words +2mi")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 4, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), `+4.00mi my own words +2mi\n${URL_B}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "getText returns the log text (read-only view page too)",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?readonly=1&text=${encodeURIComponent("Run\n" + URL_A)}`));
      try {
        const r = await bridge(page, "editor:getText");
        assertEqual(r.text, `Run\n${URL_A}`);
      } finally {
        await page.close();
      }
    },
  },
];
