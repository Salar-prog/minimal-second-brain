// lib/offline.mjs — keyword search, seeded batch, verbatim quote (spec §5.1, task 4).
// Determinism rule: seed string -> FNV-1a hash -> mulberry32 PRNG. No Math.random().

const STOP = new Set(
  ("a an the and or but of to in on for is it i you we they this that my your be was were will would can could do does did with at by from as about so if then than not no yes me him her us them am are have has had").split(" ")
);

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Content words: lowercase, trimmed, deduped, stopwords dropped.
export function contentWords(text) {
  return [...new Set(
    String(text)
      .toLowerCase()
      .split(/\s+/)
      .map((w) => w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ""))
      .filter((w) => w.length > 1 && !STOP.has(w))
  )];
}

// Rank notes ({id,text}) by content-word overlap with query. Deterministic: score desc, id asc.
export function keywordSearch(notes, query) {
  const q = contentWords(query);
  const out = [];
  for (const note of notes) {
    const nw = contentWords(note.text);
    let score = 0;
    for (const w of q) if (nw.includes(w)) score++;
    if (score > 0) out.push({ ...note, score });
  }
  out.sort((a, b) => b.score - a.score || a.id - b.id);
  return out;
}

// Pick up to `n` distinct items from `items`, stable for the same seed string.
export function seededPick(seed, n, items) {
  if (items.length === 0) return [];
  const rand = mulberry32(fnv1a(String(seed)));
  const pool = items.slice();
  const out = [];
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  }
  return out;
}

// Deterministic note-of-the-day: same date string -> same note.
export function verbatimQuote(notes, dateStr) {
  if (notes.length === 0) return null;
  const rand = mulberry32(fnv1a(dateStr));
  return notes[Math.floor(rand() * notes.length)];
}

export default { contentWords, keywordSearch, seededPick, verbatimQuote };
