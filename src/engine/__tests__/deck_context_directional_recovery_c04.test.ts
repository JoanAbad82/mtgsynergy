import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import { retrieveBoundedDeckContextCandidates, __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";
import { buildCandidateAnchorSemanticConnections } from "../deck_context/candidate_anchor_semantic_connections_v1";
import * as domainModule from "../deck_context/format_legality_v1";
import type { DeckContextAnchor } from "../deck_context/types";

const cards = readFileSync("public/data/cards_index.json.gz");
const legal = readFileSync("public/data/cards_format_legalities.json.gz");
const snapshot = JSON.parse(gunzipSync(legal).toString("utf8"));
let offline = false;
let requests: string[] = [];
beforeEach(() => {
  indexTesting.clearCache(); retrievalTesting.resetPreparedCorpusCache(); clearLegalityIndexCacheForTests();
  offline = false; requests = [];
  vi.stubGlobal("fetch", async (url: unknown) => {
    requests.push(String(url));
    if (url === "/data/cards_index.json.gz") return new Response(new Uint8Array(cards));
    if (url === "/data/cards_format_legalities.json.gz" && !offline) return new Response(new Uint8Array(legal));
    throw Error("offline or unexpected " + String(url));
  });
});
afterEach(() => { vi.unstubAllGlobals(); clearLegalityIndexCacheForTests(); indexTesting.clearCache(); retrievalTesting.resetPreparedCorpusCache(); });
async function anchor(name: string): Promise<DeckContextAnchor> {
  const r = await lookupCard(name);
  if (!r) throw Error(name);
  return { key: "name:" + r.name_norm, name: r.name, nameNorm: r.name_norm, oracleId: r.oracle_id, typeLine: r.type_line ?? undefined, oracleText: r.oracle_text ?? undefined, count: 1, rank: 0, evidence: "limited" } as DeckContextAnchor;
}
async function retrieve(names: string[], mode?: "c04", format?: "pauper") {
  const anchors = await Promise.all(names.map(anchor));
  return retrieveBoundedDeckContextCandidates({ anchors, presentCards: anchors.map(a => ({ nameNorm: a.nameNorm, oracleId: a.oracleId })), directionalRecovery: mode, format, now: new Date(Date.parse(snapshot.source_updated_at) + 3600000) });
}
describe("C04 explicit integration", () => {
  it("classifies domain evidence without equating unknown with incompatible", async () => {
    const classify = Reflect.get(domainModule, "classifyCandidateDomainC04") as (record: NonNullable<Awaited<ReturnType<typeof lookupCard>>>, statuses: Record<string,string> | undefined) => string;
    expect(typeof classify).toBe("function");
    const cases = [
      ["Serra's Jace's Realm", "incompatible"], ["Erhnam Djinn Avatar", "incompatible"], ["I Call for Slaughter", "incompatible"],
      ["You Exist Only to Amuse", "incompatible"], ["There Is No Refuge", "incompatible"], ["Impulsive Destruction", "unknown"], ["Noxious Hydra Breath", "unknown"],
      ["Mox Amber", "compatible"], ["Pact of the Titan", "compatible"], ["Crashing Footfalls", "compatible"], ["Plains", "compatible"],
      ["Field of the Dead", "compatible"], ["Lindblum, Industrial Regency // Mage Siege", "compatible"], ["Rusko, Clockmaker", "compatible"],
    ];
    for (const [name, expected] of cases) {
      const r = await lookupCard(name); expect(r).not.toBeNull();
      expect(classify(r!, snapshot.by_name_norm[name.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase()])).toBe(expected);
    }
    const r = await lookupCard("Opt"); expect(classify(r!, undefined)).toBe("unknown");
  });
  it("keeps historical default and does not fetch domain data", async () => {
    const a = await retrieve(["Guttersnipe", "Young Pyromancer"]);
    const b = await retrieve(["Guttersnipe", "Young Pyromancer"], undefined);
    expect(b).toEqual(a);
    expect(requests).not.toContain("/data/cards_format_legalities.json.gz");
    expect(a.candidates.map(c=>c.card.name)).not.toContain("Opt");
  }, 30000);
  it("uses C04 in the real retrieval path with domain and pair bounds", async () => {
    const a = await retrieve(["Guttersnipe", "Young Pyromancer"], "c04");
    expect(a.candidates.length).toBeLessThanOrEqual(64);
    expect(a.candidates.map(c=>c.card.name)).toContain("Opt");
    expect(a.candidates.every(c => Object.values(snapshot.by_name_norm[c.card.name.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase()] ?? {}).some(s => ["legal","restricted","banned"].includes(String(s))))).toBe(true);
    expect(requests.filter(x=>x==="/data/cards_format_legalities.json.gz")).toHaveLength(1);
    expect(await retrieve(["Guttersnipe", "Young Pyromancer"], "c04")).toEqual(a);
  },30000);
  it("fails explicitly when the opt-in domain source is unavailable", async () => {
    offline = true;
    await expect(retrieve(["Guttersnipe"], "c04")).rejects.toThrow();
    expect((await retrieve(["Guttersnipe"])).candidates.length).toBeGreaterThan(0);
    offline = false;
    expect((await retrieve(["Guttersnipe"], "c04")).candidates.length).toBeGreaterThan(0);
  },30000);
  it("composes domain eligibility with format eligibility", async () => {
    const r = await retrieve(["Guttersnipe"], "c04", "pauper");
    expect(r.candidates.length).toBeGreaterThan(0);
    expect(r.candidates.every(c=>snapshot.by_name_norm[c.card.name.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase()]?.pauper==="legal")).toBe(true);
  },30000);
  it("exposes both causal projections as an independent explicit evaluator option", async () => {
    const r = await lookupCard("Lightning Bolt");
    const input = {candidate:{name:r!.name,oracleText:r!.oracle_text!,typeLine:r!.type_line!}, anchors:[await anchor("Guttersnipe")]};
    const old = await buildCandidateAnchorSemanticConnections(input);
    const projected = await buildCandidateAnchorSemanticConnections({...input, semanticProjection:"causal-v1"});
    expect(old.connections[0].directions[0].reasons.map(r=>r.key)).toContain(131077);
    expect(projected.connections[0].directions[0].reasons.map(r=>r.key)).toEqual([65537]);
    expect(projected.candidateLocalEvidenceCount).toBe(old.candidateLocalEvidenceCount);
    expect(projected.anchorLocalEvidenceCount).toBe(old.anchorLocalEvidenceCount);
  });
});
