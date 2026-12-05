// Shared test helpers.

export function assert(cond, message) {
  if (!cond) throw new Error(message);
}

export function assertEqual(actual, expected, message = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}\n       expected ${e}\n       actual   ${a}`);
}

// Send a message to the MAIN-world editor bridge (as the isolated world does) and await its reply.
export function bridge(page, type, payload = {}) {
  return page.ev(`new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    window.addEventListener("message", function handler(e) {
      if (e.data && e.data.source === "rogger-ext" && e.data.type === "editor:result" && e.data.id === id) {
        window.removeEventListener("message", handler);
        resolve(e.data);
      }
    });
    window.postMessage({ source: "rogger-ext", type: ${JSON.stringify(type)}, id, ...${JSON.stringify(payload)} }, "*");
    setTimeout(() => resolve({ timeout: true }), 3000);
  })`);
}

export const redWords = (page) =>
  page.ev(`[...document.querySelectorAll(".rogger-spell-error")].map((e) => e.textContent)`);

// The invisible marker a log carries for its attached Strava run (spec, written out
// independently of strava-ref.js): U+2060, then each decimal digit d of the activity id
// as two base-4 symbols from [U+200C, U+2061, U+2062, U+2063], then U+2060.
const SYMBOLS = ["‌", "⁡", "⁢", "⁣"];
export const stravaMarker = (id) =>
  "⁠" + [...String(id)].map((d) => SYMBOLS[Number(d) >> 2] + SYMBOLS[Number(d) & 3]).join("") + "⁠";
