import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createGunzip, gzipSync, gunzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";

const DATA = "public/data";
import { FORMATS, reconcileCanonicalCards, assertCanonicalProjection } from "./canonical_card_identity.mjs";
import { applyRegulatoryDelta } from "./regulatory_legality_delta_20261130.mjs";
import { certifyHistoricProjection } from "./historic_legality_certification_20261207.mjs";
const HEADERS = { Accept: "application/json", "User-Agent": "MTGSynergy/0.1 (local static legality builder)" };
const oracleManifest = JSON.parse(await readFile(DATA + "/cards_index.manifest.json", "utf8"));
const canonical = JSON.parse(gunzipSync(await readFile(DATA + "/cards_index.json.gz")).toString("utf8"));
const knownNames = new Set(Object.keys(canonical.by_name_norm));
if (knownNames.size < 30000) throw Error("Unexpected small source cards index");

const bulkResponse = await fetch("https://api.scryfall.com/bulk-data", { headers: HEADERS });
if (!bulkResponse.ok) throw Error("Scryfall bulk catalog HTTP " + bulkResponse.status);
const bulk = (await bulkResponse.json()).data.find(row => row.type === "oracle_cards");
if (!bulk || !bulk.jsonl_download_uri || !bulk.updated_at) throw Error("Missing Oracle Cards JSONL gzip source metadata");
if (!bulk.jsonl_download_uri.startsWith("https://data.scryfall.io/")) throw Error("Invalid trusted Scryfall bulk URI");

const response = await fetch(bulk.jsonl_download_uri, { headers: HEADERS });
if (!response.ok || !response.body) throw Error("Scryfall Oracle Cards download HTTP " + response.status);
const hashSource = createHash("sha256");
const stream = Readable.fromWeb(response.body);
stream.on("data", chunk => hashSource.update(chunk));
const textLines = createInterface({ input: stream.pipe(createGunzip()), crlfDelay: Infinity });
const rows = [];
for await (const line of textLines) {
  if (line.trim()) rows.push(JSON.parse(line));
}
const sourceHash = hashSource.digest("hex");
const selection = reconcileCanonicalCards(rows);
assertCanonicalProjection(canonical, oracleManifest, selection, sourceHash, bulk.updated_at);
const byNameNorm = Object.create(null);
for (const [key, card] of selection.selected) {
  const statuses = {};
  for (const f of FORMATS) {
    const status = card.legalities?.[f];
    if (["legal", "not_legal", "banned", "restricted"].includes(status)) statuses[f] = status;
  }
  byNameNorm[key] = statuses;
}
const regulatoryDelta = applyRegulatoryDelta(byNameNorm, sourceHash);
const historicCertification = certifyHistoricProjection(byNameNorm, selection, sourceHash, bulk.updated_at);
const projectedFormats = historicCertification ? [...FORMATS, "historic"] : FORMATS;
const read = rows.length;
const mapped = Object.keys(byNameNorm).length;
if (read < 25000 || mapped < 25000) throw Error("Scryfall bulk mismatch read=" + read + " mapped=" + mapped);
const payload = {
  schema_version: "cards-format-legalities-v1",
  provider: "Scryfall",
  source_updated_at: bulk.updated_at,
  formats: projectedFormats,
  ...(regulatoryDelta ? { regulatory_delta: regulatoryDelta } : {}),
 ...(historicCertification ? { historic_certification: historicCertification } : {}),
  by_name_norm: Object.fromEntries(Object.entries(byNameNorm).sort(([a],[b]) => a.localeCompare(b, "en")))
};
const gz = gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9, mtime: 0 });
const sha = createHash("sha256").update(gz).digest("hex");
await writeFile(DATA + "/cards_format_legalities.json.gz", gz);
const manifest = {
 schema_version: payload.schema_version,
 source: "scryfall",
 source_type: bulk.type,
 source_updated_at: bulk.updated_at,
 bulk_download_uri: bulk.jsonl_download_uri,
 source_sha256_compressed: sourceHash,
 identity_sha256: selection.digest,
 canonical_cards_index_schema: canonical.schema_version,
 canonical_cards_index_records: knownNames.size,
 read_oracle_records: read,
 matched_names: mapped,
 formats: projectedFormats,
 ...(regulatoryDelta ? { regulatory_delta: regulatoryDelta } : {}),
 ...(historicCertification ? { historic_certification: historicCertification } : {}),
 sha256_gz: sha
};
await writeFile(DATA + "/cards_format_legalities.manifest.json", JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log("FORMAT_LEGALITY_INDEX_CREATED " + JSON.stringify({read, mapped, bytes:gz.length, sha, updated:bulk.updated_at}));
