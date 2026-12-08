import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { classifyCastContext } from "../overlay/sem_cast_contextual_evidence_v1";
import { buildSemanticEdges } from "../overlay/sem_edges";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";
import { normalizeOracleTextV1 } from "../normalize";
const index=JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const cases=[["Opt","Lifecrafter's Bestiary","incompatible"],["Consider","Lifecrafter's Bestiary","incompatible"],["Lightning Bolt","Beast Whisperer","incompatible"],["Opt","Vedalken Archmage","incompatible"],["Llanowar Elves","Beast Whisperer","compatible"],["Llanowar Elves","Lifecrafter's Bestiary","compatible"],["Opt","Guttersnipe","compatible"],["Raise the Alarm","Young Pyromancer","compatible"],["Opt","Serum Sovereign","compatible"],["Llanowar Elves","Serum Sovereign","incompatible"],["Panharmonicon","Vedalken Archmage","compatible"],["Dryad Arbor","Beast Whisperer","incompatible"],["Opt","Rashmi, Eternities Crafter","compatible"],["Opt","Vega, the Watcher","unknown"],["Opt","Plains","unknown"]] as [string,string,string][];
function ctx(name:string){const r=index[name];expect(r).toBeTruthy();return {name,type_line:r.type_line,raw_oracle:r.oracle_text};}
function card(name:string,i:number){const c=ctx(name),oracle_text=normalizeOracleTextV1(c.raw_oracle),ir=parseSemanticIrV0({name,oracle_text,type_line:c.type_line});ir.card_id=i;return {card_id:i,ir,oracle_text,sacrificeContext:c};}
it.each(cases)("%s -> %s : %s",(from,to,want)=>expect(classifyCastContext(ctx(from),ctx(to))).toBe(want));
it("missing and quoted grant evidence stays unknown",()=>{expect(classifyCastContext({},ctx("Guttersnipe"))).toBe("unknown");expect(classifyCastContext(ctx("Opt"),{...ctx("Guttersnipe"),raw_oracle:'Creatures you control have "Whenever you cast a creature spell, draw a card."'})).toBe("unknown");});
it.each(["Opt","Consider"])("removes only cast mismatch for %s",name=>{const cs=[card(name,1),card("Lifecrafter's Bestiary",2)],old=buildSemanticEdges(cs,{requireCompatibleEtbEvidence:true,requireContextualSacrificeEvidence:true});expect(old.some(e=>e.from===1&&e.to===2&&e.reasons.some(r=>r.key===65537))).toBe(true);const next=buildSemanticEdges(cs,{requireCompatibleEtbEvidence:true,requireContextualSacrificeEvidence:true,requireContextualCastEvidence:true});expect(next.some(e=>e.from===1&&e.to===2&&e.reasons.some(r=>r.key===65537))).toBe(false);});
it("keeps compatible cast and default",()=>{const cs=[card("Opt",1),card("Guttersnipe",2)];const old=buildSemanticEdges(cs);expect(buildSemanticEdges(cs,{requireContextualCastEvidence:true})).toEqual(old);expect(buildSemanticEdges(cs,{requireContextualCastEvidence:false})).toEqual(old);});

