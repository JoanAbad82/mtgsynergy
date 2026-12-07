// Build-time regulatory correction, scoped to the exact T01 source snapshot.
// Source: Wizards Banned and Restricted Announcement, effective 2026-11-30.
// A later Scryfall snapshot must be independently assessed; do not override it.
export const SOURCE_SHA256 = "b1b3075ac18ef7bd9dbb404117fdd25ce1bb4e5ab5cd37f231087a4f5a403504";
export const DELTA = {
  source: "https://magic.wizards.com/en/news/announcements/banned-and-restricted-november-30-2026",
  effective_date: "2026-11-30",
  base_source_sha256: SOURCE_SHA256,
  changes: [
  [
    "monstrous rage",
    "pioneer",
    "legal",
    "banned"
  ],
  [
    "wildgrowth walker",
    "pioneer",
    "legal",
    "banned"
  ],
  [
    "badgermole cub",
    "pioneer",
    "legal",
    "banned"
  ],
  [
    "academic dispute",
    "pioneer",
    "legal",
    "banned"
  ],
  [
    "amalia benavides aguirre",
    "pioneer",
    "banned",
    "legal"
  ],
  [
    "basking broodscale",
    "modern",
    "legal",
    "banned"
  ],
  [
    "malevolent rumble",
    "modern",
    "legal",
    "banned"
  ]
]
};
export function applyRegulatoryDelta(byNameNorm, sourceHash) {
  if (sourceHash !== SOURCE_SHA256) return null;
  // Validate all preconditions before changing any cell.
  for (const [name, format, before] of DELTA.changes) {
    if (!Object.hasOwn(byNameNorm, name) || byNameNorm[name]?.[format] !== before) {
      throw Error("Regulatory delta baseline mismatch: " + name + " / " + format);
    }
  }
  for (const [name, format, , after] of DELTA.changes) byNameNorm[name][format] = after;
  return DELTA;
}
