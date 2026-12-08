import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect,it } from "vitest";
import { classifyBlinkContext } from "../overlay/sem_blink_contextual_evidence_v1";
import { buildSemanticEdges } from "../overlay/sem_edges";
import { normalizeOracleTextV1 } from "../normalize";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";
const index=JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const cases=[["Ephemerate","Soulherder","exile"],["Cloudshift","Wall of Omens","etb"],["Soulherder","Thraben Inspector","etb"],["Wall of Omens","Panharmonicon","etb"],["Solemn Simulacrum","Panharmonicon","etb"],["Teleportation Circle","Spirited Companion","etb"],["Restoration Angel","Thraben Inspector","etb"],["Swords to Plowshares","Wall of Omens","none"],["Path to Exile","Wall of Omens","none"],["Banisher Priest","Wall of Omens","none"],["Cloudshift","Llanowar Elves","none"],["Cloudshift","Hushbringer","none"],["Cloudshift","Containment Priest","none"],["Panharmonicon","Lightning Bolt","none"],["Wall of Omens","Hushbringer","none"],["Ephemerate","Panharmonicon","none"]] as [string,string,string][];
function ctx(name:string){const r=index[name];expect(r).toBeTruthy();return {name,type_line:r.type_line,raw_oracle:r.oracle_text};}
function card(name:string,i:number){const c=ctx(name),oracle_text=normalizeOracleTextV1(c.raw_oracle),ir=parseSemanticIrV0({name,oracle_text,type_line:c.type_line});ir.card_id=i;return {card_id:i,ir,oracle_text,sacrificeContext:c};}
it.each(cases)("%s -> %s : %s",(from,to,want)=>expect(classifyBlinkContext(ctx(from),ctx(to))).toBe(want));
it.each(cases.filter(x=>x[2]!=="none"))("adds evidence only when enabled: %s -> %s : %s",(from,to,want)=>{
const cs=[card(from,1),card(to,2)],old=buildSemanticEdges(cs,{requireCompatibleEtbEvidence:true,requireContextualCastEvidence:true,requireContextualSacrificeEvidence:true});
const next=buildSemanticEdges(cs,{requireCompatibleEtbEvidence:true,requireContextualCastEvidence:true,requireContextualSacrificeEvidence:true,requireContextualBlinkEvidence:true});
expect(next.some(e=>!e.local_only&&e.from===1&&e.to===2&&e.reasons.some(r=>r.key===(want==="exile"?131082:65538)))).toBe(true);
expect(next.filter(e=>e.local_only)).toEqual(old.filter(e=>e.local_only));
expect(buildSemanticEdges(cs,{requireCompatibleEtbEvidence:true,requireContextualCastEvidence:true,requireContextualSacrificeEvidence:true,requireContextualBlinkEvidence:false})).toEqual(old);
});
it.each(cases.filter(x=>x[2]==="none"))("does not invent blink evidence: %s -> %s",(from,to)=>{
const cs=[card(from,1),card(to,2)],opts={requireCompatibleEtbEvidence:true,requireContextualCastEvidence:true,requireContextualSacrificeEvidence:true};const old=buildSemanticEdges(cs,opts),next=buildSemanticEdges(cs,{...opts,requireContextualBlinkEvidence:true});
expect(next.filter(e=>e.from===1&&e.to===2)).toEqual(old.filter(e=>e.from===1&&e.to===2));});
it("abstains without identity and quote-only effect",()=>{expect(classifyBlinkContext({},ctx("Wall of Omens"))).toBe("none");expect(classifyBlinkContext({...ctx("Cloudshift"),raw_oracle:'Creatures you control have "Exile target creature you control, then return that card to the battlefield under your control."'},ctx("Wall of Omens"))).toBe("none");});

