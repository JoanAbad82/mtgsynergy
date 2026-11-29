import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { reconcileCanonicalCards } from "./canonical_card_identity.mjs";

const BULK_LIST_URL = "https://api.scryfall.com/bulk-data";
const OUT_DIR = path.join("public", "data");
const OUT_GZ = path.join(OUT_DIR, "cards_index.json.gz");
const OUT_MANIFEST = path.join(OUT_DIR, "cards_index.manifest.json");

const HEADERS = {
  Accept: "application/json",
  "User-Agent": "MTGSynergy/0.1 (contact: JoanAbad)",
};

async function fetchJson(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) {
    throw new Error(`Fetch failed ${res.status} for ${url}`);
  }
  return res.json();
}

function pickBulkItem(bulkList) {
  const items = Array.isArray(bulkList?.data) ? bulkList.data : [];
  const oracle = items.find((item) => item.type === "oracle_cards");
  if (oracle) return oracle;
  const fallback = items.find((item) => item.type === "default_cards");
  if (fallback) return fallback;
  throw new Error("No oracle_cards or default_cards bulk found.");
}

function buildOracleText(card) {
  if (Array.isArray(card?.card_faces) && card.card_faces.length > 0) {
    const parts = card.card_faces
      .map((face) => face.oracle_text)
      .filter((text) => typeof text === "string" && text.trim().length > 0);
    return parts.length > 0 ? parts.join("\n//\n") : null;
  }
  return typeof card?.oracle_text === "string" ? card.oracle_text : null;
}

function buildTypeLine(card) {
  if (Array.isArray(card?.card_faces) && card.card_faces.length > 0) {
    const parts = card.card_faces
      .map((face) => face.type_line)
      .filter((text) => typeof text === "string" && text.trim().length > 0);
    return parts.length > 0 ? parts.join("\n//\n") : null;
  }
  return typeof card?.type_line === "string" ? card.type_line : null;
}

function normalizeKeywordList(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  const keywords = [];
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const normalized = item.trim();
    if (normalized.length === 0) {
      continue;
    }
    keywords.push(normalized);
  }
  return keywords;
}

function buildKeywords(card) {
  const merged = [];
  const seen = new Set();

  const append = (value) => {
    for (const keyword of normalizeKeywordList(value)) {
      const dedupeKey = keyword.toLowerCase();
      if (seen.has(dedupeKey)) {
        continue;
      }
      seen.add(dedupeKey);
      merged.push(keyword);
    }
  };

  append(card?.keywords);
  if (Array.isArray(card?.card_faces)) {
    for (const face of card.card_faces) {
      append(face?.keywords);
    }
  }

  return merged.length > 0 ? merged : null;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const bulkList = await fetchJson(BULK_LIST_URL);
  const bulkItem = pickBulkItem(bulkList);

  const downloadUri = bulkItem?.jsonl_download_uri ?? bulkItem?.download_uri;
  if (!downloadUri) {
    throw new Error("Bulk item missing download URI.");
  }

  let sourceSha256;
  let bulk;
  if (bulkItem.jsonl_download_uri) {
    const response = await fetch(downloadUri, { headers: HEADERS });
    if (!response.ok) {
      throw new Error(`Fetch failed ${response.status} for ${downloadUri}`);
    }
    const compressed = Buffer.from(await response.arrayBuffer());
    sourceSha256 = createHash("sha256").update(compressed).digest("hex");
    bulk = gunzipSync(compressed).toString("utf8").split(/\r?\n/)
      .filter(line => line.trim()).map(line => JSON.parse(line));
  } else {
    bulk = await fetchJson(downloadUri);
  }
  if (!Array.isArray(bulk)) {
    throw new Error("Bulk cards payload is not an array.");
  }

  const byName = {};
  const byNameNorm = {};

  const selection = reconcileCanonicalCards(bulk);
  for (const [nameNorm, card] of selection.selected) {
    const name = card.name;
    const keywords = buildKeywords(card);

    byName[name] = {
      type_line: buildTypeLine(card),
      oracle_text: buildOracleText(card),
      cmc: typeof card.cmc === "number" ? card.cmc : null,
      ...(keywords ? { keywords } : {}),
    };
    byNameNorm[nameNorm] = name;
  }

  const payload = {
    schema_version: "cardrecordmin-v1",
    by_name: byName,
    by_name_norm: byNameNorm,
  };

  const json = JSON.stringify(payload);
  const gz = gzipSync(Buffer.from(json, "utf8"));
  const sha256 = createHash("sha256").update(gz).digest("hex");

  await writeFile(OUT_GZ, gz);

  const manifest = {
    source: "scryfall",
    bulk_type: bulkItem.type,
    bulk_download_uri: downloadUri,
    ...(sourceSha256 ? { source_sha256_compressed: sourceSha256 } : {}),
    bulk_updated_at: bulkItem.updated_at ?? null,
    generated_at: new Date().toISOString(),
    record_count: Object.keys(byName).length,
    identity_sha256: selection.digest,
    ambiguous_name_count: selection.ambiguous.length,
    sha256_gz: sha256,
    schema_version: "cardrecordmin-v1",
  };

  await writeFile(OUT_MANIFEST, JSON.stringify(manifest, null, 2));

  console.log(
    `Cards index generated. records=${manifest.record_count} sha256=${sha256}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
