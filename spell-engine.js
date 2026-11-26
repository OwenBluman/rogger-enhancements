// Frequency- and context-aware spelling engine.
//
// - Correctness: a word is accepted if Typo.js (Hunspell, handles inflections)
//   or the frequency list knows it, or it's an extra/user word.
// - Suggestions: candidates within two edits of the typo, ranked by a simple
//   noisy-channel score:
//       log10(word frequency) - EDIT_WEIGHT * typing-error cost + context bonus
//   where the typing-error cost makes common slips cheap (swapped letters,
//   neighbouring keys, doubled/dropped letters, vowel mix-ups) and the context
//   bonus rewards words that often follow the previous word or precede the
//   next one (from a bigram frequency list).
// - Autocorrect: only when the best suggestion is a single cheap slip and
//   clearly beats the runner-up.
//
// Word lists: SymSpell frequency dictionaries (MIT, Wolf Garbe), derived from
// Google Books Ngram counts intersected with Hunspell word lists.
//
// Works in the browser (window.RoggerSpellEngine) and in Node (module.exports)
// so it can be tested outside the page.

(function (root) {
  "use strict";

  const EDIT_WEIGHT = 3.2;        // log10 frequency units per unit of edit cost
  const CONTEXT_WEIGHT = 0.6;     // weight of each side's bigram association
  const AUTOCORRECT_MAX_COST = 1.0;
  const AUTOCORRECT_MARGIN = 1.8; // best must beat runner-up by this score
  const EXTRA_WORD_FREQ = 5e6;    // frequency assumed for extra/user words
  const CONTRACTION_FREQ = 2e8;   // list gives contractions a flat low count
  const BOOST_FACTOR = 20;        // frequency multiplier for domain (running) words

  const ALPHABET = "abcdefghijklmnopqrstuvwxyz'";
  const VOWELS = new Set("aeiouy");

  // QWERTY neighbours (including diagonals) for cheap substitutions.
  const KEY_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
  const KEY_POS = {};
  KEY_ROWS.forEach((row, r) => [...row].forEach((ch, c) => (KEY_POS[ch] = [r, c + r * 0.5])));
  function adjacentKeys(a, b) {
    const pa = KEY_POS[a];
    const pb = KEY_POS[b];
    if (!pa || !pb) return false;
    return Math.abs(pa[0] - pb[0]) <= 1 && Math.abs(pa[1] - pb[1]) <= 1;
  }

  function parseCounts(text, keyParts) {
    const map = new Map();
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1); // BOM
    for (const line of text.split("\n")) {
      const parts = line.trim().split(" ");
      if (parts.length !== keyParts + 1) continue;
      const count = Number(parts[keyParts]);
      if (count > 0) map.set(parts.slice(0, keyParts).join(" "), count);
    }
    return map;
  }

  // Weighted optimal-string-alignment distance from what was typed (a) to a
  // candidate word (b). Costs model how people actually mistype.
  function typoCost(a, b) {
    const n = a.length;
    const m = b.length;
    const d = [];
    for (let i = 0; i <= n; i++) {
      d.push(new Array(m + 1).fill(0));
      d[i][0] = i ? d[i - 1][0] + extraCost(a, i - 1) : 0;
    }
    for (let j = 1; j <= m; j++) d[0][j] = d[0][j - 1] + missingCost(b, j - 1);
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const ca = a[i - 1];
        const cb = b[j - 1];
        let best = d[i - 1][j - 1] + subCost(ca, cb, i - 1);
        best = Math.min(best, d[i - 1][j] + extraCost(a, i - 1));
        best = Math.min(best, d[i][j - 1] + missingCost(b, j - 1));
        if (i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb && ca !== cb) {
          best = Math.min(best, d[i - 2][j - 2] + 0.6); // swapped letters
        }
        d[i][j] = best;
      }
    }
    return d[n][m];
  }
  function subCost(x, y, pos) {
    if (x === y) return 0;
    const firstLetter = pos === 0 ? 0.3 : 0; // first letter is rarely wrong
    if (adjacentKeys(x, y)) return 0.6 + firstLetter;
    if (VOWELS.has(x) && VOWELS.has(y)) return 0.7 + firstLetter;
    return 1 + firstLetter;
  }
  // Typed an extra character a[i].
  function extraCost(a, i) {
    if (a[i] === "'") return 0.4;
    if (a[i] === a[i - 1] || a[i] === a[i + 1]) return 0.4; // doubled letter
    if (adjacentKeys(a[i], a[i - 1]) || adjacentKeys(a[i], a[i + 1])) return 0.7; // fat finger
    return 0.9;
  }
  // Left out character b[j].
  function missingCost(b, j) {
    if (b[j] === "'") return 0.3; // "dont" -> "don't"
    if (b[j] === b[j - 1] || b[j] === b[j + 1]) return 0.4; // dropped double
    if (VOWELS.has(b[j])) return 0.6;
    return 1;
  }

  function edits1(w) {
    const out = [];
    for (let i = 0; i <= w.length; i++) {
      const L = w.slice(0, i);
      const R = w.slice(i);
      if (R) out.push(L + R.slice(1));                                    // delete
      if (R.length > 1) out.push(L + R[1] + R[0] + R.slice(2));            // swap
      for (const c of ALPHABET) {
        if (R) out.push(L + c + R.slice(1));                               // replace
        out.push(L + c + R);                                               // insert
      }
    }
    return out;
  }

  function create({ unigramText, bigramText, typo, extraWords = [], boostWords = [] }) {
    const unigrams = parseCounts(unigramText, 1);
    const bigrams = bigramText ? parseCounts(bigramText, 2) : new Map();
    for (const [w, f] of unigrams) if (w.includes("'") && f <= 300000) unigrams.set(w, CONTRACTION_FREQ);
    // Words common on this site (running vocabulary) get a frequency boost.
    for (const w of boostWords) {
      const lower = w.toLowerCase();
      unigrams.set(lower, (unigrams.get(lower) || EXTRA_WORD_FREQ) * BOOST_FACTOR);
    }
    let total = 0;
    for (const f of unigrams.values()) total += f;
    const extras = new Set();
    const addWord = (w) => {
      const lower = w.toLowerCase();
      extras.add(lower);
      if (!unigrams.has(lower)) unigrams.set(lower, EXTRA_WORD_FREQ);
    };
    extraWords.forEach(addWord);
    const memo = new Map();

    function isCorrect(word) {
      const lower = word.toLowerCase();
      if (extras.has(lower) || unigrams.has(lower)) return true;
      return typo ? typo.check(word) : false;
    }

    // How much more likely the pair is than chance (pointwise mutual information).
    function association(first, second) {
      const pair = bigrams.get(first + " " + second);
      if (!pair) return 0;
      const f1 = unigrams.get(first);
      const f2 = unigrams.get(second);
      if (!f1 || !f2) return 0;
      return Math.max(0, Math.log10((pair * total) / (f1 * f2)));
    }

    function candidates(w) {
      const found = new Set();
      const e1 = edits1(w);
      for (const c of e1) if (unigrams.has(c)) found.add(c);
      if (w.length <= 14) {
        for (const c of e1) for (const c2 of edits1(c)) if (unigrams.has(c2)) found.add(c2);
      }
      found.delete(w);
      return found;
    }

    // Ranked candidates (context-free part is memoised per word).
    function rank(word, prev, next) {
      const w = word.toLowerCase();
      let base = memo.get(w);
      if (!base) {
        base = [];
        for (const c of candidates(w)) {
          const cost = typoCost(w, c);
          if (cost > 2.2) continue;
          base.push({ word: c, cost, score: Math.log10(unigrams.get(c)) - EDIT_WEIGHT * cost });
        }
        memo.set(w, base);
      }
      const p = prev && prev.toLowerCase();
      const n = next && next.toLowerCase();
      return base
        .map((c) => ({
          ...c,
          score: c.score + CONTEXT_WEIGHT * ((p ? association(p, c.word) : 0) + (n ? association(c.word, n) : 0)),
        }))
        .sort((a, b) => b.score - a.score);
    }

    function suggest(word, { prev, next, limit = 5 } = {}) {
      return rank(word, prev, next).slice(0, limit).map((c) => c.word);
    }

    // Returns the correction to apply automatically, or null.
    function autocorrect(word, { prev, next } = {}) {
      if (word.length < 3 || isCorrect(word)) return null;
      const [best, second] = rank(word, prev, next);
      if (!best || best.cost > AUTOCORRECT_MAX_COST) return null;
      if (second && best.score - second.score < AUTOCORRECT_MARGIN) return null;
      return best.word;
    }

    return { isCorrect, suggest, autocorrect, addWord, rank };
  }

  const api = { create, typoCost };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.RoggerSpellEngine = api;
})(typeof window !== "undefined" ? window : this);
