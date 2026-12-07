// Explicit offline input for the three existing generators; no network fallback.
import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { resolve } from "node:path";
const dir=process.env.MTG_ORACLE_SNAPSHOT_DIR;
if (!dir) throw Error("MTG_ORACLE_SNAPSHOT_DIR is required for offline replay");
const catalog=JSON.parse(await readFile(resolve(dir,"catalog.json"),"utf8"));
const oracle=catalog.data.find(x=>x.type==="oracle_cards");
if (!oracle?.jsonl_download_uri?.startsWith("https://data.scryfall.io/oracle-cards/") || !oracle.updated_at) throw Error("Invalid Oracle snapshot catalog");
globalThis.fetch=async input=>{
 const url=String(input);
 if(url==="https://api.scryfall.com/bulk-data")return Response.json(catalog);
 if(url===oracle.jsonl_download_uri)return new Response(Readable.toWeb(createReadStream(resolve(dir,"oracle.jsonl.gz"))));
 throw Error("Unexpected fetch in offline Oracle replay: "+url);
};
