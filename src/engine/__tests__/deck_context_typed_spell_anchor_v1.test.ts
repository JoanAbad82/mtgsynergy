import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  prepareDeckContextCandidateFeatureCorpus, rankPreparedDeckContextCandidateRecords,
  rankPreparedDeckContextCandidateRecordsForSeedsTopK, isPreparedDeckContextPreRankingEligible,
  isDeckContextPreRankingEligible,
} from "../deck_context/external_card_candidate_ranking_v1";
import { normalizeCardName } from "../cards/normalize";
import type { CardRecordMin } from "../cards/types";

const oracle = JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8"));
const legality = JSON.parse(gunzipSync(readFileSync("public/data/cards_format_legalities.json.gz")).toString("utf8"));
const records: CardRecordMin[] = Object.entries(oracle.by_name).map(([name,row])=>({...(row as object),name,name_norm:normalizeCardName(name)} as CardRecordMin));
const get = (name:string) => {
  const r=records.find(r=>r.name===name); if(!r)throw Error(name); return r;
};
const mystic=get("Murmuring Mystic");
const castDown=get("Cast Down");
const counterspell=get("Counterspell");
const seed=(typeLine:string,oracleText=castDown.oracle_text??"")=>({name:castDown.name,typeLine,oracleText,recognizeTypedSpell:true});
const one=prepareDeckContextCandidateFeatureCorpus([mystic]);
const score=(type:string,text?:string)=>rankPreparedDeckContextCandidateRecords(seed(type,text),one)[0];
describe("typed spell anchor recognition, seed only",()=>{
  it("requires an explicit opt-in; legacy ranking and eligibility are unchanged",()=>{
    const legacy={name:castDown.name,typeLine:castDown.type_line,oracleText:castDown.oracle_text};
    expect(rankPreparedDeckContextCandidateRecords(legacy,one)[0].score).toBe(35);
    expect(rankPreparedDeckContextCandidateRecords({...legacy,recognizeTypedSpell:false},one)[0].score).toBe(35);
    expect(rankPreparedDeckContextCandidateRecordsForSeedsTopK([{key:"legacy",seed:legacy,limit:1}],one).get("legacy")![0].score).toBe(35);
    expect(isDeckContextPreRankingEligible(legacy,castDown)).toBe(true);
    expect(isPreparedDeckContextPreRankingEligible(legacy,prepareDeckContextCandidateFeatureCorpus([castDown]).records[0])).toBe(true);
  });
  it("activates existing terms on real Cast Down and Counterspell",()=>{
    for(const r of [castDown,counterspell]){
      const got=rankPreparedDeckContextCandidateRecords({name:r.name,typeLine:r.type_line,oracleText:r.oracle_text,recognizeTypedSpell:true},one)[0];
      expect(got.score).toBe(73);
      expect(got.reasons).toContain("instant-sorcery-overlap");
      expect(got.reasons).toContain("spells-to-token-engine");
    }
  });
  it("recovers Murmuring Mystic at rank 1 in the actual Pauper corpus",()=>{
    const legal=records.filter(r=>r.oracle_text?.trim()&&legality.by_name_norm[r.name_norm]?.pauper==="legal");
    const corpus=prepareDeckContextCandidateFeatureCorpus(legal);
    const s=seed("Instant");
    const full=rankPreparedDeckContextCandidateRecords(s,corpus).filter(r=>isDeckContextPreRankingEligible(s,r.record));
    const top=rankPreparedDeckContextCandidateRecordsForSeedsTopK([{key:"cast",seed:s,limit:48}],corpus).get("cast")!;
    expect(top[0].record.name).toBe("Murmuring Mystic");
    expect(top.map(r=>[r.record.name,r.score])).toEqual(full.slice(0,48).map(r=>[r.record.name,r.score]));
  },120000);
  it.each(["Instant","Sorcery","Legendary Sorcery","Kindred Instant \u2014 Goblin","Snow Instant","Tribal Sorcery - Elf"])("recognizes unambiguous type %s",t=>{
    expect(score(t).score-score("Creature").score).toBe(38);
  });
  it.each(["","Creature","Creature \u2014 Instant","Artifact // Sorcery","Instant // Land","Instant Sorcery","Creature Instant","Instantaneous","Not Instant","Land - Sorcery"])("does not infer from ambiguous or incidental type %s",t=>{
    expect(score(t).score).toBe(score("Creature").score);
  });
  it("preserves existing text path without double counting and ignores incidental timing reminder",()=>{
    expect(score("Instant","Whenever you cast an instant or sorcery spell, draw a card.")).toEqual(score("Creature","Whenever you cast an instant or sorcery spell, draw a card."));
    expect(score("Creature","(Activate only as a sorcery.)").score).toBe(score("Creature","").score);
  });
  it("keeps candidate characteristics and eligibility paths consistent",()=>{
    const prepared=prepareDeckContextCandidateFeatureCorpus([castDown,mystic]);
    expect(prepared.records[0].features.instantSorcery).toBe(false);
    expect(prepared.records[1].features.instantSorcery).toBe(true);
    expect(isPreparedDeckContextPreRankingEligible(seed("Instant"),prepared.records[0])).toBe(false);
    expect(isDeckContextPreRankingEligible(seed("Instant"),castDown)).toBe(false);
    expect(isPreparedDeckContextPreRankingEligible(seed("Instant"),prepared.records[1])).toBe(true);
  });
});
