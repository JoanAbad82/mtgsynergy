import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const generator = resolve("scripts/build_cards_index.mjs");
const uri = "https://data.scryfall.io/oracle-cards/fixture.jsonl.gz";
const rows = [
  {name:"Mishra's Foundry",layout:"normal",type_line:"Land",oracle_text:"{T}: Add {C}.",cmc:0},
  {name:"Delver of Secrets // Insectile Aberration",layout:"transform",cmc:1,card_faces:[
    {type_line:"Creature",oracle_text:"Transform this creature."},
    {type_line:"Creature",oracle_text:"Flying"}
  ]},
  {name:"Mishra's Foundry",layout:"token",type_line:"Token",oracle_text:"",cmc:0}
];
function run(mode: "jsonl" | "legacy" | "invalid", verify: (dir: string, result: ReturnType<typeof spawnSync>, bytes: Buffer)=>void) {
  const dir=mkdtempSync(join(tmpdir(),"mtg-oracle-builder-"));
  const bytes=gzipSync(Buffer.from(mode==="invalid"?"not JSON\n":rows.map(x=>JSON.stringify(x)).join("\r\n")+"\r\n"));
  const item={type:"oracle_cards",updated_at:"2026-11-28T22:01:56.962+00:00",...(mode==="legacy"?{download_uri:uri}:{jsonl_download_uri:uri})};
  const preload=`globalThis.fetch=async input=>{if(String(input)==="https://api.scryfall.com/bulk-data")return Response.json({data:[${JSON.stringify(item)}]});if(String(input)===${JSON.stringify(uri)})return ${mode==="legacy"?`Response.json(${JSON.stringify(rows)})`:`new Response(Buffer.from("${bytes.toString("base64")}","base64"))`};throw Error("unexpected network");};`;
  try {
    const result=spawnSync(process.execPath,["--import","data:text/javascript,"+encodeURIComponent(preload),generator],{cwd:dir,encoding:"utf8"});
    verify(dir,result,bytes);
  } finally {rmSync(dir,{recursive:true,force:true});}
}
describe("Oracle index generator accepts current JSONL gzip catalog",()=>{
  it("builds the same canonical identity and records the exact compressed source hash",()=>{
    run("jsonl",(dir,result,bytes)=>{
      expect(result.status,result.stderr?.toString()).toBe(0);
      const manifest=JSON.parse(readFileSync(join(dir,"public/data/cards_index.manifest.json"),"utf8"));
      const payload=JSON.parse(gunzipSync(readFileSync(join(dir,"public/data/cards_index.json.gz"))).toString("utf8"));
      expect(manifest.bulk_download_uri).toBe(uri);
      expect(manifest.source_sha256_compressed).toBe(createHash("sha256").update(bytes).digest("hex"));
      expect(manifest.record_count).toBe(2);
      expect(payload.by_name_norm["mishra's foundry"]).toBe("Mishra's Foundry");
      expect(payload.by_name["Mishra's Foundry"].type_line).toBe("Land");
      expect(payload.by_name["Delver of Secrets // Insectile Aberration"].oracle_text).toBe("Transform this creature.\n//\nFlying");
    });
  });
  it("retains legacy array input",()=>{
    run("legacy",(dir,result)=>{
      expect(result.status,result.stderr?.toString()).toBe(0);
      const m=JSON.parse(readFileSync(join(dir,"public/data/cards_index.manifest.json"),"utf8"));
      expect(m.record_count).toBe(2);
    });
  });
  it("fails closed on malformed JSONL without producing an index",()=>{
    run("invalid",(dir,result)=>{
      expect(result.status).not.toBe(0);
      expect(existsSync(join(dir,"public/data/cards_index.json.gz"))).toBe(false);
    });
  });
});
