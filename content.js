// Spell check and autocorrect for rogger's workout log editor.
//
// Runs in the page's MAIN world at document_start so it can hook CodeMirror
// before rogger creates the editor.
//
// Why not Chrome's native spell check: rogger's editor is CodeMirror 5, which
// re-renders a line's DOM as you type (to re-apply syntax highlighting). That
// wipes Chrome's spelling markers. Instead we check words ourselves
// (spell-engine.js) and underline them with CodeMirror text marks, which
// survive re-renders.
//
// Behaves like a phone/iMessage spell checker:
//   - the word you're typing isn't flagged until the cursor leaves it, and
//     checking waits for a short pause in typing;
//   - when you finish a word (space or punctuation), confident typo fixes are
//     applied automatically, shown with a fading blue underline; Cmd/Ctrl+Z or
//     right-click -> "Change back" undoes it;
//   - right-clicking a red-underlined word shows suggestions ranked by word
//     frequency and the surrounding words; picking one replaces it.
//
// @usernames and +distances (e.g. "+5mi", "+4x400m") are never touched.

(() => {
  const LOG = "[rogger++]";
  const ERROR_CLASS = "rogger-spell-error";
  const AUTOCORRECTED_CLASS = "rogger-autocorrected";
  const SCAN_DELAY_MS = 500;       // pause in typing before re-checking
  const LEAVE_WORD_DELAY_MS = 150; // re-check soon after the cursor leaves a word
  const MAX_SUGGESTIONS = 5;
  // Storage keys keep the extension's old name so saved words and settings survive the rename.
  const USER_DICT_KEY = "rogger-enhancements:dictionary";
  const AUTOCORRECT_KEY = "rogger-enhancements:autocorrect";
  const WORD_END_CHARS = /^[\s.,!?;:)\]}"]$/;

  // Accepted as correct: running terms, texting shorthand, brands.
  const EXTRA_WORDS = (
    "fartlek fartleks cooldown cooldowns warmup warmups striders xc pr prs pb pbs vo2 vo2max " +
    "kms ks mi mis km hm strava garmin coros whoop hoka hokas asics saucony brooks nike gu gus " +
    "negs sesh rogger kipchoge bekele " +
    "lol lmao idk tbh ngl haha hahaha omw ttyl ok tmrw ppl bc cuz mins hrs secs yall nite"
  ).split(" ");

  // Running vocabulary, ranked higher in suggestions on this site.
  const BOOST_WORDS = (
    "run runs ran running runner easy pace paced pacing tempo tempos split splits mile miles mileage " +
    "km kms stride strides hill hills repeats reps rep interval intervals threshold recovery recover " +
    "workout workouts race races raced racing sore soreness achy tired legs calf calves hamstring " +
    "hamstrings quad quads shin shins knee knees ankle hip hips warmup cooldown jog jogged jogging " +
    "long track trail trails loop loops fartlek steady progression negative cadence stretch stretched " +
    "stretching foam rolled lift lifted core drills shoes lap laps marathon xc"
  ).split(" ");

  // URLs, usernames and distances are matched (and skipped) before plain words.
  const TOKEN_RE = /https?:\/\/\S+|@[A-Za-z0-9_]+|\+(?:\d+(?:\.\d+)?x)*\d+(?:\.\d+)?[A-Za-z]*|[A-Za-z0-9'’]+/g;

  const userWords = new Set(storageGet(USER_DICT_KEY, []));
  const ignoredWords = new Set();   // "Ignore" for the rest of this page view
  const noAutocorrect = new Set();  // words the user reverted this page view
  let autocorrectOn = storageGet(AUTOCORRECT_KEY, true);

  let engine = null;
  let loadStarted = false;
  const editors = new Map(); // cm -> per-editor state

  // -------------------------------------------------------------- storage

  function storageGet(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage unavailable: the setting lasts for this page view only.
    }
  }

  // ---------------------------------------------------------------- words

  function isCorrect(word) {
    const lower = word.toLowerCase();
    if (userWords.has(lower) || ignoredWords.has(lower)) return true;
    return engine.isCorrect(word);
  }

  // Plain words in a line, with usernames, distances and numbers left out.
  function wordsInLine(text) {
    const words = [];
    TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = TOKEN_RE.exec(text))) {
      const tok = m[0];
      if (tok[0] === "@" || tok[0] === "+" || /^https?:\/\//.test(tok)) continue;
      // Trim surrounding apostrophes/quotes: 'hello' -> hello
      const lead = tok.match(/^['’]*/)[0].length;
      const trail = tok.match(/['’]*$/)[0].length;
      const word = tok.slice(lead, tok.length - trail);
      if (!word || /\d/.test(word)) continue; // skip "400m", "6x", "10"
      const start = m.index + lead;
      words.push({ word: word.replace(/’/g, "'"), start, end: start + word.length });
    }
    return words;
  }

  // Neighbouring words in the same sentence, used as context for ranking.
  function contextFor(text, words, index) {
    const w = words[index];
    const before = words[index - 1];
    const after = words[index + 1];
    const prev = before && /^\s+$/.test(text.slice(before.end, w.start)) ? before.word : null;
    const next = after && /^\s+$/.test(text.slice(w.end, after.start)) ? after.word : null;
    return { prev, next };
  }

  // The word the cursor is touching (inside it or right at either edge).
  function wordAtCursor(cm) {
    const cur = cm.getCursor();
    const hit = wordsInLine(cm.getLine(cur.line)).find((w) => w.start <= cur.ch && cur.ch <= w.end);
    return hit ? { line: cur.line, start: hit.start } : null;
  }

  function sameWord(a, b) {
    return a && b && a.line === b.line && a.start === b.start;
  }

  function matchCase(original, suggestion) {
    if (original.length > 1 && original === original.toUpperCase()) return suggestion.toUpperCase();
    if (original[0] === original[0].toUpperCase()) return suggestion[0].toUpperCase() + suggestion.slice(1);
    return suggestion;
  }

  function getSuggestions(word, ctx) {
    const seen = new Set();
    const out = [];
    for (const s of engine.suggest(word, { ...ctx, limit: MAX_SUGGESTIONS + 2 })) {
      const fixed = matchCase(word, s);
      if (fixed.toLowerCase() === word.toLowerCase() || seen.has(fixed)) continue;
      seen.add(fixed);
      out.push(fixed);
    }
    return out.slice(0, MAX_SUGGESTIONS);
  }

  // Warm the engine's per-word cache in idle time so right-click is instant.
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 50));
  const warmed = new Set();
  function warmSuggestions(word) {
    const key = word.toLowerCase();
    if (warmed.has(key)) return;
    warmed.add(key);
    idle(() => engine.suggest(word));
  }

  // ------------------------------------------------------------- scanning

  function scan(cm) {
    const state = editors.get(cm);
    if (!state || !engine) return;
    clearTimeout(state.timer);
    const skip = state.pending; // word being typed, if any
    cm.operation(() => {
      state.marks.forEach((m) => m.clear());
      state.marks = [];
      cm.eachLine((handle) => {
        const line = cm.getLineNumber(handle);
        const words = wordsInLine(handle.text);
        words.forEach((w, i) => {
          if (skip && skip.line === line && skip.start === w.start) return;
          if (isCorrect(w.word)) return;
          const mark = cm.markText(
            { line, ch: w.start },
            { line, ch: w.end },
            { className: ERROR_CLASS, clearWhenEmpty: true }
          );
          mark.roggerWord = w.word;
          mark.roggerContext = contextFor(handle.text, words, i);
          state.marks.push(mark);
          warmSuggestions(w.word);
        });
      });
    });
  }

  function scheduleScan(cm, delay) {
    const state = editors.get(cm);
    clearTimeout(state.timer);
    state.timer = setTimeout(() => scan(cm), delay);
  }

  // Remove marks the cursor is inside (the user is editing that word).
  function dropMarksAtCursor(cm, marks) {
    const cur = cm.getCursor();
    return marks.filter((m) => {
      const r = m.find();
      if (!r || (r.from.line === cur.line && r.from.ch <= cur.ch && cur.ch <= r.to.ch)) {
        m.clear();
        return false;
      }
      return true;
    });
  }

  // ----------------------------------------------------------- autocorrect

  // Called after a single typed character. If it ends a word, maybe fix it.
  function maybeAutocorrect(cm, state, change) {
    if (!autocorrectOn || !engine) return;
    const typed = change.text.length === 1 ? change.text[0] : change.text.length === 2 ? "\n" : "";
    if (typed.length !== 1 || !WORD_END_CHARS.test(typed)) return;

    const lineNo = change.from.line;
    const text = cm.getLine(lineNo);
    const words = wordsInLine(text);
    const i = words.findIndex((w) => w.end === change.from.ch);
    if (i < 0) return;
    const w = words[i];
    const word = w.word;
    if (word.length < 3 || noAutocorrect.has(word.toLowerCase()) || isCorrect(word)) return;
    // Leave likely names and acronyms alone: capitalised mid-sentence, or ALL CAPS.
    const before = text.slice(0, w.start).trimEnd();
    const sentenceStart = before === "" || /[.!?]$/.test(before);
    if (/[A-Z]/.test(word.slice(1)) || (/^[A-Z]/.test(word) && !sentenceStart)) return;

    const fix = engine.autocorrect(word, { prev: contextFor(text, words, i).prev });
    if (!fix) return;
    const replacement = matchCase(word, fix);
    const from = { line: lineNo, ch: w.start };
    const to = { line: lineNo, ch: w.end };
    cm.replaceRange(replacement, from, to, "+autocorrect");
    const mark = cm.markText(from, { line: lineNo, ch: w.start + replacement.length }, {
      className: AUTOCORRECTED_CLASS,
      clearWhenEmpty: true,
    });
    mark.roggerOriginal = word;
    state.autoMarks.push(mark);
    state.lastAutocorrect = { original: word, replacement };
  }

  function revertAutocorrect(cm, mark) {
    const r = mark.find();
    if (!r) return;
    noAutocorrect.add(mark.roggerOriginal.toLowerCase());
    mark.clear();
    cm.replaceRange(mark.roggerOriginal, r.from, r.to, "+spellcheck");
    cm.focus();
  }

  // ---------------------------------------------------------- per editor

  function attachToEditor(cm) {
    // Don't spell check read-only views of entries (e.g. someone else's log).
    if (cm.getOption("readOnly")) return;
    const state = { marks: [], autoMarks: [], pending: null, timer: null, lastAutocorrect: null };
    editors.set(cm, state);

    cm.on("changes", (_cm, changes) => {
      const origins = changes.map((c) => c.origin);
      if (origins.includes("+autocorrect")) return; // our own fix; already handled

      // Undoing an autocorrect: don't autocorrect that word again.
      if (origins.includes("undo") && state.lastAutocorrect) {
        const restored = changes.some((c) => c.text.join("\n").includes(state.lastAutocorrect.original));
        if (restored) noAutocorrect.add(state.lastAutocorrect.original.toLowerCase());
        state.lastAutocorrect = null;
      }

      const typed = origins.some((o) => o === "+input" || o === "+delete");
      if (typed) {
        state.lastAutocorrect = null;
        const last = changes[changes.length - 1];
        if (last.origin === "+input") maybeAutocorrect(cm, state, last);
        // Hold off on the word being typed until the cursor leaves it.
        state.pending = wordAtCursor(cm);
        state.marks = dropMarksAtCursor(cm, state.marks);
        state.autoMarks = dropMarksAtCursor(cm, state.autoMarks);
      } else {
        state.pending = null; // paste, undo, our own replacement, etc.
      }
      scheduleScan(cm, SCAN_DELAY_MS);
    });

    cm.on("cursorActivity", () => {
      if (state.pending && !sameWord(state.pending, wordAtCursor(cm))) {
        state.pending = null;
        scheduleScan(cm, LEAVE_WORD_DELAY_MS);
      }
    });

    cm.on("blur", () => {
      if (state.pending) {
        state.pending = null;
        scheduleScan(cm, LEAVE_WORD_DELAY_MS);
      }
    });

    // Capture phase so we run before CodeMirror's own context-menu handling.
    cm.getWrapperElement().addEventListener("contextmenu", (e) => onContextMenu(cm, e), true);

    loadDictionaries();
  }

  // --------------------------------------------------------- context menu

  let menuEl = null;

  function markAtEvent(cm, e) {
    const state = editors.get(cm);
    const pos = cm.coordsChar({ left: e.clientX, top: e.clientY }, "window");
    for (const mark of [...state.marks, ...state.autoMarks]) {
      const r = mark.find();
      if (!r || r.from.line !== pos.line || pos.ch < r.from.ch || pos.ch > r.to.ch) continue;
      // coordsChar snaps to the nearest character, so confirm the click is on the word.
      const left = cm.charCoords(r.from, "window").left;
      const right = cm.charCoords(r.to, "window").left;
      if (e.clientX >= left && e.clientX <= right) return { mark, range: r };
    }
    return null;
  }

  function onContextMenu(cm, e) {
    if (!engine) return;
    const hit = markAtEvent(cm, e);
    if (!hit) return; // not on a misspelling or autocorrection: normal menu
    e.preventDefault();
    e.stopPropagation();
    showMenu(cm, hit, e.clientX, e.clientY);
  }

  function closeMenu() {
    if (!menuEl) return;
    menuEl.remove();
    menuEl = null;
    document.removeEventListener("mousedown", onDocMouseDown, true);
    document.removeEventListener("keydown", onMenuKey, true);
    window.removeEventListener("scroll", closeMenu, true);
    window.removeEventListener("resize", closeMenu);
    window.removeEventListener("blur", closeMenu);
  }

  function onDocMouseDown(e) {
    if (menuEl && !menuEl.contains(e.target)) closeMenu();
  }

  function onMenuKey(e) {
    if (!menuEl) return;
    const items = [...menuEl.querySelectorAll("[data-item]:not(:disabled)")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") closeMenu();
    else if (e.key === "ArrowDown") items[(i + 1) % items.length].focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length].focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function showMenu(cm, { mark, range }, x, y) {
    closeMenu();
    menuEl = document.createElement("div");
    menuEl.className = "rogger-spell-menu";
    menuEl.setAttribute("role", "menu");

    const addItem = (label, onPick, extraClass) => {
      const item = document.createElement("button");
      item.type = "button";
      item.dataset.item = "";
      item.setAttribute("role", "menuitem");
      item.className = "rogger-spell-item" + (extraClass ? " " + extraClass : "");
      item.textContent = label;
      item.addEventListener("click", () => {
        closeMenu();
        onPick();
      });
      menuEl.appendChild(item);
      return item;
    };
    const addSeparator = () => {
      const hr = document.createElement("div");
      hr.className = "rogger-spell-sep";
      menuEl.appendChild(hr);
    };
    const rescanAll = () => editors.forEach((_, ed) => scan(ed));

    if (mark.roggerOriginal) {
      // An autocorrected word.
      addItem(`Change back to “${mark.roggerOriginal}”`, () => revertAutocorrect(cm, mark), "rogger-spell-suggestion");
    } else {
      const word = mark.roggerWord;
      const list = getSuggestions(word, mark.roggerContext || {});
      if (!list.length) addItem("No suggestions", () => {}, "rogger-spell-muted").disabled = true;
      list.forEach((s) =>
        addItem(s, () => {
          cm.replaceRange(s, range.from, range.to, "+spellcheck");
          cm.focus();
          cm.setCursor({ line: range.from.line, ch: range.from.ch + s.length });
        }, "rogger-spell-suggestion")
      );
      addSeparator();
      addItem(`Add “${word}” to dictionary`, () => {
        userWords.add(word.toLowerCase());
        storageSet(USER_DICT_KEY, [...userWords]);
        rescanAll();
      });
      addItem("Ignore", () => {
        ignoredWords.add(word.toLowerCase());
        rescanAll();
      });
    }
    addSeparator();
    addItem(autocorrectOn ? "Turn off autocorrect" : "Turn on autocorrect", () => {
      autocorrectOn = !autocorrectOn;
      storageSet(AUTOCORRECT_KEY, autocorrectOn);
    }, "rogger-spell-muted-action");

    document.body.appendChild(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 4)) + "px";
    menuEl.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 4)) + "px";
    menuEl.querySelector("[data-item]:not(:disabled)")?.focus({ preventScroll: true });

    document.addEventListener("mousedown", onDocMouseDown, true);
    document.addEventListener("keydown", onMenuKey, true);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
  }

  // ---------------------------------------------------------------- setup

  async function loadDictionaries() {
    if (loadStarted) return;
    loadStarted = true;
    try {
      const base = document.documentElement.dataset.roggerExtBase;
      const get = (path) => fetch(base + path).then((r) => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.text();
      });
      const [aff, dic, unigramText, bigramText] = await Promise.all([
        get("vendor/typo/dictionaries/en_US/en_US.aff"),
        get("vendor/typo/dictionaries/en_US/en_US.dic"),
        get("vendor/symspell/frequency_dictionary_en_82_765.txt"),
        get("vendor/symspell/frequency_bigramdictionary_en_243_342.txt"),
      ]);
      // Typo.js parses in idle time so the page stays responsive.
      new window.Typo("en_US", aff, dic, {
        asyncLoad: true,
        loadedCallback(typo) {
          engine = window.RoggerSpellEngine.create({
            unigramText,
            bigramText,
            typo,
            extraWords: EXTRA_WORDS,
            boostWords: BOOST_WORDS,
          });
          editors.forEach((_, cm) => scan(cm));
        },
      });
    } catch (err) {
      console.warn(LOG, "Could not load spell check dictionaries:", err);
    }
  }

  function addStyles() {
    const style = document.createElement("style");
    style.textContent = `
      .${ERROR_CLASS} {
        text-decoration: underline wavy #e5484d;
        text-decoration-skip-ink: none;
        text-underline-offset: 3px;
      }
      @keyframes rogger-autocorrect-fade {
        from { text-decoration-color: rgba(0, 122, 255, 0.9); }
        to { text-decoration-color: rgba(0, 122, 255, 0); }
      }
      .${AUTOCORRECTED_CLASS} {
        text-decoration: underline solid;
        text-decoration-thickness: 2px;
        text-underline-offset: 3px;
        animation: rogger-autocorrect-fade 4s ease-in forwards;
      }
      .rogger-spell-menu {
        position: fixed;
        z-index: 2147483647;
        min-width: 180px;
        padding: 4px;
        background: #fff;
        border: 1px solid rgba(0, 0, 0, 0.12);
        border-radius: 8px;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
        font: 13px/1.3 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: #1f1f1f;
      }
      .rogger-spell-item {
        display: block;
        width: 100%;
        padding: 4px 10px;
        border: 0;
        border-radius: 5px;
        background: none;
        font: inherit;
        color: inherit;
        text-align: left;
        cursor: default;
      }
      .rogger-spell-item:hover:not(:disabled),
      .rogger-spell-item:focus-visible { background: #e8f0fe; outline: none; }
      .rogger-spell-suggestion { font-weight: 600; }
      .rogger-spell-muted { color: #777; font-style: italic; }
      .rogger-spell-muted-action { color: #555; }
      .rogger-spell-sep { height: 1px; margin: 4px 6px; background: rgba(0, 0, 0, 0.1); }`;
    (document.head || document.documentElement).appendChild(style);
  }

  function configureCodeMirror(CM) {
    if (!CM || !CM.defineInitHook) return;
    CM.defineInitHook((cm) => {
      attachStravaFeatures(cm);
      attachToEditor(cm);
    });
    addStyles();
  }

  // -------------------------------------------------------- editor bridge
  //
  // The Strava UI runs in the extension's isolated world and can't reach rogger's
  // CodeMirror instance, so it asks this MAIN-world script via window.postMessage:
  //   {source: "rogger-ext", type: "editor:getText", id}
  //   {source: "rogger-ext", type: "editor:applyAttachment", id, distanceMi, activityUrl}
  //   {source: "rogger-ext", type: "editor:setStravaDistance", id, distanceMi}
  // Replies: {source: "rogger-ext", type: "editor:result", id, ok, text?, error?}

  const BRIDGE = "rogger-ext";
  const LEGACY_DISTANCE_RE = /^\+\d+\.\d{2}mi /; // the token v0.5.0 inserted at the start of the log
  const STRAVA_LINE_RE = /^(https:\/\/www\.strava\.com\/activities\/\d+)\s*$/;
  const FALLBACK_DISTANCE_RE = /\+(?:\d+(?:\.\d+)?x)*\d+(?:\.\d+)?(?:mi|km|m)\b/;
  const stravaDistance = new WeakMap(); // cm -> miles of the attached Strava run

  async function waitForEditor(timeoutMs = 5000) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      const el = document.querySelector(".CodeMirror");
      if (el && el.CodeMirror) return el.CodeMirror;
      if (Date.now() > end) return null;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  const Ref = () => window.RoggerStravaRef; // strava-ref.js
  const hasStravaLine = (cm) => cm.getValue().split("\n").some((line) => STRAVA_LINE_RE.test(line));
  // The log carries an attached run: the invisible marker, or (older posts) a visible link line.
  const hasStravaRef = (cm) => !!Ref()?.find(cm.getValue()) || hasStravaLine(cm);

  function hasTypedDistances(text) {
    const re = window.distanceRegex instanceof RegExp ? new RegExp(window.distanceRegex.source) : FALLBACK_DISTANCE_RE;
    return re.test(text);
  }

  // rogger's own pace text, e.g. "miles @ 07:04.02/mile" (ported from processLogDistance).
  function roggerPaceLabel(totalMi) {
    const val = (id) => document.getElementById(id)?.value ?? "";
    const [h, m, s] = [val("durationHours"), val("durationMinutes"), val("durationSeconds")];
    if ((h === "" && m === "" && s === "") || !(totalMi > 0)) return "miles";
    const perMile = (Number(h) * 3600 + Number(m) * 60 + Number(s)) / totalMi;
    const hrs = Math.floor(perMile / 3600);
    const mins = Math.floor((perMile - hrs * 3600) / 60);
    const secs = perMile - hrs * 3600 - mins * 60;
    let [secInt, secDec] = secs.toString().split(".");
    if (secInt.length < 2) secInt = "0" + secInt;
    secDec = secDec == null ? "0" : secDec.slice(0, 2);
    const two = (n) => (n < 10 ? "0" + n : String(n));
    return `miles @ ${hrs ? two(hrs) + ":" : ""}${two(mins)}:${secInt}.${secDec}/mile`;
  }

  // Miles box = the attached run's distance + any "+N<unit>" distances typed in the log.
  // rogger only knows about the typed ones, so this runs after rogger's own update.
  function syncDistance(cm) {
    const runMi = stravaDistance.get(cm);
    if (runMi == null) return;
    const box = document.getElementById("distanceInput");
    if (!box) return;
    if (!hasStravaRef(cm)) stravaDistance.delete(cm); // run detached: take its distance out
    let typedMi = 0;
    if (hasTypedDistances(cm.getValue())) {
      if (typeof window.processLogDistance === "function") window.processLogDistance();
      typedMi = Number(box.value) || 0;
    }
    const total = typedMi + (stravaDistance.has(cm) ? runMi : 0);
    box.value = total.toFixed(2);
    const label = document.getElementById("distanceLabel");
    if (label) label.textContent = roggerPaceLabel(total);
  }

  // rogger updates the miles box in its own change/input handlers, which run after
  // ours, so re-apply the Strava distance once they've finished.
  function watchDistance(cm) {
    if (cm.getOption("readOnly")) return;
    const later = () => setTimeout(() => syncDistance(cm), 0);
    cm.on("change", later);
    document.addEventListener("input", (e) => {
      if (/^duration(Hours|Minutes|Seconds)$/.test(e.target?.id || "")) later();
    });
  }

  // Put the run's distance in the miles box and its invisible marker (strava-ref.js)
  // at the start of the log, replacing whatever a previous attach added: an older
  // marker, v0.5.0's +X.XXmi token, or a visible Strava link line.
  function applyAttachment(cm, distanceMi, activityUrl) {
    const activityId = STRAVA_LINE_RE.exec(activityUrl)[1].split("/").pop();
    const kept = Ref()
      .strip(cm.getValue())
      .replace(LEGACY_DISTANCE_RE, "")
      .split("\n")
      .filter((line) => !STRAVA_LINE_RE.test(line))
      .join("\n")
      .replace(/\s+$/, "");
    stravaDistance.set(cm, distanceMi);
    const last = cm.lastLine();
    cm.replaceRange(Ref().encode(activityId) + kept, { line: 0, ch: 0 }, { line: last, ch: cm.getLine(last).length }, "+strava");
    syncDistance(cm);
  }

  // ------------------------------------------------- Strava link as a chip
  //
  // The link stays in the log text (it's how viewers' extensions find the run, and
  // people without the extension still get a plain link), but a line that is just
  // a Strava link is shown as a small "Strava run" chip.

  function stravaChip(url, onRemove) {
    const wrap = document.createElement("span");
    wrap.className = "rogger-strava-chip-wrap";
    const a = document.createElement("a");
    a.className = "rogger-strava-chip";
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = "Strava run ↗";
    a.title = url;
    wrap.append(a);
    if (onRemove) {
      const x = document.createElement("button");
      x.type = "button";
      x.className = "rogger-strava-chip-remove";
      x.textContent = "×";
      x.title = "Remove this Strava run from the log";
      x.setAttribute("aria-label", x.title);
      x.addEventListener("click", (e) => {
        e.preventDefault();
        onRemove();
      });
      wrap.append(x);
    }
    return wrap;
  }

  // Delete a whole line, together with the line break that separates it from its neighbour.
  function removeLine(cm, line) {
    if (line > 0) cm.replaceRange("", { line: line - 1, ch: cm.getLine(line - 1).length }, { line, ch: cm.getLine(line).length }, "+strava");
    else if (cm.lineCount() > 1) cm.replaceRange("", { line: 0, ch: 0 }, { line: 1, ch: 0 }, "+strava");
    else cm.replaceRange("", { line: 0, ch: 0 }, { line: 0, ch: cm.getLine(0).length }, "+strava");
  }

  function hideStravaLinks(cm) {
    const wanted = [];
    cm.eachLine((handle) => {
      const m = STRAVA_LINE_RE.exec(handle.text);
      if (m) wanted.push({ line: cm.getLineNumber(handle), url: m[1] });
    });
    const key = wanted.map((w) => `${w.line}:${w.url}`).join("|");
    const marks = (cm.__roggerChips ||= []);
    if (key === cm.__roggerChipKey && marks.every((mk) => mk.find())) return;
    const editable = !cm.getOption("readOnly");
    cm.operation(() => {
      marks.forEach((mk) => mk.clear());
      cm.__roggerChips = wanted.map(({ line, url }) => {
        let mark = null;
        const onRemove = editable ? () => {
          const at = mark && mark.find();
          if (!at) return;
          const line = at.from.line;
          cm.operation(() => {
            removeLine(cm, line);
            // ...and the blank line that separated it from the text.
            if (line > 0 && line - 1 === cm.lastLine() && cm.getLine(line - 1).trim() === "") removeLine(cm, line - 1);
          });
        } : null;
        mark = cm.markText({ line, ch: 0 }, { line, ch: url.length }, {
          replacedWith: stravaChip(url, onRemove),
          atomic: true,
          handleMouseEvents: false,
          clearWhenEmpty: true,
        });
        return mark;
      });
    });
    cm.__roggerChipKey = key;
  }

  const isChipLine = (cm, line) => line >= 0 && line < cm.lineCount() && STRAVA_LINE_RE.test(cm.getLine(line));

  // The chip's line holds only the link; text typed there would turn it back into a
  // raw URL. A click below the text lands right after the chip (it's the last line),
  // so move the cursor to the end of the text above the chip's blank separator line,
  // or open a line (plus separator) above the chip.
  function keepCursorOffChips(cm) {
    if (cm.getOption("readOnly") || !cm.hasFocus() || cm.somethingSelected()) return;
    let line = cm.getCursor().line;
    if (!isChipLine(cm, line)) return;
    while (isChipLine(cm, line)) line--;
    if (line > 0 && cm.getLine(line).trim() === "") line--; // skip the blank separator
    if (line >= 0) {
      cm.setCursor({ line, ch: cm.getLine(line).length });
    } else {
      cm.replaceRange("\n\n", { line: 0, ch: 0 }, undefined, "+strava");
      cm.setCursor({ line: 0, ch: 0 });
    }
  }

  // Refuse a Backspace/Delete that would merge a chip's line with its neighbour
  // (deleting the whole chip line, e.g. by selecting it, is fine).
  function guardChipLines(cm, change) {
    if (change.origin !== "+delete" || change.from.line === change.to.line) return;
    const before = (a, b) => a.line < b.line || (a.line === b.line && a.ch <= b.ch);
    for (let line = change.from.line; line <= change.to.line; line++) {
      if (!isChipLine(cm, line)) continue;
      const whole = before(change.from, { line, ch: 0 }) && before({ line, ch: cm.getLine(line).length }, change.to);
      if (!whole) return change.cancel();
    }
  }

  // The invisible marker: keep it atomic (so it's deleted whole, never half-edited)
  // and show the run's chip in a widget under the log's last line.
  function showStravaMarker(cm) {
    const ref = Ref()?.find(cm.getValue());
    const st = (cm.__roggerRef ||= {});
    const last = cm.getLineHandle(cm.lastLine());
    const at = st.mark?.find();
    if (ref && at && st.id === ref.id && st.last === last && cm.indexFromPos(at.from) === ref.index) return;
    if (!ref && !st.mark && !st.widget) return;
    cm.operation(() => {
      st.mark?.clear();
      st.widget?.clear();
      Object.assign(st, { mark: null, widget: null, id: null, last: null });
      if (!ref) return;
      const from = cm.posFromIndex(ref.index);
      const to = cm.posFromIndex(ref.index + ref.length);
      st.mark = cm.markText(from, to, { collapsed: true, atomic: true, clearWhenEmpty: true });
      const onRemove = cm.getOption("readOnly") ? null : () => {
        const now = Ref().find(cm.getValue());
        if (now) cm.replaceRange("", cm.posFromIndex(now.index), cm.posFromIndex(now.index + now.length), "+strava");
      };
      const row = document.createElement("div");
      row.className = "rogger-strava-chip-row";
      row.append(stravaChip(`https://www.strava.com/activities/${ref.id}`, onRemove));
      st.widget = cm.addLineWidget(last, row, { handleMouseEvents: false });
      Object.assign(st, { id: ref.id, last });
    });
  }

  function attachStravaFeatures(cm) {
    const refresh = () => {
      hideStravaLinks(cm);
      showStravaMarker(cm);
    };
    cm.on("change", refresh);
    setTimeout(refresh, 0); // rogger sets the saved text right after creating the editor
    cm.on("cursorActivity", () => keepCursorOffChips(cm));
    cm.on("focus", () => keepCursorOffChips(cm));
    cm.on("beforeChange", guardChipLines);
    watchDistance(cm);
  }

  window.addEventListener("message", async (e) => {
    const msg = e.data;
    if (e.source !== window || !msg || msg.source !== BRIDGE) return;
    if (!["editor:getText", "editor:applyAttachment", "editor:setStravaDistance"].includes(msg.type)) return;
    const reply = (fields) => window.postMessage({ source: BRIDGE, type: "editor:result", id: msg.id, ...fields }, "*");
    const cm = await waitForEditor();
    if (!cm) return reply({ ok: false, error: "no_editor" });
    if (msg.type === "editor:getText") return reply({ ok: true, text: cm.getValue() });
    const distanceMi = Number(msg.distanceMi);
    if (cm.getOption("readOnly") || !Number.isFinite(distanceMi)) return reply({ ok: false, error: "bad_request" });
    if (msg.type === "editor:setStravaDistance") {
      // A saved workout being edited: remember the run's distance (the miles box already
      // includes it) so later edits keep it. Logs from v0.5.0 carry it as a +X.XXmi token.
      if (hasStravaRef(cm) && !LEGACY_DISTANCE_RE.test(Ref().strip(cm.getValue()))) stravaDistance.set(cm, distanceMi);
      return reply({ ok: true });
    }
    if (!STRAVA_LINE_RE.test(msg.activityUrl || "")) return reply({ ok: false, error: "bad_request" });
    applyAttachment(cm, distanceMi, msg.activityUrl);
    reply({ ok: true });
  });

  if (window.CodeMirror) {
    configureCodeMirror(window.CodeMirror);
  } else {
    // Catch the moment codemirror.js assigns window.CodeMirror, before rogger
    // creates its editor.
    let cmRef;
    Object.defineProperty(window, "CodeMirror", {
      configurable: true,
      enumerable: true,
      get() {
        return cmRef;
      },
      set(value) {
        cmRef = value;
        configureCodeMirror(value);
      },
    });
  }
})();
