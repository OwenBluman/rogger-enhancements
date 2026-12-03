// The invisible marker a workout log carries for its attached Strava run.
//
// rogger shows log text exactly as written, so a visible Strava link would show
// up for people without the extension. Instead the activity id is written into
// the text as zero-width characters that render as nothing:
//
//   U+2060, then each decimal digit d of the id as two base-4 symbols
//   [U+200C, U+2061, U+2062, U+2063][d >> 2] + [...][d & 3], then U+2060.
//
// These are invisible format characters (Unicode "Cf"), which CodeMirror doesn't
// flag as special characters and rogger's form (Python str.strip) keeps.
// Loaded in both worlds: MAIN (content.js) and isolated (run-panel.js, feed.js).
(() => {
  const FRAME = "⁠";
  const SYMBOLS = ["‌", "⁡", "⁢", "⁣"];
  const MARKER_RE = /⁠((?:[‌⁡-⁣]{2})+)⁠/;
  const MARKER_RE_G = new RegExp(MARKER_RE.source, "g");

  // "21213386707" -> marker string.
  function encode(activityId) {
    const digits = String(activityId);
    if (!/^\d+$/.test(digits)) throw new Error(`not an activity id: ${activityId}`);
    return FRAME + [...digits].map((d) => SYMBOLS[d >> 2] + SYMBOLS[d & 3]).join("") + FRAME;
  }

  // First well-formed marker in text -> {id, index, length}, else null.
  function find(text) {
    MARKER_RE_G.lastIndex = 0;
    let m;
    while ((m = MARKER_RE_G.exec(text || ""))) {
      let id = "";
      for (let i = 0; i < m[1].length; i += 2) {
        const d = SYMBOLS.indexOf(m[1][i]) * 4 + SYMBOLS.indexOf(m[1][i + 1]);
        if (d > 9) {
          id = null;
          break;
        }
        id += d;
      }
      if (id) return { id, index: m.index, length: m[0].length };
    }
    return null;
  }

  const decode = (text) => find(text)?.id ?? null;
  const strip = (text) => (text || "").replace(MARKER_RE_G, "");

  self.RoggerStravaRef = { encode, decode, find, strip };
})();
