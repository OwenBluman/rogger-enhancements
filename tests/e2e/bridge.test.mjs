import { assert, assertEqual, bridge, stravaMarker as M } from "./helpers.mjs";

const URL_A = "https://www.strava.com/activities/111";
const URL_B = "https://www.strava.com/activities/222";
const BOX = `document.getElementById("distanceInput").value`;
const LABEL = `document.getElementById("distanceLabel").textContent`;
const CHIP = ".CodeMirror .rogger-strava-chip";
const firstLineText = `document.querySelector(".CodeMirror-line").textContent`;
const setText = (page, text) => page.ev(`ed.setValue(${JSON.stringify(text)})`);
const typeAtEnd = (page, text) =>
  page.ev(`ed.replaceRange(${JSON.stringify(text)}, {line: ed.lastLine(), ch: ed.getLine(ed.lastLine()).length}, undefined, "+input")`);

export default [
  // ------------------------------------------------ attaching (invisible marker)
  {
    name: "applyAttachment fills the miles box and saves the run as an invisible marker",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, "Felt great today.");
        const r = await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        assert(r.ok, `bridge reply: ${JSON.stringify(r)}`);
        assertEqual(await page.ev("ed.getValue()"), M(111) + "Felt great today.");
        await page.waitFor(`${BOX} === "6.21"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "the marker shows nothing in the text; the chip appears below the log",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, "Felt great.\nSecond line.");
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
        assertEqual(await page.ev(firstLineText), "Felt great.");
        assertEqual(await page.ev(`document.querySelector(${JSON.stringify(CHIP)}).href`), URL_A);
        assert(await page.ev(`!!document.querySelector(${JSON.stringify(CHIP)}).closest(".CodeMirror-linewidget")`), "chip is a widget below the text");
        assert(await page.ev(`[...document.querySelectorAll(".CodeMirror-line")].pop().parentElement.contains(document.querySelector(${JSON.stringify(CHIP)}))`), "under the last line");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "applyAttachment on an empty log saves just the marker",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        assertEqual(await page.ev("ed.getValue()"), M(111));
        await page.waitFor(`${BOX} === "5.00"`);
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "re-attaching replaces the previous run's marker and distance",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, "Hills.");
        await bridge(page, "editor:applyAttachment", { distanceMi: 6.214, activityUrl: URL_A });
        await bridge(page, "editor:applyAttachment", { distanceMi: 3.1, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), M(222) + "Hills.");
        await page.waitFor(`${BOX} === "3.10"`);
        assertEqual(await page.ev(`document.querySelectorAll(${JSON.stringify(CHIP)}).length`), 1);
        assertEqual(await page.ev(`document.querySelector(${JSON.stringify(CHIP)}).href`), URL_B);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "re-attaching converts an older post's +X.XXmi token and visible link",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, `+6.21mi Felt great.\n\n${URL_A}`);
        await bridge(page, "editor:applyAttachment", { distanceMi: 3.1, activityUrl: URL_B });
        assertEqual(await page.ev("ed.getValue()"), M(222) + "Felt great.");
        await page.waitFor(`${BOX} === "3.10"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "typing after the text keeps the marker and the chip",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, "Felt great.");
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.ev(`ed.focus(); ed.setCursor(ed.lastLine(), 999)`);
        await page.ev(`ed.replaceSelection(" Easy.", null, "+input"); ed.replaceSelection("\\nMore.", null, "+input")`);
        assertEqual(await page.ev("ed.getValue()"), M(111) + "Felt great. Easy.\nMore.");
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
        assert(await page.ev(`[...document.querySelectorAll(".CodeMirror-line")].pop().parentElement.contains(document.querySelector(${JSON.stringify(CHIP)}))`), "chip follows the new last line");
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
        await setText(page, "Tempo.");
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "5.00"`);
        assertEqual(await page.ev(LABEL), "miles @ 08:00.0/mile");
        await typeAtEnd(page, " +1mi cooldown");
        await page.waitFor(`${BOX} === "6.00"`);
        assertEqual(await page.ev(LABEL), "miles @ 06:40.0/mile");
        await page.ev(`ed.replaceRange("", {line: 0, ch: ed.getLine(0).length - 14}, {line: 0, ch: ed.getLine(0).length}, "+delete")`);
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
        await setText(page, "Easy +1mi");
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
    name: "the chip's remove button takes the run and its distance off the log",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, "Easy +2mi");
        await bridge(page, "editor:applyAttachment", { distanceMi: 5, activityUrl: URL_A });
        await page.waitFor(`${BOX} === "7.00"`);
        await page.click(".CodeMirror .rogger-strava-chip-remove");
        await page.waitFor(`ed.getValue() === "Easy +2mi"`);
        await page.waitFor(`${BOX} === "2.00"`);
        await page.waitFor(`!document.querySelector(${JSON.stringify(CHIP)})`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "setStravaDistance on an editable saved workout keeps typed distances additive",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?text=${encodeURIComponent(M(111) + "Easy.")}`));
      try {
        // The page's own Strava UI also sends setStravaDistance (2.50, from the fixture) once
        // its panel loads; let that finish first so it can't land after ours.
        await page.waitFor(`document.querySelector(".rogger-run-panel-host")?.dataset.state === "ready"`);
        await new Promise((r) => setTimeout(r, 200));
        await page.ev(`document.getElementById("distanceInput").value = "5.00"`);
        const r = await bridge(page, "editor:setStravaDistance", { distanceMi: 5 });
        assert(r.ok, `bridge reply: ${JSON.stringify(r)}`);
        assertEqual(await page.ev(BOX), "5.00", "loading the page leaves the saved distance alone");
        await typeAtEnd(page, " +1mi");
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
    name: "read-only view pages hide the marker and show the chip without a remove button",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?readonly=1&text=${encodeURIComponent(M(111) + "Run")}`));
      try {
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
        assertEqual(await page.ev(firstLineText), "Run");
        assertEqual(await page.ev(`document.querySelector(${JSON.stringify(CHIP)}).href`), URL_A);
        assert(!(await page.ev(`!!document.querySelector(".rogger-strava-chip-remove")`)), "no remove button for viewers");
      } finally {
        await page.close();
      }
    },
  },

  // ------------------------------------- older posts: a visible Strava link line
  {
    name: "an older post's Strava link line shows as a chip instead of a raw URL",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, `Felt great.\n\n${URL_A}`);
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
        assertEqual(await page.ev(`document.querySelector(${JSON.stringify(CHIP)}).href`), URL_A);
        assert(!(await page.ev(`document.querySelector(".CodeMirror-code").textContent.includes("strava.com")`)), "raw URL hidden");
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "older post: typing after clicking below the text goes above the chip",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, `Felt great.\n\n${URL_A}`);
        await page.ev(`ed.focus(); ed.setCursor(ed.lastLine(), 999)`); // where a click below the text lands
        await page.ev(`ed.replaceSelection(" Easy.", null, "+input")`);
        assertEqual(await page.ev("ed.getValue()"), `Felt great. Easy.\n\n${URL_A}`);
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "older post: typing into a log that is only the link starts a line above it",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, URL_A);
        await page.ev(`ed.focus(); ed.setCursor(0, 999)`);
        await page.ev(`ed.replaceSelection("E", null, "+input"); ed.replaceSelection("asy", null, "+input")`);
        assertEqual(await page.ev("ed.getValue()"), `Easy\n\n${URL_A}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "older post: forward-delete on the blank line doesn't merge into the link's line",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, `Felt great.\n\n${URL_A}`);
        await page.ev(`ed.focus(); ed.setCursor(1, 0); ed.execCommand("delCharAfter")`);
        assertEqual(await page.ev("ed.getValue()"), `Felt great.\n\n${URL_A}`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "older post: the chip's remove button takes the link line (and its blank line) off",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await setText(page, `Easy +2mi\n\n${URL_A}`);
        await page.waitFor(`document.querySelector(".CodeMirror .rogger-strava-chip-remove")`);
        await page.click(".CodeMirror .rogger-strava-chip-remove");
        await page.waitFor(`ed.getValue() === "Easy +2mi"`);
      } finally {
        await page.close();
      }
    },
  },
  {
    name: "older post: the chip also replaces the link on read-only view pages",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("view.html", `?readonly=1&text=${encodeURIComponent("Run\n" + URL_A)}`));
      try {
        await page.waitFor(`document.querySelector(${JSON.stringify(CHIP)})`);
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
        await setText(page, `see ${URL_B} for the route`);
        await new Promise((r) => setTimeout(r, 100));
        assertEqual(await page.ev(`document.querySelectorAll(${JSON.stringify(CHIP)}).length`), 0);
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
