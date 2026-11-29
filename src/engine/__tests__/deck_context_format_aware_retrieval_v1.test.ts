import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { analyzeMtgaExportAsync } from "../analyzer";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { computeSemanticOverlayFromDeckEntries } from "../semantic/overlay/sem_overlay_compute";
import { retrieveBoundedDeckContextCandidates, selectDeckSemanticAnchors, MAX_UNION_CANDIDATES } from "../deck_context";
import { retrieveBoundedDeckContextCandidates as retrieveHistorical, __testing as historicalTesting } from "./fixtures/t02_baseline_c76397c/external_card_candidate_retrieval_v1";
import { verifyFrozenT02Sources } from "./fixtures/t02_baseline_c76397c/verify";
import { clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import { __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";

const cards = readFileSync("public/data/cards_index.json.gz");
const legalBytes = readFileSync("public/data/cards_format_legalities.json.gz");
const legality = JSON.parse(gunzipSync(legalBytes).toString("utf8"));
const historicalCards = readFileSync(new URL("./fixtures/t02_baseline_c76397c/cards_index.json.gz", import.meta.url));
const historicalLegalBytes = readFileSync(new URL("./fixtures/t02_baseline_c76397c/cards_format_legalities.json.gz", import.meta.url));
let historicalSource = false;
const now = new Date(Date.parse(legality.source_updated_at) + 7200000);
const deck = "Deck\n2 Bojuka Bog\n4 Contaminated Aquifer\n1 Dimir Aqueduct\n9 Island\n1 Swamp\n1 Volatile Fjord\n2 Thorn of the Black Rose\n1 Arms of Hadar\n1 Brainstorm\n2 Cast Down\n4 Counterspell\n1 Crypt Incursion\n2 Cut Down\n1 Dispel\n1 Extract a Confession\n1 Lose Focus\n4 L\u00f3rien Revealed\n2 Plunder the Trollshaws\n4 Preordain\n4 Snuff Out\n2 Spell Pierce\n1 Suffocating Fumes\n1 Campfire\n1 Nihil Spellbomb";
let source = legality;
let offline = false;
beforeEach(() => {
  indexTesting.clearCache();
  retrievalTesting.resetPreparedCorpusCache();
  historicalTesting.resetPreparedCorpusCache();
  clearLegalityIndexCacheForTests();
  source = legality;
  historicalSource = false;
  offline = false;
  vi.stubGlobal("fetch", async (url: unknown) => {
    if (url === "/data/cards_index.json.gz") return new Response(new Uint8Array(historicalSource ? historicalCards : cards));
    if (url === "/data/cards_format_legalities.json.gz") {
      if (offline) throw Error("offline");
      return new Response(JSON.stringify(source));
    }
    throw Error("unexpected fetch " + String(url));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  clearLegalityIndexCacheForTests();
  indexTesting.clearCache();
  retrievalTesting.resetPreparedCorpusCache();
  historicalTesting.resetPreparedCorpusCache();
});
async function retrieve(format?: "pauper" | "modern", historical = false) {
  const {deckState} = await analyzeMtgaExportAsync(deck, {enableCardIndex:true});
  const entries = deckState.deck.entries;
  const overlay = await computeSemanticOverlayFromDeckEntries(entries, lookupCard);
  const anchors = selectDeckSemanticAnchors({entries, edges:overlay.edgesTop, idToName:overlay.idToName});
  const input = {anchors, presentCards:entries.map(e=>({nameNorm:e.name_norm}))};
  return historical ? retrieveHistorical(input) : retrieveBoundedDeckContextCandidates({...input, format, now});
}
const key = (name:string) => name.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
describe("format-aware retrieval before all truncation", () => {
  it("reproduces frozen T02 lost reference and illegal budget without format", async () => {
    verifyFrozenT02Sources();
    expect(createHash("sha256").update(historicalCards).digest("hex")).toBe("86bc845cebcee50edf0abefdd458ad26e35f735c1aa59e93fc7a04c519cf8ed4");
    expect(createHash("sha256").update(historicalLegalBytes).digest("hex")).toBe("6a7d7c37bca83a1b837f90ec2379f25138c2f494ce3c43d90b6b9698bffda315");
    historicalSource = true;
    const result = await retrieve(undefined, true);
    expect(result.candidates.map(c=>c.card.name)).not.toContain("Murmuring Mystic");
    const historicalLegality = JSON.parse(gunzipSync(historicalLegalBytes).toString("utf8"));
    expect(result.candidates.slice(0,64).some(c=>historicalLegality.by_name_norm[key(c.card.name)]?.pauper==="not_legal")).toBe(true);
  }, 120000);
  it("unformatted runtime exactly matches original retrieval on the same data", async () => {
    const legacy = await retrieve(undefined, true);
    const current = await retrieve();
    expect(current).toEqual(legacy);
  }, 120000);
  it("real Pauper pool contains only confirmed legal identities before the semantic cap", async () => {
    const result = await retrieve("pauper");
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.slice(0,64).map(c=>c.card.name)).toContain("Murmuring Mystic");
    expect(result.candidates.length).toBeLessThanOrEqual(MAX_UNION_CANDIDATES);
    expect(result.candidates.filter(c=>legality.by_name_norm[key(c.card.name)]?.pauper!=="legal").map(c=>c.card.name)).toEqual([]);
  }, 120000);
  it("recovers an eligible real reference despite illegal, restricted and unknown distractors", async () => {
    // Controlled legality snapshot, not a claim about real-world card legalities.
    source={...legality,by_name_norm:{"murmuring mystic":{pauper:"legal"},"baleful strix":{pauper:"restricted"},"academy wall":{pauper:"banned"},"akroan crusader":{pauper:"not_legal"}}};
    const result=await retrieve("pauper");
    expect(result.candidates.map(c=>c.card.name)).toEqual(["Murmuring Mystic"]);
  },120000);
  it("does not reuse eligibility across formats",async()=>{
    source={...legality,by_name_norm:{"murmuring mystic":{pauper:"legal",modern:"restricted"},"baleful strix":{modern:"legal"}}};
    expect((await retrieve("pauper")).candidates.map(c=>c.card.name)).toEqual(["Murmuring Mystic"]);
    expect((await retrieve("modern")).candidates.map(c=>c.card.name)).toEqual(["Baleful Strix"]);
  },120000);
  it("fails closed on stale or unavailable legality",async()=>{
    source={...legality,source_updated_at:"2000-01-01T00:00:00Z"};
    expect((await retrieve("pauper")).candidates).toEqual([]);
    clearLegalityIndexCacheForTests();
    offline=true;
    expect((await retrieve("pauper")).candidates).toEqual([]);
  },120000);
});
