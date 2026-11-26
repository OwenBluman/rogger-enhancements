import { assert, assertEqual, redWords } from "./helpers.mjs";

export default [
  {
    name: "flags typos but not usernames, distances or URLs",
    async run({ chrome, pageUrl }) {
      const page = await chrome.newPage(pageUrl("new.html"));
      try {
        await page.ev(`ed.setValue("Easy run with @ben_c pased +5mi\\nhttps://www.strava.com/activities/12345678901 tday")`);
        await page.waitFor(`document.querySelectorAll(".rogger-spell-error").length >= 2`, 8000);
        const red = await redWords(page);
        assertEqual(red.sort(), ["pased", "tday"], "red-underlined words");
        assert(page.errors.length === 0, `page errors: ${page.errors}`);
      } finally {
        await page.close();
      }
    },
  },
];
