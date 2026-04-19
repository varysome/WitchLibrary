(function () {
  const LIBRARY = window.WITCH_LIBRARY;
  if (!LIBRARY || !Array.isArray(LIBRARY) || !LIBRARY.length) {
    const dead = document.getElementById("results");
    if (dead) {
      dead.innerHTML =
        '<p class="empty-state">Could not load the library. Keep <code>data.js</code> next to <code>index.html</code> and open the folder with a local server if the browser blocks scripts.</p>';
    }
    return;
  }

  const qInput = document.getElementById("q");
  const searchBtn = document.getElementById("searchBtn");
  const resultsEl = document.getElementById("results");
  const chipsEl = document.getElementById("chips");

  if (!qInput || !searchBtn || !resultsEl || !chipsEl) {
    return;
  }

function norm(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['']/g, "")
    .trim();
}

function tokenizeCorpus(entry) {
  const chunks = [
    entry.slug,
    entry.name,
    ...(entry.aliases || []),
    ...(entry.classicalElements || []),
    ...(entry.colors || []),
    ...(entry.planets || []),
    ...(entry.zodiac || []),
    ...(entry.deities || []),
    entry.genderPolarity,
    ...(entry.qualities || []),
    ...(entry.animals || []),
    ...(entry.foods || []),
    ...(entry.plantsAndHerbs || []),
    ...(entry.spices || []),
    ...(entry.crystals || []),
    ...(entry.altarAndSpell || []),
    entry.notes,
    entry.kind,
  ];
  return chunks
    .filter(Boolean)
    .map((c) => norm(c))
    .join(" ");
}

const bySlug = new Map(LIBRARY.map((e) => [e.slug, e]));
const nameIndex = new Map();

function registerName(raw, slug) {
  const key = norm(raw);
  if (!key) return;
  if (!nameIndex.has(key)) nameIndex.set(key, new Set());
  nameIndex.get(key).add(slug);
}

for (const e of LIBRARY) {
  registerName(e.name, e.slug);
  registerName(e.slug.replace(/-/g, " "), e.slug);
  for (const a of e.aliases || []) registerName(a, e.slug);
}

function findEntryByLooseName(text) {
  const n = norm(text);
  if (bySlug.has(n)) return bySlug.get(n);
  if (nameIndex.has(n)) {
    const first = [...nameIndex.get(n)][0];
    return bySlug.get(first);
  }
  for (const e of LIBRARY) {
    if (n.length >= 3 && norm(e.name).includes(n)) return e;
    if (n.length >= 3 && e.aliases?.some((a) => norm(a).includes(n))) return e;
  }
  return null;
}

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-token match in flattened corpus — avoids "cat" matching inside "hecate". */
function corpusWordMatch(entry, n) {
  if (!n || n.length < 3) return false;
  const blob = tokenizeCorpus(entry);
  if (!blob) return false;
  try {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(n)}([^a-z0-9]|$)`);
    return re.test(blob);
  } catch {
    return false;
  }
}

const LIST_STOP_TOKENS = new Set([
  "in",
  "on",
  "as",
  "at",
  "to",
  "of",
  "or",
  "an",
  "is",
  "it",
  "be",
  "we",
  "us",
  "no",
  "so",
  "if",
  "by",
  "do",
  "up",
  "go",
  "am",
  "my",
]);

function tokensFromListItem(item) {
  const raw = norm(String(item).replace(/\s+/g, " "));
  const lead = raw.split("(")[0].trim();
  return lead.split(/[^a-z0-9]+/).filter((t) => t.length >= 2 && !LIST_STOP_TOKENS.has(t));
}

/** Match query against list fields as real words (e.g. "cat" vs "polecat", "black cat"). */
function listItemHit(arr, n) {
  if (!arr?.length || !n || n.length < 2) return 0;
  let best = 0;
  for (const item of arr) {
    for (const t of tokensFromListItem(item)) {
      if (t === n) best = Math.max(best, 112);
      else if (n.length >= 3 && t.startsWith(n)) best = Math.max(best, 94);
      else if (n.length >= 4 && t.length >= 3 && n.startsWith(t)) best = Math.max(best, 82);
    }
  }
  return best;
}

function primaryKindLabel(entry) {
  return norm(String(entry.kind || "").split(/[·•|]/)[0] || "");
}

function scoreEntry(entry, q) {
  const n = norm(q);
  if (!n) return 0;
  let score = 0;
  if (norm(entry.slug) === n || norm(entry.name) === n) score += 200;
  if (norm(entry.slug).replace(/-/g, " ") === n) score += 150;
  if (entry.aliases?.some((a) => norm(a) === n)) score += 160;
  if (norm(entry.name).startsWith(n)) score += 80;
  if (norm(entry.name).includes(n)) score += 40;
  if (entry.aliases?.some((a) => norm(a).includes(n))) score += 35;
  if (deityAliasHit(entry, n)) score += 130;

  const pk = primaryKindLabel(entry);
  const isElementKind = /classical element|^element\b/i.test(entry.kind || "");

  let listScores = {
    animals: listItemHit(entry.animals, n),
    plantsAndHerbs: listItemHit(entry.plantsAndHerbs, n),
    crystals: listItemHit(entry.crystals, n),
    colors: listItemHit(entry.colors, n),
    classicalElements: listItemHit(entry.classicalElements, n),
    foods: listItemHit(entry.foods, n),
    planets: listItemHit(entry.planets, n),
    zodiac: listItemHit(entry.zodiac, n),
    spices: listItemHit(entry.spices, n),
    qualities: listItemHit(entry.qualities, n) * 0.82,
  };

  if (isElementKind) {
    listScores.foods *= 0.18;
    listScores.spices *= 0.22;
    listScores.plantsAndHerbs *= 0.25;
  }

  const isDeityKind = /^deity\b/i.test(entry.kind || "");
  if (isDeityKind) {
    listScores.foods *= 0.08;
    listScores.plantsAndHerbs *= 0.1;
    listScores.spices *= 0.1;
  }

  const isMagicalAim = /^magical aim\b/i.test(entry.kind || "");
  if (isMagicalAim) {
    listScores.foods *= 0.32;
    listScores.plantsAndHerbs *= 0.32;
    listScores.spices *= 0.32;
  }

  const listMax = Math.max(0, ...Object.values(listScores));
  score += listMax;

  if (listMax > 0 && listMax === listScores.animals && pk.includes("animal")) score += 45;
  if (listMax > 0 && listMax === listScores.plantsAndHerbs && /herb|flower|tree|plant|shrub|needle|leaf|bark/i.test(entry.kind || "")) {
    score += 38;
  }
  if (listMax > 0 && listMax === listScores.spices && /spice|resin/i.test(entry.kind || "")) score += 44;
  if (listMax > 0 && listMax === listScores.crystals && pk.includes("crystal")) score += 38;
  if (listMax > 0 && listMax === listScores.classicalElements && pk.includes("element")) score += 38;
  if (listMax > 0 && listMax === listScores.planets && /planet|luminary/i.test(entry.kind || "")) score += 28;
  if (listMax > 0 && listMax === listScores.foods && /food|mineral/i.test(entry.kind || "")) score += 28;

  if (n.length >= 3 && corpusWordMatch(entry, n)) score += 12;
  return score;
}

/** First token of "Name (detail)" style deity lines, for stronger matching. */
function normDeityToken(s) {
  const raw = norm(String(s).replace(/\s+/g, " "));
  const paren = raw.indexOf("(");
  const base = (paren === -1 ? raw : raw.slice(0, paren)).trim();
  return base.replace(/[^a-z0-9\s-]/g, "").trim();
}

function deityAliasHit(entry, n) {
  if (!entry.deities?.length || n.length < 3) return false;
  for (const d of entry.deities) {
    const token = normDeityToken(d);
    if (!token || token.length < 3) continue;
    if (token === n) return true;
    if (token.startsWith(n)) return true;
    if (n.length >= 4 && n.startsWith(token)) return true;
  }
  return false;
}

function searchEntries(q) {
  const n = norm(q);
  if (!n) return [];
  const scored = LIBRARY.map((e) => ({ e, s: scoreEntry(e, n) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => {
      if (b.s !== a.s) return b.s - a.s;
      const isDeity = (e) => /^deity\b/i.test(String(e.kind || ""));
      if (isDeity(a.e) !== isDeity(b.e)) return isDeity(a.e) ? 1 : -1;
      return 0;
    });
  const seen = new Set();
  const out = [];
  for (const { e } of scored) {
    if (seen.has(e.slug)) continue;
    seen.add(e.slug);
    out.push(e);
  }
  return out.slice(0, 12);
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const TITLE_SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "but",
  "by",
  "for",
  "if",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "vs",
  "via",
  "with",
  "from",
]);

function titleCaseHeading(input) {
  return String(input)
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      const m = word.match(/^([^A-Za-z]*)([A-Za-z']+)(.*)$/);
      if (!m) return word;
      const [, lead, core, trail] = m;
      const lower = core.toLowerCase();
      const cased =
        index > 0 && TITLE_SMALL_WORDS.has(lower)
          ? lower
          : lower.charAt(0).toUpperCase() + lower.slice(1);
      return lead + cased + trail;
    })
    .join(" ");
}

function formatListBubbles(items) {
  if (!items?.length) return escapeHtml("—");
  return items
    .map((x) => `<span class="value-bubble">${escapeHtml(String(x))}</span>`)
    .join("");
}

function renderResultTable(entry, searchQuery) {
  const heading = titleCaseHeading(String(searchQuery || "").trim()) || titleCaseHeading(entry.name);

  const row = (label, valueHtml) =>
    `<tr><td class="result-table__label">${escapeHtml(label)}</td><td class="result-table__value">${valueHtml}</td></tr>`;

  const parts = [
    row("Classical elements", formatListBubbles(entry.classicalElements)),
    row("Colors", formatListBubbles(entry.colors)),
    row("Planets & luminaries", formatListBubbles(entry.planets)),
    row("Zodiac & season", formatListBubbles(entry.zodiac)),
    row("Deities & spirits", formatListBubbles(entry.deities)),
    row("Masculine / feminine & polarity", escapeHtml(entry.genderPolarity || "—")),
    row("Qualities & aims", formatListBubbles(entry.qualities)),
    row("Animals", formatListBubbles(entry.animals)),
    row("Foods & offerings", formatListBubbles(entry.foods)),
    row("Plants & herbs", formatListBubbles(entry.plantsAndHerbs)),
    row("Spices & resins", formatListBubbles(entry.spices)),
    row("Crystals & stones", formatListBubbles(entry.crystals)),
    row("Altar, ritual & spellcraft", formatListBubbles(entry.altarAndSpell)),
  ];

  if (entry.notes) {
    parts.push(row("Notes", escapeHtml(entry.notes)));
  }

  return `
    <article class="result-block" data-slug="${escapeHtml(entry.slug)}">
      <div class="result-head">
        <h2 class="result-title">${escapeHtml(heading)}</h2>
        <p class="result-kind">${escapeHtml(entry.kind)}</p>
      </div>
      <div class="result-table-wrap">
        <table class="result-table">
          <tbody>
            ${parts.join("")}
          </tbody>
        </table>
      </div>
    </article>
  `;
}

function runSearch() {
  const q = qInput.value;
  const found = searchEntries(q);
  if (!norm(q)) {
    resultsEl.innerHTML = `<p class="empty-state">Whisper a name into the field — herb, stone, god, or aim.</p>`;
    return;
  }
  if (!found.length) {
    resultsEl.innerHTML = `<p class="empty-state">No scroll matched <strong>${escapeHtml(q)}</strong>. Try lavender, Brigid, fire, or amethyst.</p>`;
    return;
  }
  resultsEl.innerHTML = renderResultTable(found[0], q);
}

function seedChips() {
  const picks = [
    "lavender",
    "amethyst",
    "Brigid",
    "fire",
    "rose",
    "obsidian",
    "water",
    "protection",
    "mugwort",
    "cinnamon",
  ];
  chipsEl.innerHTML = picks
    .map((p) => {
      const e = findEntryByLooseName(p);
      const label = e ? e.name : p;
      return `<button type="button" class="chip" data-q="${escapeHtml(label)}">${escapeHtml(label)}</button>`;
    })
    .join("");
  chipsEl.querySelectorAll(".chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      qInput.value = btn.getAttribute("data-q") || "";
      runSearch();
      resultsEl.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

searchBtn.addEventListener("click", runSearch);
qInput.addEventListener("keydown", (ev) => {
  if (ev.key === "Enter") {
    ev.preventDefault();
    runSearch();
  }
});

seedChips();
runSearch();
})();
