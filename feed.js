// rogger's feed (and anywhere else logs are shown as plain text, via
// {{ workout.entry|linebreaksbr }}): show a log line that is just a Strava
// link as the same "Strava run" chip the editor uses (see content.js).
// Runs in the isolated world; posts added later by infinite scroll are handled too.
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
    for (const node of [...summary.childNodes]) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const m = STRAVA_LINE_RE.exec(node.nodeValue);
      if (m) node.replaceWith(chip(m[1]));
    }
  }

  function scan(root) {
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches(".workoutSummary")) chipify(root);
    root.querySelectorAll(".workoutSummary").forEach(chipify);
  }

  scan(document.body);
  new MutationObserver((records) => {
    for (const r of records) r.addedNodes.forEach(scan);
  }).observe(document.body, { childList: true, subtree: true });
})();
