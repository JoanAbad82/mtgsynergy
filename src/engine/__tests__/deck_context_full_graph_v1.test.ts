// @ts-ignore - Node fixture typings are absent from the existing project tsconfig.
import { readFileSync } from "node:fs";
// @ts-ignore - Node fixture typings are absent from the existing project tsconfig.
import assert from "node:assert/strict";
import { it } from "vitest";
import { analyzeMtgaExportAsync } from "../analyzer";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { computeSemanticOverlayFromDeckEntries } from "../semantic/overlay/sem_overlay_compute";
import { buildDeckSemanticCompatibilityContext, selectDeckSemanticAnchors } from "../deck_context";

it("preserves the visual top while exposing every computed edge for deck context", async () => {
  const bytes = readFileSync("public/data/cards_index.json.gz");
  const source = readFileSync("src/engine/__tests__/deck_context_published_decks_format_legality_v1.test.ts", "utf8");
  const deck = source.match(/id: "mono-red-madness-guttersnipe"[\s\S]*?deck: \x60([^\x60]+)\x60/)?.[1];
  assert.ok(deck, "published deck fixture must exist");
  const originalFetch = globalThis.fetch;
  indexTesting.clearCache();
  globalThis.fetch = async (input) => {
    assert.equal(String(input), "/data/cards_index.json.gz");
    return new Response(new Uint8Array(bytes), { status: 200 });
  };
  try {
    const { deckState } = await analyzeMtgaExportAsync(deck, { enableCardIndex: true });
    const entries = deckState.deck.entries;
    const overlay = await computeSemanticOverlayFromDeckEntries(entries, lookupCard);
    assert.equal(overlay.missingUnique, 0);
    assert.equal(overlay.edgesTop.length, 10);
    assert.ok(Array.isArray(overlay.edgesFull), "full graph is missing from overlay result");
    assert.equal(overlay.edgesFull.length, 25);
    for (const edge of overlay.edgesTop) assert.ok(overlay.edgesFull.includes(edge));
    const input = { entries, idToName: overlay.idToName };
    const before = buildDeckSemanticCompatibilityContext({ ...input, edges: overlay.edgesTop });
    const after = buildDeckSemanticCompatibilityContext({ ...input, edges: overlay.edgesFull });
    assert.equal(before.internalConnectionCount, 10);
    assert.equal(after.internalConnectionCount, 20);
    assert.deepEqual(before.isolatedCards.filter(name => !after.isolatedCards.includes(name)).sort(),
      ["Faithless Looting", "Highway Robbery", "Voldaren Epicure"]);
    assert.ok(after.isolatedCards.includes("Mountain"));
    assert.ok(after.topRelations.length <= 10);
    const anchors = selectDeckSemanticAnchors({ ...input, edges: overlay.edgesFull });
    assert.equal(anchors.length, 8);
    assert.ok(anchors.some(anchor => anchor.name === "Faithless Looting" && anchor.evidence === "supported"));
    assert.ok(!anchors.some(anchor => anchor.name === "Mountain"));
    const negative = await computeSemanticOverlayFromDeckEntries([{name: "Plains"}], lookupCard);
    assert.deepEqual(negative.edgesFull, []);
    assert.deepEqual(negative.edgesTop, []);
  } finally {
    globalThis.fetch = originalFetch;
    indexTesting.clearCache();
  }
});

it("wires both contextual consumers to the full graph without changing visual consumers", () => {
  const panel = readFileSync("src/components/analyzer/panels/DeckContextVisibleMvp.tsx", "utf8");
  for (const consumer of ["selectDeckSemanticAnchors", "buildDeckSemanticCompatibilityContext"]) {
    assert.match(panel, new RegExp(consumer + "\\(\\{\\s*entries,\\s*edges:\\s*overlay\\.edgesFull,\\s*idToName:\\s*overlay\\.idToName"), consumer + " must consume the full graph");
  }
  const analyzer = readFileSync("src/components/analyzer/AnalyzerApp.tsx", "utf8");
  assert.match(analyzer, /edges=\{semanticOverlay\.edgesTop\}/);
});
