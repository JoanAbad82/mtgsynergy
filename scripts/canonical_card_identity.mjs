// Build-time only. All indexes project the same exact-name source object.
import { createHash } from "node:crypto";
export const FORMATS = ["standard", "pioneer", "modern", "legacy", "vintage", "pauper", "commander"];
export const normalizeName = name => name.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
export function isExcludedCard(card) {
  const layout = String(card?.layout ?? "");
  return layout.includes("token") || layout.includes("emblem") ||
    card?.set_type === "token" || String(card?.type_line ?? "").includes("Token");
}
const represented = card => FORMATS.some(f =>
  ["legal", "banned", "restricted"].includes(card.legalities?.[f]));
// Repeated printings are interchangeable only if identity AND projected fields agree.
const signature = card => JSON.stringify([
  card.name, card.oracle_id, card.layout, card.type_line, card.oracle_text,
  card.cmc, card.keywords, card.mana_cost, card.color_identity, card.produced_mana,
  card.card_faces?.map(f => [f.type_line, f.oracle_text, f.keywords, f.mana_cost]),
  FORMATS.map(f => card.legalities?.[f])
]);
export function reconcileCanonicalCards(rows) {
  const groups = new Map();
  for (const card of rows) {
    if (typeof card?.name !== "string" || !normalizeName(card.name) || isExcludedCard(card)) continue;
    const key = normalizeName(card.name);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(card);
  }
  const selected = new Map(), ambiguous = [], collisions = [];
  for (const [key, group] of groups) {
    const choices = group.length === 1 ? group :
      group.filter(represented).length ? group.filter(represented) : group;
    const sameIdentity = choices.length === 1 ||
      (choices[0].oracle_id && choices.every(c => signature(c) === signature(choices[0])));
    if (sameIdentity) selected.set(key, choices[0]);
    else ambiguous.push(key);
    if (group.length > 1) collisions.push({
      key, selected: sameIdentity ? choices[0].oracle_id ?? null : null,
      candidates: group.map(c => c.oracle_id ?? null).sort()
    });
  }
  const sorted = [...selected].sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0);
  const digest = createHash("sha256").update(JSON.stringify(
    sorted.map(([key,c]) => [key,c.name,c.oracle_id ?? null])
  )).digest("hex");
  return { selected: new Map(sorted), ambiguous: ambiguous.sort(), collisions, digest };
}
export function assertCanonicalProjection(canonical, manifest, selection, sourceHash, sourceUpdatedAt) {
  const keys = Object.keys(canonical.by_name_norm);
  if (keys.length !== selection.selected.size ||
      keys.some(key => canonical.by_name_norm[key] !== selection.selected.get(key)?.name)) {
    throw Error("Canonical Oracle identity mismatch; regenerate Oracle index first");
  }
  if (manifest.identity_sha256 !== selection.digest ||
      manifest.source_sha256_compressed !== sourceHash ||
      manifest.bulk_updated_at !== sourceUpdatedAt) {
    throw Error("Canonical source/identity mismatch; regenerate Oracle index first");
  }
}
