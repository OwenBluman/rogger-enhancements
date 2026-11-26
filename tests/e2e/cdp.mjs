// Minimal Chrome DevTools Protocol driver (Node 22: built-in WebSocket + fetch, no deps).

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launchChrome({ port = 9450 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "rogger-e2e-"));
  const proc = spawn(
    process.env.CHROME_PATH || DEFAULT_CHROME,
    [
      "--headless=new",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--allow-file-access-from-files",
      "--window-size=1100,900",
      "about:blank",
    ],
    { stdio: "ignore" }
  );
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try {
      await fetch(`${base}/json/version`);
      break;
    } catch {
      await sleep(100);
    }
  }
  return {
    async newPage(url) {
      const target = await (await fetch(`${base}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
      const page = await connectPage(target.webSocketDebuggerUrl);
      page.close = async () => {
        page.ws.close();
        await fetch(`${base}/json/close/${target.id}`);
      };
      await page.waitFor("document.readyState === 'complete'");
      return page;
    },
    async close() {
      const exited = new Promise((r) => proc.once("exit", r));
      proc.kill();
      await exited;
      try {
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        // Chrome helpers may still be flushing the temp profile; leaving it in the OS temp dir is harmless.
      }
    },
  };
}

async function connectPage(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    } else if (d.method === "Runtime.exceptionThrown") {
      errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const i = ++id;
      pending.set(i, resolve);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  await send("Runtime.enable");

  const page = {
    ws,
    send,
    errors,
    sleep,
    // Evaluate an expression in the page (awaits promises) and return its JSON value.
    async ev(expression) {
      const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || "evaluate failed");
      return r.result?.result?.value;
    },
    async waitFor(expression, timeoutMs = 5000) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (await page.ev(`!!(${expression})`).catch(() => false)) return;
        await sleep(50);
      }
      throw new Error(`timed out waiting for: ${expression}`);
    },
    async click(selector) {
      const box = await page.ev(
        `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2}; })()`
      );
      for (const type of ["mousePressed", "mouseReleased"]) {
        await send("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: "left", clickCount: 1 });
      }
    },
    async screenshot(file) {
      const r = await send("Page.captureScreenshot");
      fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
    },
  };
  return page;
}
