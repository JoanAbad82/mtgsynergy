import type { CardRecordMin } from "../cards/types";
import {
  rankPreparedDeckContextCandidateRecordsForSeedsTopK,
  rankPreparedDeckContextCandidateRecords,
  type DeckContextTopKRankingRequest,
  type PreparedDeckContextCandidateRecord,
  type RankedDeckContextCardRecord,
} from "./external_card_candidate_ranking_v1";

const typed = (record: CardRecordMin) =>
  /^(?:(?:basic|legendary|snow|world|ongoing|kindred|tribal)\s+)*(?:instant|sorcery)$/i.test((record.type_line ?? "").trim());
const clean = (text?: string | null) => (text ?? "").replace(/\([^)]*\)/g, " ").replace(/"[^"]*"/g, " ").toLowerCase();
const identity = (record: { name: string; oracle_id?: string }) =>
  record.oracle_id?.trim() ? "oracle:" + record.oracle_id.trim() : "name:" + record.name.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
const cost = (record: CardRecordMin) => typeof record.cmc === "number" && Number.isFinite(record.cmc) && record.cmc > 0 ? record.cmc : Infinity;
const family = (prepared: PreparedDeckContextCandidateRecord) => {
  const f = prepared.features;
  return f.drawPayoff ? "draw" : f.damagePayoff ? "damage" : f.creatureTokenProducer ? "token" : "other";
};

/** C01 finalist C04: preserve 24 legacy slots, reserve eight for complementary
 * spells, and leave ETB allocation unchanged. Domain and format eligibility
 * are applied by the caller before either retrieval lane. */
export function rankDirectionalRecoveryC04(
  requests: readonly DeckContextTopKRankingRequest[],
  records: readonly PreparedDeckContextCandidateRecord[],
): ReadonlyMap<string, readonly RankedDeckContextCardRecord[]> {
  const legacy = rankPreparedDeckContextCandidateRecordsForSeedsTopK(requests, records);
  const output = new Map(legacy);
  for (const req of requests) {
    const text = clean(req.seed.oracleText ?? req.seed.oracle_text);
    const cast = /\bwhenever you cast(?: or copy)? (?:an instant or sorcery|a noncreature) spell\b/.test(text);
    const etb = /\bwhenever (?:a|another) creature (?:you control )?enters(?: the battlefield)?\b/.test(text);
    if (!cast || etb || req.limit !== 48) continue;
    const old = legacy.get(req.key) ?? [];
    const prefix = old.slice(0, 24), used = new Set(prefix.map(x => identity(x.record)));
    const seedId = identity({name: req.seed.name, oracle_id: req.seed.oracleId ?? req.seed.oracle_id});
    const eligible = records.filter(p =>
      (!req.recordFilter || req.recordFilter(p.record)) &&
      (!req.preparedRecordFilter || req.preparedRecordFilter(p)) &&
      identity(p.record) !== seedId && !used.has(identity(p.record)) && typed(p.record));
    const prepared = new Map(eligible.map(p => [identity(p.record), p]));
    const ranked = rankPreparedDeckContextCandidateRecords(req.seed, eligible);
    const order = ["draw", "damage", "token", "other"] as const;
    const buckets = new Map<string, RankedDeckContextCardRecord[]>(order.map(key => [key, []]));
    for (const item of ranked) {
      const match = prepared.get(identity(item.record));
      if (match) buckets.get(family(match))!.push(item);
    }
    for (const list of buckets.values()) list.sort((a,b) =>
      (cost(a.record) === cost(b.record) ? 0 : cost(a.record) < cost(b.record) ? -1 : 1) ||
      clean(a.record.oracle_text).trim().length - clean(b.record.oracle_text).trim().length ||
      b.score - a.score || a.record.name.localeCompare(b.record.name) ||
      (a.record.oracle_id ?? "").localeCompare(b.record.oracle_id ?? ""));
    const extra: RankedDeckContextCardRecord[] = [];
    while (extra.length < 8) {
      let advanced = false;
      for (const key of order) {
        const list = buckets.get(key)!;
        while (list.length && used.has(identity(list[0].record))) list.shift();
        if (list.length && extra.length < 8) {
          const item = list.shift()!;
          used.add(identity(item.record)); extra.push(item); advanced = true;
        }
      }
      if (!advanced) break;
    }
    const combined = [...prefix, ...extra];
    for (const item of old) {
      if (combined.length >= req.limit) break;
      if (!used.has(identity(item.record))) { used.add(identity(item.record)); combined.push(item); }
    }
    output.set(req.key, combined);
  }
  return output;
}
