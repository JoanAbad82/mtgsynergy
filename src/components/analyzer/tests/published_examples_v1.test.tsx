import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi, afterAll, beforeAll } from "vitest";
import ExamplesSection from "../sections/ExamplesSection";
import { analyzeMtgaExportAsync } from "../../../engine/analyzer";
import { computeSemanticOverlayFromDeckEntries } from "../../../engine/semantic/overlay/sem_overlay_compute";
import { lookupCard, __testing as indexTesting } from "../../../engine/cards/lookup";

const bytes = readFileSync("public/data/cards_index.json.gz");
const cards = JSON.parse(gunzipSync(bytes).toString("utf8")).by_name;
const legal = JSON.parse(gunzipSync(readFileSync("public/data/cards_format_legalities.json.gz")).toString("utf8")).by_name_norm;
const key = (s:string) => s.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
const records = new Map(Object.entries(cards).map(([name,row])=>[key(name),{...(row as object),name} as {name:string;type_line:string;oracle_text:string}]));
function resolve(name:string) {
  const k=key(name); const direct=records.get(k);
  if(direct)return direct;
  const aliases=[...records].filter(([n])=>n.startsWith(k+" // "));
  return aliases.length===1?aliases[0][1]:undefined;
}
function buttons() {
  const load=vi.fn();
  const root=ExamplesSection({onLoadExample:load});
  const found:any[]=[];
  function visit(v:any) {
    if(Array.isArray(v)){v.forEach(visit);return;}
    if(!v||typeof v!=="object")return;
    if(v.type==="button")found.push(v);
    visit(v.props?.children);
  }
  visit(root);
  return found.map(b=>{b.props.onClick();return {label:String(b.props.children),text:load.mock.calls.at(-1)![0] as string};});
}
const cases=buttons();
const formats=["pioneer","pioneer","modern"];
function inspect(text:string) {
  let side=false;
  const rows:{name:string;count:number;side:boolean}[]=[];
  for(const line of text.split(/\r?\n/)){
    if(line==="Deck"||!line.trim())continue;
    if(line==="Sideboard"){side=true;continue;}
    const m=line.match(/^(\d+) (.+?)(?: \([A-Z0-9]+\) \d+)?$/);
    expect(m,line).not.toBeNull();rows.push({count:Number(m![1]),name:m![2],side});
  }
  return rows;
}
beforeAll(()=>{indexTesting.clearCache();vi.stubGlobal("fetch",async(input:unknown)=>{
  expect(String(input)).toBe("/data/cards_index.json.gz");return new Response(new Uint8Array(bytes));
});});
afterAll(()=>{vi.unstubAllGlobals();indexTesting.clearCache();});
describe("published analyzer examples",()=>{
  it("keeps three one-click examples, with explicit format and educational scope",()=>{
    expect(cases).toHaveLength(3);
    for(let i=0;i<3;i++)expect(cases[i].label.toLowerCase()).toContain(formats[i]);
    const root=ExamplesSection({onLoadExample:vi.fn()});
    expect(JSON.stringify(root)).toContain("did");
    expect(JSON.stringify(root)).toContain("60");
  });
  for(let i=0;i<cases.length;i++)it("valid complete list "+(i+1),async()=>{
    const rows=inspect(cases[i].text);
    const counts=new Map<string,number>();let land=0;let main=0;let side=0;
    for(const row of rows){
      expect(row.count).toBeGreaterThan(0);
      const r=resolve(row.name);expect(r,row.name).toBeDefined();
      const k=key(r!.name);expect(legal[k]?.[formats[i]],r!.name).toBe("legal");
      counts.set(k,(counts.get(k)??0)+row.count);
      if(row.side)side+=row.count;else{main+=row.count;if(r!.type_line.startsWith("Land")||r!.type_line.startsWith("Basic Land"))land+=row.count;}
    }
    expect(main).toBe(60);expect(side).toBeLessThanOrEqual(15);
    expect(land).toBeGreaterThanOrEqual(18);expect(land).toBeLessThanOrEqual(26);
    for(const [k,n] of counts)if(!records.get(k)!.type_line.startsWith("Basic Land"))expect(n,k).toBeLessThanOrEqual(4);
    const result=await analyzeMtgaExportAsync(cases[i].text,{enableCardIndex:true});
    const entries=result.deckState.deck.entries;
    expect(entries.length).toBeGreaterThan(4);
    for(const entry of entries)expect(await lookupCard(entry.name),entry.name).toBeDefined();
    expect(result.issues.some(x=>x.code==="TAGGING_ACTIVE")).toBe(true);
    expect(result.issues.some(x=>x.code==="TAGGING_NO_MATCHES"||x.code==="TAGGING_UNAVAILABLE")).toBe(false);
    expect(entries.reduce((n,e)=>n+e.count,0)).toBe(60);
    expect(result.issues.filter(x=>x.severity==="error")).toEqual([]);
    expect(result.issues.some(x=>x.code==="SIDEBOARD_IGNORED")).toBe(side>0);
    const overlay=await computeSemanticOverlayFromDeckEntries(entries,lookupCard);
    expect(overlay.missingUnique).toBe(0);
    console.log("EXAMPLE_AUDIT "+JSON.stringify({label:cases[i].label,main,side,land,resolved:entries.length,structuralEdges:result.deckState.edges.length,semanticEdges:overlay.edgesTop.length,issues:result.issues.map(x=>x.code)}));

  },30000);
});
