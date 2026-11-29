// @ts-ignore - Node fixture typings are absent from the existing project tsconfig; Vitest runs in Node.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { retrieveBoundedDeckContextCandidates as retrieveHistorical } from "./fixtures/t02_baseline_c76397c/external_card_candidate_retrieval_v1";
import { verifyFrozenT02Sources } from "./fixtures/t02_baseline_c76397c/verify";
import { analyzeMtgaExportAsync } from "../analyzer";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { computeSemanticOverlayFromDeckEntries } from "../semantic/overlay/sem_overlay_compute";
import {
  selectDeckSemanticAnchors, retrieveBoundedDeckContextCandidates,
  buildCandidateAnchorSemanticConnections, scoreDeckContextCandidate,
  MAX_CONTEXTUALLY_SCORED_CANDIDATES, MAX_VISIBLE_RESULTS,
  type DeckContextCandidateScore,
} from "../deck_context";
import {
  clearLegalityIndexCacheForTests,
  selectFormatLegalCandidates, type DeckLegalFormat,
} from "../deck_context/format_legality_v1";
import {
  clearManaCacheForTests, prioritizeLegalDeckCandidatesByMana,
} from "../deck_context/mana_feasibility_v1";

const decks: Array<{id: string; format: DeckLegalFormat; expectedExcludedBefore: number; deck: string}> = [
  {
    id: "mono-red-madness-guttersnipe", format: "pauper", expectedExcludedBefore: 8,
    deck: `Deck
4 Faithless Looting
4 Lava Dart
4 Lightning Bolt
4 Voldaren Epicure
4 Grab the Prize
4 Highway Robbery
4 Kessig Flamebreather
4 Sneaky Snacker
4 Fiery Temper
3 Guttersnipe
3 Fireblast
18 Mountain`,
  },
  {
    id: "modern-soul-sisters", format: "modern", expectedExcludedBefore: 2,
    deck: `Deck
4 Path to Exile
4 Serra Ascendant
4 Soul Warden
4 Soul's Attendant
4 Ajani's Pridemate
4 Auriok Champion
4 Honor of the Pure
4 Ranger of Eos
1 Archangel of Thune
4 Spectral Procession
4 Ghost Quarter
16 Plains
3 Windbrisk Heights`,
  },
  {
    id: "modern-golgari-elves", format: "modern", expectedExcludedBefore: 2,
    deck: `Deck
4 Elvish Mystic
4 Heritage Druid
4 Llanowar Elves
1 Quirion Ranger
4 Dwynen's Elite
4 Elvish Warmaster
1 Leaf-Crowned Visionary
3 Sylvan Anthem
4 Elvish Archdruid
2 Elvish Champion
1 Ezuri, Renegade Leader
4 Shaman of the Pack
4 Collected Company
2 Boseiju, Who Endures
3 Cavern of Souls
2 Forest
1 Misty Rainforest
3 Nurturing Peatland
1 Nykthos, Shrine to Nyx
3 Overgrown Tomb
1 Verdant Catacombs
1 Windswept Heath
1 Wooded Foothills
2 Yavimaya, Cradle of Growth`,
  },
  {
    id: "modern-izzet-prowess", format: "modern", expectedExcludedBefore: 5,
    deck: `Deck
4 Dragon's Rage Channeler
4 Monastery Swiftspear
4 Slickshot Show-Off
4 Lava Dart
4 Lightning Bolt
2 Monstrous Rage
4 Mutagenic Growth
2 Assault Strobe
2 Expressive Iteration
4 Preordain
4 Cori-Steel Cutter
4 Mishra's Bauble
2 Arid Mesa
2 Bloodstained Mire
2 Fiery Islet
3 Mountain
3 Scalding Tarn
3 Steam Vents
1 Thundering Falls
2 Wooded Foothills`,
  },
];
// Historical counts belong to an immutable corpus, not to a moving data source.
const frozenRoot = "tools/semantics/gold/deck_context_frozen_9aba91b";
const frozenHashes: Record<string, string> = {
  "cards_index.json.gz": "487aa7a21a42b3ff8a2f9ab627c1d06a6952cc3beab5ae1ab27f5b262fccd424",
  "cards_format_legalities.json.gz": "f25ec76134fe8cb0620c04312f3ee3854e7ecafdd10578fcedc3b81371286c37",
  "cards_mana_signals.json.gz": "aca69166927107a930d344b2ca463052ddcf79c730f83d3103e48604f9a17b93",
};
const sources = [
  { id: "frozen historical baseline", root: frozenRoot, historical: true, formatted: false },
  { id: "current corpus acceptance", root: "public/data", historical: false, formatted: false },
  { id: "current formatted runtime acceptance", root: "public/data", historical: false, formatted: true },
] as const;
for (const source of sources) {
describe("published decks: " + source.id, () => {
  const fetched: string[] = [];
  const load = (name: string) => {
    const bytes = readFileSync(source.root + "/" + name);
    if (source.historical) {
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(frozenHashes[name]);
    }
    return bytes;
  };
  const cardsBytes = load("cards_index.json.gz");
  const legalBytes = load("cards_format_legalities.json.gz");
  const manaBytes = load("cards_mana_signals.json.gz");
  const legalSnapshot = JSON.parse(gunzipSync(legalBytes).toString("utf8"));
  // Independent data-level oracle for the supported exact/unique-front-face contract.
  const statusOf = (row: DeckContextCandidateScore, format: DeckLegalFormat) => {
    const key = row.candidate.card.name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
    const records = legalSnapshot.by_name_norm;
    if (Object.hasOwn(records, key)) return records[key]?.[format];
    const aliases = Object.keys(records).filter(k => k.startsWith(key + " // "));
    return aliases.length === 1 ? records[aliases[0]]?.[format] : undefined;
  };
  beforeAll(() => {
    indexTesting.clearCache();
    clearLegalityIndexCacheForTests();
    clearManaCacheForTests();
    vi.stubGlobal("fetch", async (input: unknown) => {
      const url = String(input);
      fetched.push(url);
      if (url === "/data/cards_index.json.gz") return new Response(new Uint8Array(cardsBytes), { status: 200 });
      if (url === "/data/cards_format_legalities.json.gz") return new Response(new Uint8Array(legalBytes), { status: 200 });
      if (url === "/data/cards_mana_signals.json.gz") return new Response(new Uint8Array(manaBytes), { status: 200 });
      throw Error("Unplanned network request: " + url);
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    indexTesting.clearCache();
    clearLegalityIndexCacheForTests();
    clearManaCacheForTests();
  });
  for (const item of decks) {
    it(item.id + ": excludes confirmed illegal without losing previously valid candidates", async () => {
      const analyzed = await analyzeMtgaExportAsync(item.deck, { enableCardIndex: true });
      const entries = analyzed.deckState.deck.entries;
      expect(entries.reduce((n, row) => n + row.count, 0)).toBe(60);
      const overlay = await computeSemanticOverlayFromDeckEntries(entries, lookupCard);
      expect(overlay.missingUnique).toBe(0);
      const anchors = selectDeckSemanticAnchors({ entries, edges: overlay.edgesTop, idToName: overlay.idToName });
      const sourceStamp = legalSnapshot.source_updated_at as string;
      const now = new Date(Date.parse(sourceStamp) + 2 * 60 * 60 * 1000);
      if (source.historical) verifyFrozenT02Sources();
      const retrievalInput = { anchors, presentCards: entries.map(row => ({ nameNorm: row.name_norm })) };
      const retrieval = source.historical
        ? await retrieveHistorical(retrievalInput)
        : await retrieveBoundedDeckContextCandidates(source.formatted ? {...retrievalInput, format:item.format, now} : retrievalInput);
      if (source.formatted) {
        expect(retrieval.candidates.every(c=>statusOf({candidate:c} as DeckContextCandidateScore, item.format)==="legal")).toBe(true);
      }
      const scored: DeckContextCandidateScore[] = [];
      for (const candidate of retrieval.candidates.slice(0, MAX_CONTEXTUALLY_SCORED_CANDIDATES)) {
        const evidence = await buildCandidateAnchorSemanticConnections({
          candidate: candidate.card, anchors
        });
        if (!evidence.connections.length) continue;
        const r = scoreDeckContextCandidate({
          candidate, connections: evidence.connections,
          hasIncompleteEvidence: evidence.degradations.some(d => d.reason !== "no_cross_edge")
        });
        if (r.evidenceLevel !== "inconclusive") scored.push(r);
      }
      const retrievalRank = new Map(retrieval.candidates.map((c, i) => [c.identityKey, i]));
      scored.sort((a, b) => b.contextualScore-a.contextualScore ||
        b.connectedDeckCardCount-a.connectedDeckCardCount ||
        b.reasons.length-a.reasons.length ||
        (retrievalRank.get(a.candidate.identityKey) ?? Infinity)-(retrievalRank.get(b.candidate.identityKey) ?? Infinity) ||
        a.candidate.card.name.localeCompare(b.candidate.card.name));
      const before = scored.slice(0, MAX_VISIBLE_RESULTS);
      expect(JSON.parse(gunzipSync(manaBytes).toString("utf8")).source_updated_at).toBe(sourceStamp);
      const baseline = await selectFormatLegalCandidates(before, item.format, { now });
      const after = await selectFormatLegalCandidates(scored, item.format, { now });
      const visible = after.legal.slice(0, MAX_VISIBLE_RESULTS);
      if (source.historical) expect(baseline.excluded).toBe(item.expectedExcludedBefore);
      if (source.formatted) { expect(after.excluded).toBe(0); expect(after.unknown).toHaveLength(0); }
      expect(before).toHaveLength(MAX_VISIBLE_RESULTS);
      expect(new Set(scored.map(row => row.candidate.identityKey)).size).toBe(scored.length);
      const present = new Set(entries.map(row => row.name_norm));
      expect(scored.every(row => !present.has(row.candidate.card.name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase()))).toBe(true);
      for (const [rows, result] of [[before, baseline], [scored, after]] as const) {
        const expectedLegal = rows.filter(row => statusOf(row, item.format) === "legal");
        const expectedExcluded = rows.filter(row => ["not_legal", "banned"].includes(statusOf(row, item.format)));
        const expectedUnknown = rows.filter(row => !["legal", "not_legal", "banned"].includes(statusOf(row, item.format)));
        expect(result.legal.map(row => row.candidate.identityKey)).toEqual(expectedLegal.map(row => row.candidate.identityKey));
        expect(result.unknown.map(row => row.candidate.identityKey)).toEqual(expectedUnknown.map(row => row.candidate.identityKey));
        expect(result.excluded).toBe(expectedExcluded.length);
        expect(result.restricted).toBe(expectedUnknown.filter(row => statusOf(row, item.format) === "restricted").length);
        expect(result.legal.length + result.unknown.length + result.excluded).toBe(rows.length);
      }
      expect(visible.every(row => statusOf(row, item.format) === "legal")).toBe(true);
      expect(visible.length).toBeGreaterThanOrEqual(baseline.legal.length);
      const visibleNames = new Set(visible.map(r => r.candidate.card.name));
      expect(baseline.legal.every(r => visibleNames.has(r.candidate.card.name))).toBe(true);
      expect(visible.every(r => !after.unknown.includes(r))).toBe(true);
      expect(visible.length).toBeGreaterThan(0);
      const manaBefore = await prioritizeLegalDeckCandidatesByMana(visible, entries, { now });
      const manaAfter = await prioritizeLegalDeckCandidatesByMana(after.legal, entries, { now });
      const primary = manaAfter.direct.slice(0, MAX_VISIBLE_RESULTS);
      expect(primary.every(value => value.withoutDirectSource.length === 0)).toBe(true);
      const pool = [...manaAfter.direct, ...manaAfter.needsReview, ...manaAfter.unknown];
      expect(pool).toHaveLength(after.legal.length);
      expect(pool.map(item => item.row.candidate.identityKey).sort()).toEqual(
        after.legal.map(row => row.candidate.identityKey).sort()
      );
      expect(pool.every(value => statusOf(value.row, item.format) === "legal")).toBe(true);
      expect(baseline.legal.every(row =>
        pool.some(item => item.row.candidate.identityKey === row.candidate.identityKey)
      )).toBe(true);
      console.log("DECK_MANA_AUDIT " + JSON.stringify({
        corpus: source.id, id: item.id, priorVisible: visible.length,
        priorManaReview: manaBefore.needsReview.length,
        priorManaUnknown: manaBefore.unknown.length,
        afterPrimary: primary.length, afterPrimaryMissing: 0,
        legalNeedingManaReview: manaAfter.needsReview.length,
        legalUnknownMana: manaAfter.unknown.length,
        directColors: manaAfter.directColors,
        primaryNames: primary.map(item => item.row.candidate.card.name),
      }));
      console.log("DECK_FORMAT_LEGALITY_AUDIT " + JSON.stringify({
        corpus: source.id, id: item.id, format: item.format,
        beforeVisible: before.length, beforeIllegal: baseline.excluded,
        beforeLegal: baseline.legal.length, beforeUnknown: baseline.unknown.length,
        afterVisible: visible.length, afterIllegal: 0,
        excludedFromScored: after.excluded, unknownFromScored: after.unknown.length,
        visibleNames: visible.map(r => r.candidate.card.name)
      }));
    }, 120000);
  }
  it("uses only the local static assets, never calls Scryfall", () => {
    expect(new Set(fetched)).toEqual(new Set([
      "/data/cards_index.json.gz", "/data/cards_format_legalities.json.gz",
      "/data/cards_mana_signals.json.gz"
    ]));
  });
});
}
