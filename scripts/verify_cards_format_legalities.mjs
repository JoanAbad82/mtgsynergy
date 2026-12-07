import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { HISTORIC_CERTIFICATION } from "./historic_legality_certification_20261207.mjs";
const root = "public/data/";
const bytes = readFileSync(root + "cards_format_legalities.json.gz");
const manifest = JSON.parse(readFileSync(root + "cards_format_legalities.manifest.json", "utf8"));
const sha = createHash("sha256").update(bytes).digest("hex");
if (sha !== manifest.sha256_gz) throw Error("Legality manifest SHA256 mismatch");
const payload = JSON.parse(gunzipSync(bytes).toString("utf8"));
if (payload.schema_version !== "cards-format-legalities-v1" ||
    manifest.schema_version !== payload.schema_version ||
    payload.source_updated_at !== manifest.source_updated_at ||
    payload.provider !== "Scryfall") throw Error("Legality metadata mismatch");
if (manifest.matched_names < 25000 ||
    Object.keys(payload.by_name_norm ?? {}).length < 25000 ||
    manifest.matched_names !== Object.keys(payload.by_name_norm).length) {
  throw Error("Legality mapping incomplete");
}
if (!Array.isArray(payload.formats) || !payload.formats.includes("modern") ||
    !payload.formats.includes("pauper")) throw Error("Missing formats");
const testCases = [
  ["guttersnipe", "pauper", "legal"],
  ["firebrand archer", "pauper", "legal"],
  ["circle of power", "pauper", "not_legal"],
  ["invasion of karsus // refraction elemental", "modern", "legal"]
];
for (const [name, format, status] of testCases) {
  if (payload.by_name_norm[name]?.[format] !== status) {
    throw Error("Known Scryfall legality fixture drift for " + name);
  }
}
for (const row of Object.values(payload.by_name_norm)) {
  for (const [key, value] of Object.entries(row)) {
    if (!payload.formats.includes(key) ||
        !["legal","not_legal","banned","restricted"].includes(value)) {
      throw Error("Unknown status or format in legalities artifact");
    }
  }
}
if (payload.formats.includes("historic")) {
  const cert = HISTORIC_CERTIFICATION;
  if (JSON.stringify(payload.historic_certification) !== JSON.stringify(cert) ||
      JSON.stringify(manifest.historic_certification) !== JSON.stringify(cert) ||
      manifest.source_sha256_compressed !== cert.base_source_sha256 ||
      manifest.identity_sha256 !== cert.identity_sha256 ||
      payload.source_updated_at !== cert.source_updated_at ||
      JSON.stringify(payload.formats) !== JSON.stringify(manifest.formats)) {
    throw Error("Historic certification metadata mismatch");
  }
  const counts = { legal: 0, banned: 0, not_legal: 0, unknown: 0 };
  const banned = [], unknown = [];
  for (const [key, row] of Object.entries(payload.by_name_norm)) {
    const status = row.historic ?? "unknown";
    if (!Object.hasOwn(counts, status)) throw Error("Uncertified Historic status");
    counts[status]++;
    if (status === "banned") banned.push(key);
    if (status === "unknown") unknown.push(key);
  }
  if (counts.legal !== 16358 || counts.banned !== 84 || counts.not_legal !== 21748 ||
      counts.unknown !== 1 || JSON.stringify(banned.sort()) !== JSON.stringify(cert.confirmed_bans) ||
      JSON.stringify(unknown.sort()) !== JSON.stringify(cert.unverified_names)) {
    throw Error("Historic certification distribution mismatch");
  }
} else if (payload.historic_certification || manifest.historic_certification) {
  throw Error("Historic certification without Historic projection");
}
console.log("CARDS_FORMAT_LEGALITIES_VERIFY=PASS " + JSON.stringify({
  rows: Object.keys(payload.by_name_norm).length,
  sha256: sha, source_updated_at: payload.source_updated_at,
}));
