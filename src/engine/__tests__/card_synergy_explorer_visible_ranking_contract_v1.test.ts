import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { runVisibleExplorer } from "../../components/explorer/visible_explorer_v1";
import { __testing as indexTesting } from "../cards/lookup";
import { clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import { __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";

const page = () => readFileSync(new URL("../../pages/es/explorador-de-sinergias-mtg.astro", import.meta.url), "utf8");
const index = readFileSync("public/data/cards_index.json.gz");
const legal = readFileSync("public/data/cards_format_legalities.json.gz");
let offline = false;
beforeEach(() => {
  offline = false; indexTesting.clearCache(); retrievalTesting.resetPreparedCorpusCache(); clearLegalityIndexCacheForTests();
  vi.stubGlobal("fetch", async (url: unknown) => {
    if (url === "/data/cards_index.json.gz") return new Response(new Uint8Array(index));
    if (url === "/data/cards_format_legalities.json.gz" && !offline) return new Response(new Uint8Array(legal));
    throw Error("offline or unexpected " + String(url));
  });
});
afterEach(() => { vi.unstubAllGlobals(); indexTesting.clearCache(); retrievalTesting.resetPreparedCorpusCache(); clearLegalityIndexCacheForTests(); });

test("public explorer uses the new client-side consumer, visible score and directional reasons", () => {
  const source = page();
  expect(source).toContain('runVisibleExplorer');
  expect(source).toContain('data-reason-key');
  expect(source).toContain('Puntuación contextual');
  expect(source).toContain('sin usar SPS ni centralidad');
  expect(source).toContain('legalidad de formato no verificada');
  expect(source).not.toContain('scoreVisibleMatch');
  expect(source).not.toContain('collectRealCandidates');
});

test("bounded output and seed exclusion with real index", async () => {
  const r = await runVisibleExplorer(["Krenko, Mob Boss", "Krenko, Mob Boss"]);
  expect(r.status).toBe("ready");
  expect(r.resolved).toEqual(["Krenko, Mob Boss"]);
  expect(r.rows).toHaveLength(8);
  expect(r.retrieved).toBeLessThanOrEqual(64);
  expect(r.pairs).toBeLessThanOrEqual(128);
  expect(r.rows.map(x => x.name)).not.toContain("Krenko, Mob Boss");
  expect(new Set(r.rows.map(x => x.name)).size).toBe(r.rows.length);
  expect(r.rows.every(x => x.reasons.length > 0 && x.oracleText.length > 0)).toBe(true);
}, 30000);

test("visible order matches contextual scorer and exact ETB regression", async () => {
  const r = await runVisibleExplorer(["Impact Tremors", "Soul Warden"]);
  expect(r.rows.map(x => x.name)).toEqual(["Path of Annihilation","Circle of Power","Cornered by Black Mages","Extus, Oriq Overlord // Awaken the Blood Avatar","Glaring Fleshraker","Joyful Stormsculptor","Judith, Carnage Connoisseur","Kuja, Genome Sorcerer // Trance Kuja, Fate Defied"]);
  expect(r.rows.map(x => x.score)).toEqual([...r.rows.map(x => x.score)].sort((a,b)=>b-a));
  expect(await runVisibleExplorer(["Soul Warden","Impact Tremors"])).toEqual(r);
}, 30000);

test("public copy contains no stale non-ranking or disconnected-engine claims", () => {
  const source = page();
  expect(source).not.toMatch(/candidatos?\s+no\s+rankeados?/i);
  expect(source).not.toMatch(/salida\s+no\s+rankeada/i);
  expect(source).not.toMatch(/no\s+calcula\s+(ranking|score)/i);
  expect(source).not.toMatch(/sin\s+(ranking|score|explicaci[oó]n\s+causal)/i);
  expect(source).not.toMatch(/no ejecuta el motor|sin conexi[oó]n p[uú]blica al engine/i);
});

test("unknown second does not silently fall back to first", async () => {
  const r = await runVisibleExplorer(["Krenko, Mob Boss","NO_SUCH_CARD_C06"]);
  expect(r.status).toBe("unknown");
  expect(r.rows).toEqual([]);
  expect(r.messages.length).toBeGreaterThan(0);
});

test("domain source unavailable fails closed", async () => {
  offline = true;
  await expect(runVisibleExplorer(["Krenko, Mob Boss"])).rejects.toThrow();
}, 30000);

test("spells and sacrifice reasons preserve direction and score", async () => {
  const r = await runVisibleExplorer(["Guttersnipe","Young Pyromancer"]);
  expect(r.rows.map(x=>x.name)).toContain("Opt");
  const s = await runVisibleExplorer(["Glaring Fleshraker"]);
  expect(s.rows.map(x=>x.name)).not.toContain("Papalymo Totolymo");
  expect(s.rows).toHaveLength(8);
  expect(s.rows.every(x=>x.reasons.every(r=>r.key===65538 && r.from===x.name && r.to==="Glaring Fleshraker"))).toBe(true);
}, 30000);
