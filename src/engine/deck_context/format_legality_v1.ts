// @ts-ignore - Pako is already a runtime dependency; the baseline repository lacks its type package.
import pako from "pako";
import { resolveUniqueSnapshotNameKey } from "../cards/canonical_identity_v1";
import type { DeckContextCandidateScore } from "./types";

export const SUPPORTED_DECK_FORMATS = [
  "standard", "pioneer", "modern", "legacy", "vintage", "pauper", "historic",
] as const;
export type DeckLegalFormat = (typeof SUPPORTED_DECK_FORMATS)[number];

type ScryfallLegalStatus = "legal" | "not_legal" | "banned" | "restricted";
type LegalitySnapshot = {
  schema_version: string;
  provider: string;
  source_updated_at: string;
  formats: string[];
  historic_certification?: { schema_version: string; source_updated_at: string; unverified_names: string[] };
  by_name_norm: Record<string, Record<string, ScryfallLegalStatus>>;
};

export type LegalityCheckResult = {
  legal: DeckContextCandidateScore[];
  unknown: DeckContextCandidateScore[];
  excluded: number;
  restricted: number;
  sourceUpdatedAt: string | null;
  degraded: boolean;
  warning: string | null;
};

export const MAX_LEGALITY_SNAPSHOT_AGE_DAYS = 30;
export const LEGALITY_SNAPSHOT_PATH = "/data/cards_format_legalities.json.gz";
let sourcePromise: Promise<LegalitySnapshot> | null = null;


async function loadSnapshot(): Promise<LegalitySnapshot> {
  if (!sourcePromise) {
    sourcePromise = (async () => {
      const res = await fetch(LEGALITY_SNAPSHOT_PATH);
      if (!res.ok) throw Error("Legality index unavailable");
      const data = new Uint8Array(await res.arrayBuffer());
      const text = (data[0] === 0x1f && data[1] === 0x8b)
        ? pako.ungzip(data, { to: "string" })
        : new TextDecoder().decode(data);
      const parsed: unknown = JSON.parse(text);
      if (!parsed || typeof parsed !== "object") throw Error("Invalid legality index");
      const p = parsed as LegalitySnapshot;
      if (p.schema_version !== "cards-format-legalities-v1" ||
          p.provider !== "Scryfall" ||
          !Array.isArray(p.formats) || !p.by_name_norm ||
          typeof p.by_name_norm !== "object" ||
          typeof p.source_updated_at !== "string") {
        throw Error("Incompatible legality index");
      }
      return p;
    })().catch((e) => {
      sourcePromise = null; // failures do not persist; fail closed for this request
      throw e;
    });
  }
  return sourcePromise;
}

export function clearLegalityIndexCacheForTests(): void {
  sourcePromise = null;
}

type LegalityOptions = {
  fetchSnapshot?: () => Promise<LegalitySnapshot>;
  now?: Date;
};

async function validatedFormatSnapshot(format: DeckLegalFormat, options?: LegalityOptions) {
  const unavailable = (warning: string, sourceUpdatedAt: string | null = null) =>
    ({ snapshot: null, warning, sourceUpdatedAt } as const);
  if (!SUPPORTED_DECK_FORMATS.includes(format)) return unavailable("Formato no admitido.");
  let snapshot: LegalitySnapshot;
  try {
    snapshot = await (options?.fetchSnapshot ?? loadSnapshot)();
  } catch {
    return unavailable("No se pudo verificar la legalidad: ninguna candidata se considera validada.");
  }
  if (!snapshot.formats.includes(format)) {
    return unavailable("La instantánea no incluye el formato seleccionado.", snapshot.source_updated_at);
  }
  if (format === "historic") {
    const cert = snapshot.historic_certification;
    if (!cert || cert.schema_version !== "historic-certification-v1" ||
        cert.source_updated_at !== snapshot.source_updated_at ||
        !Array.isArray(cert.unverified_names) ||
        !cert.unverified_names.every(name => typeof name === "string")) {
      return unavailable("Histórico: instantánea sin certificación normativa.", snapshot.source_updated_at);
    }
  }
  const snapshotTime = Date.parse(snapshot.source_updated_at);
  const nowTime = (options?.now ?? new Date()).getTime();
  if (!Number.isFinite(snapshotTime) || snapshotTime > nowTime + 86_400_000 ||
      (nowTime - snapshotTime) > MAX_LEGALITY_SNAPSHOT_AGE_DAYS * 86_400_000) {
    return unavailable("Los datos de legalidad están caducados o no tienen fecha fiable.", snapshot.source_updated_at);
  }
  return { snapshot, warning: null, sourceUpdatedAt: snapshot.source_updated_at } as const;
}

