import type { CardRecordMin } from "../cards/types";
import { prepareContextualSacrificeEvidence, classifyPreparedContextual } from "../semantic/overlay/sem_sacrifice_contextual_evidence_v1";
import { normalizeCardSynergyCandidatePool } from "../card_synergy_explorer/candidate_normalization";
import { rankBlinkRecovery } from "./blink_recovery_v1";
import { rankPreparedDeckContextCandidateRecords, type DeckContextTopKRankingRequest, type PreparedDeckContextCandidateRecord, type RankedDeckContextCardRecord } from "./external_card_candidate_ranking_v1";

const identity = (r:{name:string;oracle_id?:string}) => r.oracle_id?.trim() ? "oracle:"+r.oracle_id.trim() : "name:"+r.name.normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().trim();
const context = (r:CardRecordMin) => ({name:r.name, type_line:r.type_line??undefined, raw_oracle:r.oracle_text??undefined});
type CachedEvidence = { name: string; type: CardRecordMin["type_line"]; oracle: CardRecordMin["oracle_text"]; value: ReturnType<typeof prepareContextualSacrificeEvidence> };
const evidenceCache = new WeakMap<CardRecordMin, CachedEvidence>();
function cachedEvidence(r: CardRecordMin): CachedEvidence["value"] {
  const cached = evidenceCache.get(r);
  if (cached && cached.name === r.name && cached.type === r.type_line && cached.oracle === r.oracle_text) return cached.value;
  const value = prepareContextualSacrificeEvidence(context(r));
  evidenceCache.set(r, { name: r.name, type: r.type_line, oracle: r.oracle_text, value });
  return value;
}
export const __testing = { cachedEvidence };
const seedContext = (r:DeckContextTopKRankingRequest) => ({name:r.seed.name, type_line:r.seed.typeLine??r.seed.type_line??undefined, raw_oracle:r.seed.oracleText??r.seed.oracle_text??undefined});
const clean = (s?:string|null) => (s??"").replace(/"[^"]*"/g," ").replace(/\([^()]*\)/g," ").toLowerCase();
const demand = (s?:string|null) => /\bwhen(?:ever)? (?:you|a player|any player) (?:create or )?sacrifices? [^,.\n]+,/.test(clean(s));
const freeRepeatable = (r:CardRecordMin) => /(?:^|\n)\s*sacrifice (?:a|an|another) [^:\n,.]+:/i.test(clean(r.oracle_text));
const cost = (r:CardRecordMin) => typeof r.cmc==="number"&&Number.isFinite(r.cmc)&&r.cmc>0 ? r.cmc : Infinity;

/** Retrieval only: reuse the existing contextual evidence to find complementary
 * producers, without claiming an edge. Preserve legacy nonmatching queries,
 * domain eligibility, normalised per-anchor caps and the semantic evaluator. */
export function rankSacrificeRecoveryV2(requests: readonly DeckContextTopKRankingRequest[], records: readonly PreparedDeckContextCandidateRecord[]): ReadonlyMap<string,readonly RankedDeckContextCardRecord[]> {
  const baseline = rankBlinkRecovery(requests,records), output=new Map(baseline);
  if (!requests.length||requests.some(r=>r.limit!==48)) return output;
  const demands=requests.map(req=>({req,ctx:seedContext(req)})).filter(d=>demand(d.ctx.raw_oracle));
  if(!demands.length) return output;
  const seedIds=new Set(requests.map(r=>identity({name:r.seed.name,oracle_id:r.seed.oracleId??r.seed.oracle_id})));
  const heads=new Map<string,RankedDeckContextCardRecord[]>(), pool=new Set<string>();
  for(const req of requests){
    const old=baseline.get(req.key)??[], byName=new Map(old.map(x=>[x.record.name,x]));
    const normal=normalizeCardSynergyCandidatePool({candidatePool:old.map(x=>({name:x.record.name,oracleId:x.record.oracle_id,typeLine:x.record.type_line??undefined,oracleText:x.record.oracle_text??undefined,cmc:x.record.cmc??undefined})),seedCards:[{name:req.seed.name,oracleId:req.seed.oracleId??req.seed.oracle_id}],maxCandidates:32}).normalizedCandidatePool;
    const head=normal.map(x=>byName.get(x.name)!); heads.set(req.key,head);
    for(const x of head) pool.add(identity(x.record));
  }
  const preparedDemands=demands.map(d=>({key:d.req.key,evidence:prepareContextualSacrificeEvidence(d.ctx)}));
  const memo=new Map<CardRecordMin,Set<string>>();
  const matches=(r:CardRecordMin)=>{
    let hit=memo.get(r);if(hit)return hit;
    hit=new Set<string>();
    if(/\bsacrifices?\b/i.test(r.oracle_text??"")){
      const evidence=cachedEvidence(r);
      for(const d of preparedDemands) if(classifyPreparedContextual(evidence,d.evidence,"H01","unknown").state==="compatible")hit.add(d.key);
    }
    memo.set(r,hit);return hit;
  };
  let remaining=8;
  for(let i=0;i<demands.length;i++){
    const {req}=demands[i], old=baseline.get(req.key)??[],head=heads.get(req.key)??[];
    const eligible=records.filter(p=>(!req.recordFilter||req.recordFilter(p.record))&&(!req.preparedRecordFilter||req.preparedRecordFilter(p))&&!seedIds.has(identity(p.record))&&!pool.has(identity(p.record))&&matches(p.record).has(req.key));
    const ranked=[...rankPreparedDeckContextCandidateRecords(req.seed,eligible)].sort((a,b)=>{
      const ac=cost(a.record),bc=cost(b.record);
      return matches(b.record).size-matches(a.record).size||Number(freeRepeatable(b.record))-Number(freeRepeatable(a.record))||(ac===bc?0:ac<bc?-1:1)||clean(a.record.oracle_text).trim().length-clean(b.record.oracle_text).trim().length||b.score-a.score||a.record.name.localeCompare(b.record.name)||(a.record.oracle_id??"").localeCompare(b.record.oracle_id??"");
    });
    const replaceable=head.filter(x=>matches(x.record).size===0&&!seedIds.has(identity(x.record)));
    const n=Math.min(Math.ceil(remaining/(demands.length-i)),replaceable.length,ranked.length);
    if(!n)continue;
    const extra=ranked.slice(0,n),removed=new Set(replaceable.slice(-n).map(x=>identity(x.record)));
    const combined=[...head.filter(x=>!removed.has(identity(x.record))),...extra],used=new Set(combined.map(x=>identity(x.record)));
    for(const x of old){if(combined.length>=req.limit)break;if(!used.has(identity(x.record))){combined.push(x);used.add(identity(x.record));}}
    for(const x of extra)pool.add(identity(x.record));
    remaining-=n;output.set(req.key,combined);
  }
  return output;
}
