// Stand-in for rogger's workout page script (entrybase.html): the log-entry
// highlighting mode, the CodeMirror editor over #entryText, and a faithful
// reimplementation of processLogDistance(), which sums "+<n>[x<n>]<unit>" tokens
// in the log into #distanceInput and shows pace in #distanceLabel.
//
// Query string: ?readonly=1 makes a view page; ?text=... sets the initial log text.

(function () {
  const params = new URLSearchParams(location.search);
  const number = "\\d+(?:\\.\\d+)?";
  const units = "(?:mi|km|m)";
  // Real rogger declares these with top-level `var`, so they're page globals.
  const distanceRegex = (window.distanceRegex = new RegExp("\\+(?:" + number + "x)*" + number + units, "g"));
  const distanceDict = { mi: 1.0, km: 0.621371, m: 0.000621371 };

  CodeMirror.defineSimpleMode("logEntryHighlighting", {
    start: [
      { regex: /@[a-zA-Z_]+/, token: "username" },
      { regex: distanceRegex, token: "distance" },
    ],
  });

  const readOnly = params.get("readonly") === "1";
  window.logEditorCodeMirrorInstance = CodeMirror.fromTextArea(document.getElementById("entryText"), {
    mode: "logEntryHighlighting",
    lineWrapping: true,
    readOnly,
  });
  window.ed = window.logEditorCodeMirrorInstance;
  ed.setValue(params.get("text") || "");

  window.processLogDistance = function () {
    const matches = ed.getValue().match(distanceRegex);
    if (!matches) return;
    let total = 0;
    for (const m of matches) {
      let sub = 1;
      for (const q of m.match(new RegExp(number, "g"))) sub *= Number(q);
      total += sub * distanceDict[m.match(new RegExp(units + "$"))[0]];
    }
    document.getElementById("distanceInput").value = total.toFixed(2);
    const h = Number(document.getElementById("durationHours").value || 0);
    const mnt = Number(document.getElementById("durationMinutes").value || 0);
    const s = Number(document.getElementById("durationSeconds").value || 0);
    const label = document.getElementById("distanceLabel");
    label.textContent = "miles";
    if (h || mnt || s) {
      const perMile = (h * 3600 + mnt * 60 + s) / total;
      label.textContent += " @ " + Math.floor(perMile / 60) + ":" + String(Math.round(perMile % 60)).padStart(2, "0");
    }
  };
  if (!readOnly) ed.on("change", window.processLogDistance);
})();
