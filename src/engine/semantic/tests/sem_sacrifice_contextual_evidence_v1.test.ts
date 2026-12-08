import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildSemanticEdges } from "../overlay/sem_edges";
import { normalizeOracleTextV1 } from "../normalize";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";

const index = JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const prior = { excludeArtificialCastDamageSupport: true, requireCompatibleEtbEvidence: true };
const contextual = { ...prior, requireContextualSacrificeEvidence: true };
const cases = [
  [
    "Papalymo Totolymo",
    "Glaring Fleshraker",
    "incompatible"
  ],
  [
    "Blisterpod",
    "Glaring Fleshraker",
    "incompatible"
  ],
  [
    "Origin Spellbomb",
    "Glaring Fleshraker",
    "incompatible"
  ],
  [
    "Glaring Fleshraker",
    "Lurking Spinecrawler",
    "incompatible"
  ],
  [
    "Origin Spellbomb",
    "Mirkwood Bats",
    "incompatible"
  ],
  [
    "Viscera Seer",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Village Rites",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Deadly Dispute",
    "Korvold, Fae-Cursed King",
    "compatible"
  ],
  [
    "Glaring Fleshraker",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Blisterpod",
    "Mirkwood Bats",
    "compatible"
  ],
  [
    "Viscera Seer",
    "Mirkwood Bats",
    "compatible"
  ],
  [
    "Cauldron Familiar",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Altar of Dementia",
    "Mazirek, Kraul Death Priest",
    "compatible"
  ],
  [
    "Carrion Feeder",
    "Juri, Master of the Revue",
    "compatible"
  ],
  [
    "Mindreaver",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Mindreaver",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Quest for the Holy Relic",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Quest for the Holy Relic",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Vindictive Flamestoker",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Vindictive Flamestoker",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Alchemist's Talent",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Alchemist's Talent",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Extus, Oriq Overlord // Awaken the Blood Avatar",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Extus, Oriq Overlord // Awaken the Blood Avatar",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Papalymo Totolymo",
    "Bloodbriar",
    "compatible"
  ],
  [
    "Papalymo Totolymo",
    "Mayhem Devil",
    "compatible"
  ],
  [
    "Breya, Etherium Shaper",
    "Mirkwood Bats",
    "compatible"
  ],
  [
    "Breya, Etherium Shaper",
    "Mazirek, Kraul Death Priest",
    "compatible"
  ],
  [
    "Papalymo Totolymo",
    "Juri, Master of the Revue",
    "compatible"
  ],
  [
    "Alchemist's Talent",
    "Juri, Master of the Revue",
    "compatible"
  ],
  [
    "Heartfire Immolator",
    "Juri, Master of the Revue",
    "compatible"
  ],
  [
    "Extus, Oriq Overlord // Awaken the Blood Avatar",
    "Juri, Master of the Revue",
    "compatible"
  ],
  [
    "Professor Onyx",
    "Juri, Master of the Revue",
    "incompatible"
  ],
  [
    "Reckless Barbarian",
    "Mirkwood Bats",
    "incompatible"
  ],
  [
    "Krark-Clan Ironworks",
    "Mirkwood Bats",
    "compatible"
  ],
  [
    "Goblin Bombardment",
    "Mortician Beetle",
    "compatible"
  ],
  [
    "Mind Stone",
    "Mortician Beetle",
    "incompatible"
  ],
  [
    "Makeshift Munitions",
    "Ravenous Squirrel",
    "compatible"
  ],
  [
    "Greta, Sweettooth Scourge",
    "Experimental Confectioner",
    "compatible"
  ],
  [
    "Fleshbag Marauder",
    "Mayhem Devil",
    "no_edge"
  ],
  [
    "Viscera Seer",
    "Blood Artist",
    "no_edge"
  ],
  [
    "Grave Pact",
    "Mayhem Devil",
    "no_edge"
  ]
] as const;
function cards(names: string[]) {
  return names.map((name, i) => {
    const r = index[name]; expect(r?.oracle_text).toBeTruthy();
    const oracle_text = normalizeOracleTextV1(r.oracle_text);
    const ir = parseSemanticIrV0({ name, oracle_text, type_line: r.type_line });
    ir.card_id = i + 1;
    return { card_id: i + 1, ir, oracle_text, sacrificeContext: { name, raw_oracle: r.oracle_text, type_line: r.type_line } };
  });
}
type Edge = ReturnType<typeof buildSemanticEdges>[number];
const has = (edges: Edge[]) => edges.some(e => !e.local_only && e.from === 1 && e.to === 2 && e.reasons.some(r => r.key === 65541));
const remove = (edges: Edge[]) => edges.flatMap(e => {
  if (e.local_only || e.from !== 1 || e.to !== 2) return [e];
  const reasons = e.reasons.filter(r => r.key !== 65541);
  return reasons.length ? [{ ...e, reasons, score: reasons.reduce((s, r) => s + r.weight, 0) }] : [];
}).sort((a,b) => b.score-a.score || a.from-b.from || a.to-b.to);
describe("native contextual sacrifice evidence", () => {
  it.each(cases)("%s -> %s (%s)", (from, to, verdict) => {
    const input = cards([from, to]); const baseline = buildSemanticEdges(input, prior);
    const result = buildSemanticEdges(input, contextual);
    if (verdict === "incompatible") { expect(has(baseline)).toBe(true); expect(result).toEqual(remove(baseline)); }
    else { expect(has(baseline)).toBe(verdict === "compatible"); expect(result).toEqual(baseline); }
    expect(buildSemanticEdges(input, { ...prior, requireContextualSacrificeEvidence: false })).toEqual(baseline);
  });
  it("missing raw context abstains while preserving other and local reasons", () => {
    const input = cards(["Viscera Seer", "Mayhem Devil"]).map(({ sacrificeContext, ...rest }) => rest);
    const baseline = buildSemanticEdges(input, prior); expect(has(baseline)).toBe(true);
    expect(buildSemanticEdges(input, contextual)).toEqual(remove(baseline));
  });
});
