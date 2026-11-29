import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createGunzip, gzipSync, gunzipSync } from "node:zlib";
import { Readable } from "node:stream";
import { createInterface } from "node:readline";

const DATA = "public/data/";
const HEADERS = {Accept: "application/json", "User-Agent": "MTGSynergy/0.1 (local mana audit)"};
import { reconcileCanonicalCards, assertCanonicalProjection } from "./canonical_card_identity.mjs";
const oracleManifest = JSON.parse(await readFile(DATA + "cards_index.manifest.json", "utf8"));
const legality = JSON.parse(await readFile(DATA + "cards_format_legalities.manifest.json", "utf8"));
const index = JSON.parse(gunzipSync(await readFile(DATA + "cards_index.json.gz")).toString("utf8"));
const api = await fetch("https://api.scryfall.com/bulk-data", {headers: HEADERS});
if (!api.ok) throw Error("Scryfall catalog unavailable");
const info = (await api.json()).data.find(x => x.type === "oracle_cards");
if (info?.updated_at !== legality.source_updated_at) {
  throw Error("Scryfall mana and legality snapshots from different revisions; rebuild legality snapshot before running this script.");
}
if (!info?.jsonl_download_uri?.startsWith("https://data.scryfall.io/")) throw Error("Unexpected source URI");
const response = await fetch(info.jsonl_download_uri, {headers: HEADERS});
if (!response.ok || !response.body) throw Error("Failed to download Scryfall bulk");
const shaSource = createHash("sha256");
const body = Readable.fromWeb(response.body);
body.on("data", part => shaSource.update(part));
const lines = createInterface({input: body.pipe(createGunzip()),crlfDelay: Infinity});
const rows = [];
for await (const line of lines) {
  if (line.trim()) rows.push(JSON.parse(line));
}
const sourceHash = shaSource.digest("hex");
const selection = reconcileCanonicalCards(rows);
assertCanonicalProjection(index, oracleManifest, selection, sourceHash, info.updated_at);
if (legality.identity_sha256 !== selection.digest || legality.source_sha256_compressed !== sourceHash) {
  throw Error("Legality source/identity mismatch; regenerate legality index first");
}
const sourceRows = rows.length;
const byName = Object.create(null);
const projectMana = (c) => {
  const face = c.card_faces?.[0] ?? {};
  const rawCost = typeof c.mana_cost === "string" && c.mana_cost.trim()
    ? c.mana_cost : typeof face.mana_cost === "string" ? face.mana_cost : null;
  const text = typeof c.oracle_text === "string" ? c.oracle_text : String(face.oracle_text ?? "");
  const t = String(c.type_line ?? face.type_line ?? "");
  return {
    type: /(?:^|\s|\u2014|\/)Land(?:$|\s)/.test(t) ? "land" : "nonland",
    mana_cost: rawCost,
    identity: (Array.isArray(c.color_identity) ? c.color_identity : [])
      .filter(x => ["W","U","B","R","G"].includes(x)).sort(),
    produced: (Array.isArray(c.produced_mana) ? c.produced_mana : [])
      .filter(x => ["W","U","B","R","G"].includes(x)).sort(),
    conditional: /spend this mana only|chosen (?:type|color)|choose a color|devotion to|for each |if you control|only to cast|of any color among|mana of any one color among/i.test(text),
    complex_cast: ["split","adventure","modal_dfc","prototype"].includes(String(c.layout ?? ""))
  };
};
for (const [key, card] of selection.selected) byName[key] = projectMana(card);

if (sourceRows < 30000 || Object.keys(byName).length < 30000) throw Error("Unexpected mana snapshot coverage");
const sorted = Object.fromEntries(Object.entries(byName).sort(([a], [b]) => a.localeCompare(b, "en")));
const payload = {
  schema_version: "cards-mana-signals-v1",
  provider: "Scryfall",
  source_updated_at: info.updated_at,
  by_name_norm: sorted
};
const gzip = gzipSync(Buffer.from(JSON.stringify(payload)), {level: 9,mtime: 0});
const hash = createHash("sha256").update(gzip).digest("hex");
await writeFile(DATA + "cards_mana_signals.json.gz", gzip);
await writeFile(DATA + "cards_mana_signals.manifest.json",JSON.stringify({
  schema_version: payload.schema_version,
  source: "Scryfall Oracle Cards",
  source_updated_at: info.updated_at,
  oracle_bulk_uri: info.jsonl_download_uri,
  sha256_source_compressed: sourceHash,
  identity_sha256: selection.digest,
  sha256_gz: hash,
  records: Object.keys(sorted).length,
  unresolved: Object.values(sorted).filter(x => !x).length,
  source_rows: sourceRows
},null,2)+"\n");
console.log("MANA_INDEX_CREATED "+JSON.stringify({rows:Object.keys(sorted).length,bytes:gzip.length,unresolved:Object.values(sorted).filter(x=>!x).length,hash}));
