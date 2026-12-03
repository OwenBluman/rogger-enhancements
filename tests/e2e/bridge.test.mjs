import { assert, assertEqual, bridge } from "./helpers.mjs";

const URL_A = "https://www.strava.com/activities/111";
const URL_B = "https://www.strava.com/activities/222";
const BOX = `document.getElementById("distanceInput").value`;
const LABEL = `document.getElementById("distanceLabel").textContent`;

export default [
  {
    name: "applyAttachment fills the miles box and appends only the Strava line",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Felt great today.")`);
        const r = await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        assert(r.ok, `bridge reply: ${JSON.stringify(r)}`);
        assertEqual(await page.ev("ed.getValue()"), `Felt great today.\n\n${URL_A}`);
        await page.waitFor(`${BOX} === "6.21"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "applyAttachment on an empty log leaves a line to type in, then a blank line, then the chip",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        assertEqual(await page.ev("ed.getValue()"), `\n\n${URL_A}`);
        await page.waitFor(`${BOX} === "5.00"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "re-attaching replaces the previous Strava line and distance",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Hills.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        await bridge(page, "editor:applyAttachment", { distanceMi: 3.1, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), `Hills.\n\n${URL_B}`);
        await page.waitFor(`${BOX} === "3.10"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "re-attaching removes a +X.XXmi token inserted by the previous version",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue(${JSON.stringify(`+6.21mi Felt great.\n${URL_A}`)})`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 3.1, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), `Felt great.\n\n${URL_B}`);
        await page.waitFor(`${BOX} === "3.10"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "distances typed in the log add to the Strava distance, and the pace follows",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`document.getElementById("durationMinutes").value = "40"`);
        await page.ev(`ed.setValue("Tempo.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "5.00"`);
        assertEqual(await page.ev(LABEL), "miles @ 08:00.0/mile");
        await page.ev(`ed.replaceRange(" +1mi cooldown", {line: 0, ch: 6}, undefined, "+input")`);
        await page.waitFor(`${BOX} === "6.00"`);
        assertEqual(await page.ev(LABEL), "miles @ 06:40.0/mile");
        await page.ev(`ed.replaceRange("", {line: 0, ch: 6}, {line: 0, ch: 20}, "+delete")`);
        await page.waitFor(`${BOX} === "5.00"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "editing the duration keeps the Strava distance in the miles box",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Easy +1mi")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "6.00"`);
        await page.ev(`(() => { const i = document.getElementById("durationMinutes"); i.value = "48"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
        await page.waitFor(`${LABEL} === "miles @ 08:00.0/mile"`);
        assertEqual(await page.ev(BOX), "6.00");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "deleting the Strava line takes its distance back out",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Easy +2mi")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "7.00"`);
        await page.ev(`ed.replaceRange("", {line: ed.lastLine() - 1, ch: 0}, {line: ed.lastLine(), ch: ed.getLine(ed.lastLine()).length}, "+delete")`);
        await page.waitFor(`${BOX} === "2.00"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "setStravaDistance on an editable saved workout keeps typed distances additive",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?text=${encodeURIComponent("Easy.\n" + URL_A)}`));
      try {
        // The page's own Strava UI also sends setStravaDistance (2.50, from the fixture) once
        // its panel loads; let that finish first so it can't land after ours.
        await page.waitFor(`document.querySelector(".rogger-run-panel-host")?.dataset.state === "ready"`);
        await new Promise((r) => setTimeout(r, 200));
        await page.ev(`document.getElementById("distanceInput").value = "5.00"`);
        const r = await bridge(page, "editor:setStravaDistance", { distanceMi: 5 });
        assert(r.ok, `bridge reply: ${JSON.stringify(r)}`);
        assertEqual(await page.ev(BOX), "5.00", "loading the page leaves the saved distance alone");
        await page.ev(`ed.replaceRange(" +1mi", {line: 0, ch: 5}, undefined, "+input")`);
        await page.waitFor(`${BOX} === "6.00"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "setStravaDistance ignores logs that still contain the old +X.XXmi token",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?text=${encodeURIComponent("+5.00mi Easy.\n" + URL_A)}`));
      try {
        await bridge(page, "editor:setStravaDistance", { distanceMi: 5 });
        await page.ev(`ed.replaceRange(" +1mi", {line: 0, ch: 13}, undefined, "+input")`);
        await page.waitFor(`${BOX} === "6.00"`); // rogger's own sum: 5 + 1, not 5 + 1 + 5
        await new Promise((r) => setTimeout(r, 100));
        assertEqual(await page.ev(BOX), "6.00");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "the Strava link shows as a chip instead of a raw URL",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Felt great.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`document.querySelector(".CodeMirror .rogger-strava-chip")`);
        assertEqual(await page.ev(`document.querySelector(".CodeMirror .rogger-strava-chip").href`), URL_A);
        assert(!(await page.ev(`document.querySelector(".CodeMirror-code").textContent.includes("strava.com")`)), "raw URL hidden");
        assertEqual(await page.ev("ed.getValue()"), `Felt great.\n\n${URL_A}`, "the saved text still has the link");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "typing after clicking below the text goes above the chip",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Felt great.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.ev(`ed.focus(); ed.setCursor(ed.lastLine(), 999)`); // where a click below the text lands
        await page.ev(`ed.replaceSelection(" Easy.", null, "+input")`);
        assertEqual(await page.ev("ed.getValue()"), `Felt great. Easy.\n\n${URL_A}`);
        await page.waitFor(`document.querySelector(".CodeMirror .rogger-strava-chip")`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "typing into a log that is only the chip starts a line, and a blank line, above it",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.ev(`ed.setValue(${JSON.stringify(URL_A)})`); // e.g. the user deleted the empty line
        await page.ev(`ed.focus(); ed.setCursor(0, 999)`);
        await page.ev(`ed.replaceSelection("E", null, "+input"); ed.replaceSelection("asy", null, "+input")`);
        assertEqual(await page.ev("ed.getValue()"), `Easy\n\n${URL_A}`);
        await page.waitFor(`document.querySelector(".CodeMirror .rogger-strava-chip")`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "forward-delete on the blank line doesn't merge into the chip's line",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Felt great.")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.ev(`ed.focus(); ed.setCursor(1, 0); ed.execCommand("delCharAfter")`);
        assertEqual(await page.ev("ed.getValue()"), `Felt great.\n\n${URL_A}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "the chip's remove button takes the run (and its blank line) off the log",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Easy +2mi")`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "7.00"`);
        await page.click(".CodeMirror .rogger-strava-chip-remove");
        await page.waitFor(`ed.getValue() === "Easy +2mi"`);
        await page.waitFor(`${BOX} === "2.00"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "the chip also replaces the link on read-only view pages",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?readonly=1&text=${encodeURIComponent("Run\n" + URL_A)}`));
      try {
        await page.waitFor(`document.querySelector(".CodeMirror .rogger-strava-chip")`);
        assert(!(await page.ev(`document.querySelector(".CodeMirror-code").textContent.includes("strava.com")`)), "raw URL hidden");
        assert(!(await page.ev(`!!document.querySelector(".rogger-strava-chip-remove")`)), "no remove button for viewers");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "links in the middle of a sentence are left as text",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("see ${URL_B} for the route")`);
        await new Promise((r) => setTimeout(r, 100));
        assertEqual(await page.ev(`document.querySelectorAll(".CodeMirror .rogger-strava-chip").length`), 0);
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
