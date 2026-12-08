import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildSemanticEdges } from "../overlay/sem_edges";
import { normalizeOracleTextV1 } from "../normalize";
import { parseSemanticIrV0 } from "../parser/sem_parser_v1";

const index=JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const prior={excludeArtificialCastDamageSupport:true,requireCompatibleEtbEvidence:true};
const projected={...prior,requireCompatibleSacrificeEvidence:true};
const key=65541;
function cards(names:string[]){
 return names.map((name,i)=>{const r=index[name];expect(r?.oracle_text).toBeTruthy();const oracle_text=normalizeOracleTextV1(r.oracle_text);const ir=parseSemanticIrV0({name,oracle_text,type_line:r.type_line});ir.card_id=i+1;return {card_id:i+1,ir,oracle_text};});
}
type Edge=ReturnType<typeof buildSemanticEdges>[number];
const withoutSacrifice=(edges:Edge[],from=1,to=2)=>edges.flatMap(e=>{
 if(e.local_only||e.from!==from||e.to!==to)return [e];
 const reasons=e.reasons.filter(r=>r.key!==key);
 return reasons.length?[{...e,reasons,score:reasons.reduce((s,r)=>s+r.weight,0)}]:[];
});
const has=(edges:Edge[],from=1,to=2)=>edges.some(e=>!e.local_only&&e.from===from&&e.to===to&&e.reasons.some(r=>r.key===key));
describe("opt-in sacrifice causal projection",()=>{
 it.each([
 ["Papalymo Totolymo","Glaring Fleshraker"],
 ["Blisterpod","Glaring Fleshraker"],
 ["Origin Spellbomb","Glaring Fleshraker"],
 ["Glaring Fleshraker","Lurking Spinecrawler"],
 ["Origin Spellbomb","Mirkwood Bats"],
 ])("removes only the unsupported sacrifice reason: %s -> %s",(from,to)=>{
 const c=cards([from,to]),b=buildSemanticEdges(c,prior);expect(has(b)).toBe(true);
 expect(buildSemanticEdges(c,projected)).toEqual(withoutSacrifice(b));
 expect(buildSemanticEdges(c,{...prior,requireCompatibleSacrificeEvidence:false})).toEqual(b);
 });
 it.each([
 ["Viscera Seer","Mayhem Devil"],
 ["Village Rites","Bloodbriar"],
 ["Deadly Dispute","Korvold, Fae-Cursed King"],
 ["Glaring Fleshraker","Mayhem Devil"],
 ["Blisterpod","Mirkwood Bats"],
 ["Viscera Seer","Mirkwood Bats"],
 ["Cauldron Familiar","Bloodbriar"],
 ["Altar of Dementia","Mazirek, Kraul Death Priest"],
 ["Carrion Feeder","Juri, Master of the Revue"],
 ])("preserves verified compatible cost/trigger: %s -> %s",(from,to)=>{
 const c=cards([from,to]),b=buildSemanticEdges(c,prior);expect(has(b)).toBe(true);
 expect(buildSemanticEdges(c,projected)).toEqual(b);
 });
 it.each([["Viscera Seer","Blood Artist"],["Village Rites","Zulaport Cutthroat"],["Woe Strider","Pitiless Plunderer"],["Fleshbag Marauder","Mayhem Devil"],["Grave Pact","Mayhem Devil"]])("does not invent missing death/effect production: %s -> %s",(from,to)=>{
 const c=cards([from,to]),b=buildSemanticEdges(c,prior);expect(has(b)).toBe(false);expect(buildSemanticEdges(c,projected)).toEqual(b);
 });
 it("missing Oracle abstains without changing local bridges",()=>{
 const c=cards(["Viscera Seer","Mayhem Devil"]);c[1].oracle_text="";
 const b=buildSemanticEdges(c,prior);expect(has(b)).toBe(true);expect(buildSemanticEdges(c,projected)).toEqual(withoutSacrifice(b));
 });
});
