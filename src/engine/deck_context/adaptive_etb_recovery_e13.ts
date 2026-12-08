import type { CardRecordMin } from "../cards/types";
import { normalizeOracleTextV1 } from "../semantic/normalize";
import { rankDirectionalRecoveryC04 } from "./directional_recovery_c04";
import { normalizeCardSynergyCandidatePool } from "../card_synergy_explorer/candidate_normalization";
import { rankPreparedDeckContextCandidateRecords, type DeckContextTopKRankingRequest, type PreparedDeckContextCandidateRecord, type RankedDeckContextCardRecord } from "./external_card_candidate_ranking_v1";

export type EtbRecoveryConfig = { reserve: number; priority: "simple" | "volume" | "diverse" };
type Demand = { color?: string; noun: string; power?: number; comparison?: string };
type Token = { count: number; power: number; colors: string[]; words: string[] };
const clean = (s?: string | null) => normalizeOracleTextV1(s ?? "").replace(/"[^"]*"/g," ").toLowerCase();
const identity = (r: {name: string; oracle_id?: string}) => r.oracle_id?.trim() ? "oracle:"+r.oracle_id.trim() : "name:"+r.name.normalize("NFKD").replace(/\p{Diacritic}/gu,"").toLowerCase().trim();
const cost = (r: CardRecordMin) => typeof r.cmc==="number"&&Number.isFinite(r.cmc)&&r.cmc>0 ? r.cmc : Infinity;
const typed = (r: CardRecordMin) => /^(?:(?:basic|legendary|snow|world|ongoing|kindred|tribal)\s+)*(?:instant|sorcery)$/i.test((r.type_line??"").trim());

/** Retrieval hints only. These are not semantic edges, and do not certify
 * any relationship. The existing causal projection remains authoritative. */
