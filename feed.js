// rogger's home feed (homepage/updates.html), in the isolated world:
//   - a post's attached Strava run (its invisible marker, see strava-ref.js) shows
//     as the same "Strava run" chip the editor uses, below the text; in older posts
//     a line that is just a Strava link becomes that chip;
//   - posts with comments get an "N comments" tag beside rogger's red "updated"
//     tag. rogger lists comments only on each workout's page, so we load that page
//     (same origin, the viewer's own login) and count them.
// Posts added later by infinite scroll are handled too.
(() => {
  const STRAVA_LINE_RE = /^\s*(https:\/\/www\.strava\.com\/activities\/\d+)\s*$/;

  function chip(url) {
    const a = document.createElement("a");
    a.className = "rogger-strava-chip";
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Strava run ↗";
    a.title = url;
    return a;
  }

  function chipify(summary) {
    let markerId = null;
    for (const node of [...summary.childNodes]) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      // The invisible marker (strava-ref.js): drop it, and show the chip below the text.
      const ref = self.RoggerStravaRef.find(node.nodeValue);
      if (ref) {
        markerId ||= ref.id;
        node.nodeValue = self.RoggerStravaRef.strip(node.nodeValue);
      }
      // Older posts: a line that is just a visible Strava link.
      const m = STRAVA_LINE_RE.exec(node.nodeValue);
      if (m) node.replaceWith(chip(m[1]));
    }
    if (markerId && !summary.querySelector(":scope > .rogger-strava-chip-row")) {
      const row = document.createElement("div");
      row.className = "rogger-strava-chip-row";
      row.append(chip(`https://www.strava.com/activities/${markerId}`));
      summary.append(row);
    }
  }

  // ------------------------------------------------------- comment counts

  const MAX_PARALLEL = 3;
  const counts = new Map(); // workout path -> Promise<number | null>
  const queue = [];
  let active = 0;

  function pump() {
    while (active < MAX_PARALLEL && queue.length) {
      const job = queue.shift();
      active++;
      job().finally(() => {
        active--;
        pump();
      });
    }
  }

  function commentCount(path) {
    if (!counts.has(path)) {
      counts.set(path, new Promise((resolve) => {
        queue.push(async () => {
          try {
            const res = await fetch(path, { credentials: "same-origin" });
            if (!res.ok) return resolve(null);
            const doc = new DOMParser().parseFromString(await res.text(), "text/html");
            resolve(doc.querySelectorAll("#commentsHolder .comment").length);
          } catch {
            resolve(null);
          }
        });
        pump();
      }));
    }
    return counts.get(path);
  }

  async function tagComments(update) {
    if (update.dataset.roggerComments) return;
    update.dataset.roggerComments = "pending";
    const link = update.querySelector(".workoutLink");
    const stats = update.querySelector(".workoutStats");
    const path = link && new URL(link.href, location.href).pathname;
    if (!stats || !path || !/\/workouts\/\d+\/?$/.test(path)) return;
    const n = await commentCount(path);
    update.dataset.roggerComments = String(n ?? "error");
    if (!n) return;
    const tag = document.createElement("a");
    tag.className = "rogger-comment-tag";
    tag.href = `${path}#commentsDiv`;
    tag.textContent = `${n} comment${n === 1 ? "" : "s"}`;
    const updated = stats.querySelector(":scope > .updatedTag");
    if (updated) updated.after(tag);
    else stats.prepend(tag);
  }

  // ---------------------------------------------------------------- scanning

  function scan(root) {
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches(".workoutSummary")) chipify(root);
    root.querySelectorAll(".workoutSummary").forEach(chipify);
    if (root.matches(".update")) tagComments(root);
    root.querySelectorAll(".update").forEach(tagComments);
  }

  scan(document.body);
  new MutationObserver((records) => {
    for (const r of records) r.addedNodes.forEach(scan);
  }).observe(document.body, { childList: true, subtree: true });
})();
