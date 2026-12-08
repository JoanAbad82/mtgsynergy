import type { CardRecordMin } from "../cards/types";
import { classifyBlinkContext, isBlinkContext } from "../semantic/overlay/sem_blink_contextual_evidence_v1";
import { rankAdaptiveEtbRecovery } from "./adaptive_etb_recovery_e13";
import { normalizeCardSynergyCandidatePool } from "../card_synergy_explorer/candidate_normalization";
import { rankPreparedDeckContextCandidateRecords, type DeckContextTopKRankingRequest, type PreparedDeckContextCandidateRecord, type RankedDeckContextCardRecord } from "./external_card_candidate_ranking_v1";

const identity=(r:{name:string;oracle_id?:string})=>r.oracle_id?.trim()?"oracle:"+r.oracle_id.trim():"name:"+r.name.normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().trim();
const context=(r:CardRecordMin)=>({name:r.name,raw_oracle:r.oracle_text??undefined,type_line:r.type_line??undefined});
const seedContext=(r:DeckContextTopKRankingRequest)=>({name:r.seed.name,raw_oracle:r.seed.oracleText??r.seed.oracle_text??undefined,type_line:r.seed.typeLine??r.seed.type_line??undefined});
const cost=(r:CardRecordMin)=>typeof r.cmc==="number"&&Number.isFinite(r.cmc)&&r.cmc>0?r.cmc:Infinity;
const complexity=(r:CardRecordMin)=>(r.oracle_text??"").replace(/\([^()]*\)/g," ").replace(/"[^"]*"/g," ").trim().length;
const compatible=(a:ReturnType<typeof seedContext>,r:CardRecordMin)=>classifyBlinkContext(a,context(r))!=="none"||classifyBlinkContext(context(r),a)!=="none";

/** Complement E13 only for explicit blink-context seeds. Replace only tail
 * entries lacking the supported contextual evidence; preserve the effective
 * normalized head, domain filters, per-anchor limits and historical fallback. */
export function rankBlinkRecovery(requests: readonly DeckContextTopKRankingRequest[], records: readonly PreparedDeckContextCandidateRecord[], reserve=8):ReadonlyMap<string,readonly RankedDeckContextCardRecord[]>{
 const baseline=rankAdaptiveEtbRecovery(requests,records,{reserve:8,priority:"simple"}),out=new Map(baseline);
 if(!requests.length||requests.some(r=>r.limit!==48))return out;
 const demands=requests.map(req=>({req,ctx:seedContext(req)})).filter(x=>isBlinkContext(x.ctx));
 if(!demands.length)return out;
 const seeds=new Set(requests.map(r=>identity({name:r.seed.name,oracle_id:r.seed.oracleId??r.seed.oracle_id})));
 const heads=new Map<string,RankedDeckContextCardRecord[]>(),pool=new Set<string>();
 for(const req of requests){
  const old=baseline.get(req.key)??[],byName=new Map(old.map(x=>[x.record.name,x]));
  const normalized=normalizeCardSynergyCandidatePool({candidatePool:old.map(x=>({name:x.record.name,oracleId:x.record.oracle_id,typeLine:x.record.type_line??undefined,oracleText:x.record.oracle_text??undefined,cmc:x.record.cmc??undefined})),seedCards:[{name:req.seed.name,oracleId:req.seed.oracleId??req.seed.oracle_id}],maxCandidates:32}).normalizedCandidatePool;
  const head=normalized.map(x=>byName.get(x.name)!);heads.set(req.key,head);for(const r of head)pool.add(identity(r.record));
 }
 const all=(r:CardRecordMin)=>demands.filter(d=>compatible(d.ctx,r)).length;
 for(const {req,ctx} of demands){
  const old=baseline.get(req.key)??[],head=heads.get(req.key)??[];
  const eligible=records.filter(p=>(!req.recordFilter||req.recordFilter(p.record))&&(!req.preparedRecordFilter||req.preparedRecordFilter(p))&&!seeds.has(identity(p.record))&&!pool.has(identity(p.record))&&compatible(ctx,p.record));
  const ranked=[...rankPreparedDeckContextCandidateRecords(req.seed,eligible)].sort((a,b)=>{
   const ac=cost(a.record),bc=cost(b.record);
   return all(b.record)-all(a.record)||(ac===bc?0:ac<bc?-1:1)||complexity(a.record)-complexity(b.record)||b.score-a.score||a.record.name.localeCompare(b.record.name);
  });
  const replaceable=head.filter(x=>!all(x.record)&&!seeds.has(identity(x.record)));
  const n=Math.min(reserve,replaceable.length,ranked.length);if(!n)continue;
  const exile=ranked.filter(x=>classifyBlinkContext(context(x.record),ctx)==="exile");
  const extra:RankedDeckContextCardRecord[]=exile.slice(0,Math.min(2,n));
  const used=new Set(extra.map(x=>identity(x.record)));
  for(const x of ranked){if(extra.length>=n)break;if(!used.has(identity(x.record))){extra.push(x);used.add(identity(x.record));}}
  const removed=new Set(replaceable.slice(-extra.length).map(x=>identity(x.record)));
  const combined=[...head.filter(x=>!removed.has(identity(x.record))),...extra];
  const combinedIds=new Set(combined.map(x=>identity(x.record)));
  for(const item of old){if(combined.length>=req.limit)break;if(!combinedIds.has(identity(item.record))){combined.push(item);combinedIds.add(identity(item.record));}}
  for(const item of extra)pool.add(identity(item.record));
  out.set(req.key,combined);
 }
 return out;
}

