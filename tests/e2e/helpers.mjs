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