export function etbDemands(text?: string | null): Demand[] {
 const raw=normalizeOracleTextV1(text??"");if((raw.match(/"/g)?.length??0)%2!==0)return [];
 const s=clean(text),out:Demand[]=[];
 for(const m of s.matchAll(/\bwhen(?:ever)? (?:a|an|another) (nontoken )?(?:(colorless|white|blue|black|red|green) )?([a-z]+)(?: (you control|an opponent controls))?(?: with power (\d+) or (less|greater))? enters(?: the battlefield)?,\s*/g)){
  if(m[1]||m[4]==="an opponent controls"||/^if\b/.test(s.slice((m.index??0)+m[0].length)))continue;
  // Only ordinary creature or explicit token subtype nouns. The token must
  // match the literal noun; no inferred Changeling/type/game-state effects.
  out.push({color:m[2],noun:m[3],power:m[5]===undefined?undefined:Number(m[5]),comparison:m[6]});
 }
 return out;
}
export function explicitTokenHint(text?: string | null): Token | undefined {
 const raw=normalizeOracleTextV1(text??"");if((raw.match(/"/g)?.length??0)%2!==0||(raw.match(/\bcreates?\b/gi)?.length??0)!==1)return;
 const m=/(?:^|[.,:;\u2022])\s*create (a|an|one|two|three|four|\d+|x) (?:tapped )?(\d+)\/\d+ (colorless|(?:white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?) ([a-z]+(?: [a-z]+){0,3}) creature tokens?\b/.exec(clean(text));
 if(!m)return;
 const words:Record<string,number>={a:1,an:1,one:1,two:2,three:3,four:4,x:0};
 return {count:words[m[1]]??Number(m[1]),power:Number(m[2]),colors:m[3].split(" and "),words:m[4].split(" ")};
}
function matches(token:Token|undefined, demands:Demand[]):boolean {
 return !!token&&demands.some(d=>(d.noun==="creature"||token.words.includes(d.noun))&&(!d.color||token.colors.includes(d.color))&&(d.power===undefined||(d.comparison==="less"?token.power<=d.power:token.power>=d.power)));
}
const tokenCache=new WeakMap<CardRecordMin,Token|null>();
function hint(r:CardRecordMin){if(!tokenCache.has(r))tokenCache.set(r,explicitTokenHint(r.oracle_text)??null);return tokenCache.get(r)??undefined;}
export function rankAdaptiveEtbRecovery(requests: readonly DeckContextTopKRankingRequest[], records: readonly PreparedDeckContextCandidateRecord[], config: EtbRecoveryConfig): ReadonlyMap<string,readonly RankedDeckContextCardRecord[]> {
 const baseline=rankDirectionalRecoveryC04(requests,records),output=new Map(baseline);
 if(!requests.length||requests.some(r=>r.limit!==48))return output;
 const demands=requests.map(req=>({req,clauses:etbDemands(req.seed.oracleText??req.seed.oracle_text)})).filter(x=>x.clauses.length);
 if(!demands.length)return output;
 const seedIds=new Set(requests.map(r=>identity({name:r.seed.name,oracle_id:r.seed.oracleId??r.seed.oracle_id})));
 const heads=new Map<string,readonly RankedDeckContextCardRecord[]>();
 const pool=new Map<string,RankedDeckContextCardRecord>();
 for(const req of requests){
  const old=baseline.get(req.key)??[];
  const byName=new Map(old.map(x=>[x.record.name,x]));
  const normalized=normalizeCardSynergyCandidatePool({
   candidatePool:old.map(x=>({name:x.record.name,oracleId:x.record.oracle_id,typeLine:x.record.type_line??undefined,oracleText:x.record.oracle_text??undefined,cmc:x.record.cmc??undefined})),
   seedCards:[{name:req.seed.name,oracleId:req.seed.oracleId??req.seed.oracle_id}],maxCandidates:32,
  }).normalizedCandidatePool;
  const head=normalized.map(x=>byName.get(x.name)!);heads.set(req.key,head);
  for(const item of head)if(!seedIds.has(identity(item.record)))pool.set(identity(item.record),item);
 }
 // Measure distinct shared candidate hints in the baseline union, not the
 // number of repeated retrievals; if already sufficient, do nothing.
 const shared=(r:CardRecordMin)=>demands.every(d=>matches(hint(r),d.clauses));
 const any=(r:CardRecordMin)=>demands.some(d=>matches(hint(r),d.clauses));
 const count=[...pool.values()].filter(x=>shared(x.record)).length;
 const shortage=Math.max(0,8-count);if(!shortage)return output;
 for(const {req,clauses} of demands){
  const old=baseline.get(req.key)??[],head=heads.get(req.key)??[];
  const existing=new Set(head.map(x=>identity(x.record)));
  const candidates=records.filter(p=>(!req.recordFilter||req.recordFilter(p.record))&&(!req.preparedRecordFilter||req.preparedRecordFilter(p))&&!seedIds.has(identity(p.record))&&!pool.has(identity(p.record))&&!existing.has(identity(p.record))&&matches(hint(p.record),clauses));
  const ranked=[...rankPreparedDeckContextCandidateRecords(req.seed,candidates)];
  const compare=(a:RankedDeckContextCardRecord,b:RankedDeckContextCardRecord)=>{
   const at=hint(a.record)!,bt=hint(b.record)!;
   const ac=cost(a.record),bc=cost(b.record);
   const cv=ac===bc?0:ac<bc?-1:1;
   const coverage=Number(shared(b.record))-Number(shared(a.record));
   const volume=config.priority==="volume"?(bt.count/(Number.isFinite(bc)?bc:Infinity))-(at.count/(Number.isFinite(ac)?ac:Infinity)):0;
   return coverage||volume||cv||clean(a.record.oracle_text).trim().length-clean(b.record.oracle_text).trim().length||b.score-a.score||a.record.name.localeCompare(b.record.name)||(a.record.oracle_id??"").localeCompare(b.record.oracle_id??"");
  };
  ranked.sort(compare);
  if(config.priority==="diverse"){
    const spell=ranked.filter(x=>typed(x.record)),permanent=ranked.filter(x=>!typed(x.record));
    ranked.length=0;while(spell.length||permanent.length){if(spell.length)ranked.push(spell.shift()!);if(permanent.length)ranked.push(permanent.shift()!);}
  }
  // Preserve all baseline producers compatible with ANY demand; replace from
  // the tail of the nonmatching lane only. No extra semantic evaluations.
  const replaceable=head.filter(x=>!any(x.record)&&!seedIds.has(identity(x.record)));
  const n=Math.min(config.reserve,shortage,replaceable.length,ranked.length);
  if(!n)continue;
  const removed=new Set(replaceable.slice(-n).map(x=>identity(x.record)));
  const combined=[...head.filter(x=>!removed.has(identity(x.record))),...ranked.slice(0,n)];
  const used=new Set(combined.map(x=>identity(x.record)));
  for(const item of old){if(combined.length>=req.limit)break;if(!used.has(identity(item.record))){used.add(identity(item.record));combined.push(item);}}
  output.set(req.key,combined);
 }
 return output;
}
