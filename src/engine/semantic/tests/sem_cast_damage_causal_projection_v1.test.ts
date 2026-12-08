import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ActionId, EventId } from "../contract";
import { normalizeOracleTextV1 } from "../normalize";
import { buildSemanticEdges } from "../overlay/sem_edges";
import { KeyKind, keyOf } from "../overlay/sem_profile";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";

const index = JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const cast = keyOf(KeyKind.EVENT, EventId.CAST_SPELL);
const damage = keyOf(KeyKind.ACTION, ActionId.DEAL_DAMAGE);
const projection = { excludeArtificialCastDamageSupport: true };

function cards(names: string[]) {
  return names.map((name, i) => {
    const record = index[name];
    expect(record?.oracle_text).toBeTruthy();
    const oracle_text = normalizeOracleTextV1(record.oracle_text);
    const ir = parseSemanticIrV0({ name, oracle_text, type_line: record.type_line });
    ir.card_id = i + 1;
    return { card_id: i + 1, name, ir, oracle_text };
  });
}
const cross = (edges: ReturnType<typeof buildSemanticEdges>) => edges.filter(e => !e.local_only && e.from !== e.to);
const local = (edges: ReturnType<typeof buildSemanticEdges>) => edges.filter(e => e.local_only);

describe("opt-in cast-damage support projection", () => {
  it.each(["Fiery Inscription", "Firebrand Archer", "Kessig Flamebreather"])("excludes artificial mutual damage support: %s", name => {
    const input = cards(["Guttersnipe", name]);
    const baseline = buildSemanticEdges(input);
    expect(cross(baseline)).toEqual([
      { from: 1, to: 2, score: 1, reasons: [{ key: damage, weight: 1 }] },
      { from: 2, to: 1, score: 1, reasons: [{ key: damage, weight: 1 }] },
    ]);
    const result = buildSemanticEdges(input, projection);
    expect(cross(result)).toEqual([]);
    expect(local(result)).toEqual(local(baseline));
    expect(buildSemanticEdges(input, { excludeArtificialCastDamageSupport: false })).toEqual(baseline);
  });

  it("preserves the cast event without the artificial damage reason", () => {
    const input = cards(["Lightning Bolt", "Guttersnipe"]);
    const baseline = buildSemanticEdges(input);
    expect(cross(baseline)).toEqual([{ from: 1, to: 2, score: 2, reasons: [{ key: cast, weight: 1 }, { key: damage, weight: 1 }] }]);
    const result = buildSemanticEdges(input, projection);
    expect(cross(result)).toEqual([{ from: 1, to: 2, score: 1, reasons: [{ key: cast, weight: 1 }] }]);
    expect(local(result)).toEqual(local(baseline));
    expect(local(result)).toContainEqual({ from: 2, to: 2, score: 0, local_only: true, reasons: [{ key: cast, weight: 1 }, { key: damage, weight: 1 }] });
    expect(buildSemanticEdges(input, { ...projection, includeLocalOnly: false })).toEqual(cross(result));
  });

  it("excludes damage from a non-spell producer without affecting local evidence", () => {
    const input = cards(["Voldaren Epicure", "Guttersnipe"]);
    const baseline = buildSemanticEdges(input);
    expect(cross(baseline)).toEqual([{ from: 1, to: 2, score: 1, reasons: [{ key: damage, weight: 1 }] }]);
    expect(cross(buildSemanticEdges(input, projection))).toEqual([]);
    expect(local(buildSemanticEdges(input, projection))).toEqual(local(baseline));
  });

  it("preserves unrelated token-to-ETB edges and deterministic default behavior", () => {
    const input = cards(["Krenko, Mob Boss", "Impact Tremors", "Soul Warden"]);
    const baseline = buildSemanticEdges(input);
    expect(cross(baseline).length).toBeGreaterThan(0);
    expect(buildSemanticEdges(input, projection)).toEqual(baseline);
    expect(buildSemanticEdges(input, { excludeArtificialCastDamageSupport: false })).toEqual(baseline);
    expect(buildSemanticEdges(input)).toEqual(baseline);
  });
});
