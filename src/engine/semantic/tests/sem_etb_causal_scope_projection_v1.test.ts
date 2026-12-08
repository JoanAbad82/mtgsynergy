import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ActionId, EventId } from "../contract";
import { normalizeOracleTextV1 } from "../normalize";
import * as edgeModule from "../overlay/sem_edges";
import { KeyKind, keyOf } from "../overlay/sem_profile";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";

const { buildSemanticEdges } = edgeModule;
const index = JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const etb = keyOf(KeyKind.EVENT, EventId.ENTERS_BATTLEFIELD);
const cast = keyOf(KeyKind.EVENT, EventId.CAST_SPELL);
const damage = keyOf(KeyKind.ACTION, ActionId.DEAL_DAMAGE);
const opt = { requireCompatibleEtbEvidence: true };
const damageOpt = { excludeArtificialCastDamageSupport: true };
const both = { ...opt, ...damageOpt };

function cards(names: string[]) {
  return names.map((name, i) => {
    const record = index[name];
    expect(record?.oracle_text).toBeTruthy();
    const oracle_text = normalizeOracleTextV1(record.oracle_text);
    const ir = parseSemanticIrV0({ name, oracle_text, type_line: record.type_line });
    ir.card_id = i + 1;
    return { card_id: i + 1, ir, oracle_text };
  });
}
type Edges = ReturnType<typeof buildSemanticEdges>;
const local = (edges: Edges) => edges.filter(e => e.local_only);
const has = (edges: Edges, key = etb) => edges.some(e => e.from === 1 && e.to === 2 && !e.local_only && e.reasons.some(r => r.key === key));
function withoutEtb(edges: Edges) {
  return edges.flatMap(e => {
    if (e.from !== 1 || e.to !== 2 || e.local_only) return [e];
    const reasons = e.reasons.filter(r => r.key !== etb);
    return reasons.length ? [{ ...e, reasons, score: reasons.reduce((sum, r) => sum + r.weight, 0) }] : [];
  });
}
const residual = [
  "Mysidian Elder",
  "Vivi's Persistence",
  "Fiery Inscription",
  "Your Favorite Missing Character",
  "Lindblum, Industrial Regency // Mage Siege",
  "The Marvelous Scientist",
  "Smaug, Wicked Worm",
  "Construction Arsonist",
  "Glaring Fleshraker",
  "Joyful Stormsculptor",
  "Conciliator's Duelist",
  "Rusko, Clockmaker",
  "Invasion of Karsus // Refraction Elemental",
  "Lurking Spinecrawler",
  "Treacherous Blessing",
  "Triumphant Getaway",
  "Unstable Amulet",
  "Invasion of Regatha // Disciples of the Inferno"
];
const valid = [
  [
    "Krenko, Mob Boss",
    "General Kreat, the Boltbringer"
  ],
  [
    "Krenko, Mob Boss",
    "Slash, Reptile Rampager"
  ],
  [
    "Krenko, Mob Boss",
    "Agate Instigator"
  ],
  [
    "Krenko, Mob Boss",
    "Corpse Knight"
  ],
  [
    "Krenko, Mob Boss",
    "Elas il-Kor, Sadistic Pilgrim"
  ],
  [
    "Krenko, Mob Boss",
    "Impact Tremors"
  ],
  [
    "Krenko, Mob Boss",
    "Molten Gatekeeper"
  ],
  [
    "Krenko, Mob Boss",
    "Purphoros, God of the Forge"
  ],
  [
    "Path of Annihilation",
    "Impact Tremors"
  ],
  [
    "Path of Annihilation",
    "Soul Warden"
  ],
  [
    "Circle of Power",
    "Impact Tremors"
  ],
  [
    "Circle of Power",
    "Soul Warden"
  ],
  [
    "Cornered by Black Mages",
    "Impact Tremors"
  ],
  [
    "Cornered by Black Mages",
    "Soul Warden"
  ],
  [
    "Extus, Oriq Overlord // Awaken the Blood Avatar",
    "Impact Tremors"
  ],
  [
    "Extus, Oriq Overlord // Awaken the Blood Avatar",
    "Soul Warden"
  ],
  [
    "Glaring Fleshraker",
    "Impact Tremors"
  ],
  [
    "Glaring Fleshraker",
    "Soul Warden"
  ],
  [
    "Joyful Stormsculptor",
    "Impact Tremors"
  ],
  [
    "Joyful Stormsculptor",
    "Soul Warden"
  ],
  [
    "Judith, Carnage Connoisseur",
    "Impact Tremors"
  ],
  [
    "Judith, Carnage Connoisseur",
    "Soul Warden"
  ],
  [
    "Kuja, Genome Sorcerer // Trance Kuja, Fate Defied",
    "Impact Tremors"
  ],
  [
    "Kuja, Genome Sorcerer // Trance Kuja, Fate Defied",
    "Soul Warden"
  ]
];
const negatives = [
  ["Young Pyromancer", "Blood Seeker"],
  ["Young Pyromancer", "The Great Henge"],
  ["Young Pyromancer", "Champion of the Parish"],
  ["Young Pyromancer", "Garruk's Uprising"],
  ["Young Pyromancer", "Saradoc, Master of Buckland"],
  ["Young Pyromancer", "Genesis Chamber"],
  ["Stern Lesson", "Soul Warden"],
] as const;
const positives = [
  ["Raise the Alarm", "Soul Warden"],
  ["Third Path Iconoclast", "Glaring Fleshraker"],
  ["Young Pyromancer", "Suture Priest"],
  ["Young Pyromancer", "Mentor of the Meek"],
  ["Join the Dance", "Champion of the Parish"],
] as const;

