import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import { retrieveBoundedDeckContextCandidates, __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";
import { buildCandidateAnchorSemanticConnections } from "../deck_context/candidate_anchor_semantic_connections_v1";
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
async function retrieve(names: string[], mode?: "c04" | "c03", format?: "pauper") {
  const anchors = await Promise.all(names.map(anchor));
  return retrieveBoundedDeckContextCandidates({ anchors, presentCards: anchors.map(a => ({ nameNorm: a.nameNorm, oracleId: a.oracleId })), directionalRecovery: mode, format, now: new Date(Date.parse(snapshot.source_updated_at) + 3600000) });
}
describe("native E13 and contextual projection options", () => {
  it("reproduces E13 real normalized retrieval, without changing c04", async () => {
    const names = ["Auriok Champion", "Suture Priest"];
    const legacy = await retrieve(names, "c04");
    const next = await retrieve(names, "c03");
    expect(next.candidates.map(c => c.card.name)).toEqual(["Arek, False Goldwarden","Aunt May","Daxos, Blessed by the Sun","Dazzling Angel","Elas il-Kor, Sadistic Pilgrim","Emperor Apatzec Intli IV","Essence Warden","Gala Greeters","Greenhouse Propagator","Guide of Souls","Healer of the Pride","Hinterland Sanctifier","Impassioned Orator","Lifecreed Duo","Lunarch Veteran // Luminous Phantom","Prosperous Innkeeper","Social Climber","Ajani's Welcome","Answered Prayers","Case of the Uneaten Feast","Secure the Wastes","Sprout","Hard Evidence","Chatter of the Squirrel","Usher of the Fallen","Spiritual Visit","Release the Gremlins","Tukatongue Thallid","Soul Warden","Soul's Attendant","Virulent Emissary","Thunder of Unity","Leyline of Vitality","Sickbay"]);
    expect(next.candidates.length).toBeLessThanOrEqual(64);
    expect(next.candidates.map(c => c.card.name)).not.toEqual(legacy.candidates.map(c => c.card.name));
    expect(await retrieve(names, "c03")).toEqual(next);
    expect(await retrieve(names, "c04")).toEqual(legacy);
  }, 30000);
  it("preserves c04 spells retrieval", async () => {
    const names = ["Guttersnipe", "Young Pyromancer"];
    expect(await retrieve(names, "c03")).toEqual(await retrieve(names, "c04"));
  }, 30000);
  it("fails closed if domain source is unavailable", async () => {
    offline = true; await expect(retrieve(["Soul Warden"], "c03")).rejects.toThrow();
    expect((await retrieve(["Soul Warden"])).candidates.length).toBeGreaterThan(0);
  }, 30000);
  it("composes c03 with confirmed format eligibility", async () => {
    const result = await retrieve(["Impact Tremors", "Soul Warden"], "c03", "pauper");
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.every(c => snapshot.by_name_norm[c.card.name.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase()]?.pauper==="legal")).toBe(true);
  }, 30000);
  it("keeps causal-v1 intact and activates only contextual sacrifice in causal-v2", async () => {
    const r = await lookupCard("Origin Spellbomb");
    const input = {candidate:{name:r!.name,oracleText:r!.oracle_text!,typeLine:r!.type_line!}, anchors:[await anchor("Glaring Fleshraker")]};
    const prior = await buildCandidateAnchorSemanticConnections({...input, semanticProjection:"causal-v1"});
    const next = await buildCandidateAnchorSemanticConnections({...input, semanticProjection:"causal-v2"});
    expect(prior.connections[0].directions[0].reasons.map(r=>r.key)).toEqual([65538,65541]);
    expect(next.connections[0].directions[0].reasons.map(r=>r.key)).toEqual([65538]);
    expect(next.candidateLocalEvidenceCount).toBe(prior.candidateLocalEvidenceCount);
    expect(next.anchorLocalEvidenceCount).toBe(prior.anchorLocalEvidenceCount);
    expect(await buildCandidateAnchorSemanticConnections({...input, semanticProjection:"causal-v1"})).toEqual(prior);
  });
});