function statusForName(snapshot: LegalitySnapshot, name: string, format: DeckLegalFormat) {
  const key = resolveUniqueSnapshotNameKey(snapshot.by_name_norm, name);
  if (key === null || (format === "historic" && snapshot.historic_certification?.unverified_names.includes(key))) return undefined;
  return snapshot.by_name_norm[key]?.[format];
}

/** Pre-ranking eligibility; unavailable, stale, ambiguous and restricted are never legal. */
export async function getFormatLegalPredicate(
  format: DeckLegalFormat, options?: LegalityOptions,
): Promise<(name: string) => boolean> {
  const validated = await validatedFormatSnapshot(format, options);
  const snapshot = validated.snapshot;
  return snapshot ? (name) => statusForName(snapshot, name, format) === "legal" : () => false;
}

/** Evidence of conventional deck domain, not legality in any selected format. */
export function classifyCandidateDomainC04(
  record: { type_line?: string | null },
  statuses: Readonly<Record<string, string>> | undefined,
): "compatible" | "incompatible" | "unknown" {
  if (!record.type_line?.trim()) return "unknown";
  const ordinary = record.type_line.split(/\s*\/\/\s*/).every(face => {
    const main = face.split(/\s+[\u2014\u2013-]\s+/, 1)[0].trim();
    return !/\b(?:Token|Emblem|Plane|Phenomenon|Scheme|Vanguard|Conspiracy|Dungeon|Attraction|Contraption)\b/i.test(main) &&
      /\b(?:Artifact|Battle|Creature|Enchantment|Instant|Land|Planeswalker|Sorcery)\b/i.test(main);
  });
  if (!ordinary) return "incompatible";
  return statuses && Object.values(statuses).some(status => ["legal", "restricted", "banned"].includes(status))
    ? "compatible" : "unknown";
}

/** Reuse the validated snapshot loader. A failed source rejects the opt-in request;
 * no silent legacy fallback and no claim of current format legality. */
export async function getCandidateDomainPredicateC04(): Promise<(record: { name: string; type_line?: string | null }) => boolean> {
  const snapshot = await loadSnapshot();
  return record => {
    const key = record.name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
    return classifyCandidateDomainC04(record, snapshot.by_name_norm[key]) === "compatible";
  };
}
export async function selectFormatLegalCandidates(
  ranked: readonly DeckContextCandidateScore[],
  format: DeckLegalFormat,
  options?: LegalityOptions,
): Promise<LegalityCheckResult> {
  const unknownResult = (message: string, sourceUpdatedAt: string | null = null): LegalityCheckResult => ({
    legal: [], unknown: [...ranked], excluded: 0, restricted: 0,
    sourceUpdatedAt, degraded: true, warning: message,
  });
  const validated = await validatedFormatSnapshot(format, options);
  if (!validated.snapshot) return unknownResult(validated.warning, validated.sourceUpdatedAt);
  const snapshot = validated.snapshot;
  const legal: DeckContextCandidateScore[] = [];
  const unknown: DeckContextCandidateScore[] = [];
  let excluded = 0;
  let restricted = 0;
  for (const row of ranked) {
    const status = statusForName(snapshot, row.candidate.card.name, format);
    if (status === "legal") legal.push(row);
    else if (status === "not_legal" || status === "banned") excluded++;
    else {
      unknown.push(row);
      if (status === "restricted") restricted++;
    }
  }
  return {
    legal, unknown, excluded, restricted,
    sourceUpdatedAt: snapshot.source_updated_at,
    degraded: unknown.length > 0,
    warning: unknown.length > 0
      ? "Algunas candidatas carecen de legalidad confirmada o tienen restricciones; no se recomiendan."
      : null,
  };
}