describe("opt-in cross-card ETB evidence projection", () => {
  it.each(residual)("removes B1 unsupported ETB: %s", (name: string) => {
    const input = cards(["Young Pyromancer", name]);
    const old = buildSemanticEdges(input, damageOpt);
    expect(has(old)).toBe(true);
    expect(buildSemanticEdges(input, both)).toEqual(withoutEtb(old));
    expect(buildSemanticEdges(input, { ...damageOpt, requireCompatibleEtbEvidence: false })).toEqual(old);
    expect(buildSemanticEdges(input, opt)).toEqual(withoutEtb(buildSemanticEdges(input)));
  });

  it.each(valid)("preserves adjudicated B1 ETB: %s -> %s", (source: string, receiver: string) => {
    const input = cards([source, receiver]);
    const old = buildSemanticEdges(input, damageOpt);
    expect(has(old)).toBe(true);
    const result = buildSemanticEdges(input, both);
    expect(result.find(e => e.from === 1 && e.to === 2 && e.reasons.some(r => r.key === etb))).toEqual(old.find(e => e.from === 1 && e.to === 2 && e.reasons.some(r => r.key === etb)));
    expect(local(result)).toEqual(local(old));
  });

  it.each(negatives)("excludes incompatible or unsupported evidence: %s -> %s", (source, receiver) => {
    const input = cards([source, receiver]);
    const old = buildSemanticEdges(input, damageOpt);
    expect(has(old)).toBe(true);
    expect(buildSemanticEdges(input, both)).toEqual(withoutEtb(old));
  });

  it.each(positives)("preserves bounded compatible evidence: %s -> %s", (source, receiver) => {
    const input = cards([source, receiver]);
    const old = buildSemanticEdges(input, damageOpt);
    expect(has(old)).toBe(true);
    const result = buildSemanticEdges(input, both);
    expect(has(result)).toBe(true);
    expect(local(result)).toEqual(local(old));
  });

  it("preserves CAST_SPELL when excluding ETB and does not change local bridges", () => {
    const input = cards(["Raise the Alarm", "Fiery Inscription"]);
    const old = buildSemanticEdges(input, damageOpt);
    expect(has(old)).toBe(true);
    expect(has(old, cast)).toBe(true);
    const result = buildSemanticEdges(input, both);
    expect(result).toEqual(withoutEtb(old));
    expect(has(result, cast)).toBe(true);
    expect(local(result)).toEqual(local(old));
    expect(buildSemanticEdges(input, { ...both, includeLocalOnly: false })).toEqual(result.filter(e => !e.local_only));
  });

  it("keeps the damage projection independent, including legitimate cast weight", () => {
    const input = cards(["Lightning Bolt", "Guttersnipe"]);
    const old = buildSemanticEdges(input);
    expect(has(old, damage)).toBe(true);
    expect(buildSemanticEdges(input, opt)).toEqual(old);
    const projected = buildSemanticEdges(input, damageOpt);
    expect(has(projected, cast)).toBe(true);
    expect(has(projected, damage)).toBe(false);
    expect(buildSemanticEdges(input, both)).toEqual(projected);
    expect(buildSemanticEdges(input, { requireCompatibleEtbEvidence: false })).toEqual(old);
  });

  it("abstains when Oracle evidence is missing, without changing historical behavior", () => {
    const input = cards(["Young Pyromancer", "Soul Warden"]);
    const missing = input.map((card, i) => i === 0 ? { ...card, oracle_text: "" } : card);
    const old = buildSemanticEdges(missing);
    expect(has(old)).toBe(true);
    expect(buildSemanticEdges(missing, opt)).toEqual(withoutEtb(old));
    expect(buildSemanticEdges(missing, { requireCompatibleEtbEvidence: false })).toEqual(old);
  });

  it("distinguishes known incompatible, compatible, and unsupported evidence", () => {
    const classify = Reflect.get(edgeModule, "classifyEtbCrossEvidence") as ((from: ReturnType<typeof cards>[number], to: ReturnType<typeof cards>[number]) => string) | undefined;
    expect(typeof classify).toBe("function");
    const cases = [
      ["Young Pyromancer", "Mysidian Elder", "incompatible"],
      ["Young Pyromancer", "Vivi's Persistence", "incompatible"],
      ["Young Pyromancer", "Fiery Inscription", "incompatible"],
      ["Young Pyromancer", "Glaring Fleshraker", "incompatible"],
      ["Young Pyromancer", "The Great Henge", "incompatible"],
      ["Young Pyromancer", "Blood Seeker", "incompatible"],
      ["Stern Lesson", "Soul Warden", "incompatible"],
      ["Young Pyromancer", "Champion of the Parish", "unknown"],
      ["Young Pyromancer", "Smaug, Wicked Worm", "unknown"],
      ["Third Path Iconoclast", "Glaring Fleshraker", "compatible"],
      ["Join the Dance", "Champion of the Parish", "compatible"],
      ["Young Pyromancer", "Suture Priest", "compatible"],
    ];
    for (const [source, receiver, expected] of cases) {
      const [from, to] = cards([source, receiver]);
      expect(classify!(from, to), source + " -> " + receiver).toBe(expected);
    }
    const [from, to] = cards(["Young Pyromancer", "Soul Warden"]);
    expect(classify!({ ...from, oracle_text: "" }, to)).toBe("unknown");
  });
});
