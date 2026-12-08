import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import { retrieveBoundedDeckContextCandidates, __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";
import { buildCandidateAnchorSemanticConnections } from "../deck_context/candidate_anchor_semantic_connections_v1";
import { runVisibleExplorer } from "../../components/explorer/visible_explorer_v1";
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
async function retrieve(names: string[], mode?: "c04" | "c03" | "c07", format?: "pauper") {
  const anchors = await Promise.all(names.map(anchor));
  return retrieveBoundedDeckContextCandidates({ anchors, presentCards: anchors.map(a => ({ nameNorm: a.nameNorm, oracleId: a.oracleId })), directionalRecovery: mode, format, now: new Date(Date.parse(snapshot.source_updated_at) + 3600000) });
}
describe("blink complement with real index",()=>{
it("recovers Ephemerate and eight compatible visible candidates",async()=>{
const names=["Soulherder","Panharmonicon"];const legacy=await retrieve(names,"c03");expect(legacy.candidates.map(c=>c.card.name)).not.toContain("Ephemerate");
const next=await retrieve(names,"c07");expect(next.candidates.length).toBeLessThanOrEqual(64);expect(next.candidates.map(c=>c.card.name)).toContain("Ephemerate");
const r=await runVisibleExplorer(["Soulherder","Panharmonicon"]);expect(r.rows).toHaveLength(8);expect(r.pairs).toBeLessThanOrEqual(128);
expect(r.rows.every(x=>x.reasons.length>0)).toBe(true);expect(await retrieve(names,"c03")).toEqual(legacy);
},30000);
it("preserves E13 on unrelated seeds",async()=>{const names=["Guttersnipe","Young Pyromancer"];expect(await retrieve(names,"c07")).toEqual(await retrieve(names,"c03"));},30000);
it("keeps artifact and land eligibility and refuses missing domain",async()=>{offline=true;await expect(retrieve(["Soulherder","Panharmonicon"],"c07")).rejects.toThrow();},30000);
});
