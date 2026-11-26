// Runs every tests/e2e/*.test.mjs. Each file default-exports [{name, run(ctx)}].
// ctx = {chrome, pageUrl(name, query?)}. Usage: node tests/e2e/run.mjs [filter]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { launchChrome } from "./cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const filter = process.argv[2] || "";
const files = fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs") && f.includes(filter)).sort();

const chrome = await launchChrome();
const pageUrl = (name, query = "") => pathToFileURL(path.join(here, "pages", name)).href + query;
let passed = 0;
let failed = 0;
for (const file of files) {
  const { default: tests } = await import(pathToFileURL(path.join(here, file)).href);
  for (const t of tests) {
    const label = `${file.replace(".test.mjs", "")} › ${t.name}`;
    try {
      await t.run({ chrome, pageUrl });
      passed++;
      console.log(`PASS ${label}`);
    } catch (err) {
      failed++;
      console.log(`FAIL ${label}\n     ${String(err.stack || err).split("\n").slice(0, 3).join("\n     ")}`);
    }
  }
}
await chrome.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
