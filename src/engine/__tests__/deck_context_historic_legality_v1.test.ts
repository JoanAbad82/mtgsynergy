import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it, vi, afterEach } from "vitest";
import { getFormatLegalPredicate, selectFormatLegalCandidates, SUPPORTED_DECK_FORMATS, clearLegalityIndexCacheForTests } from "../deck_context/format_legality_v1";
import type { DeckContextCandidateScore } from "../deck_context/types";
import { analyzeMtgaExportAsync } from "../analyzer";
import { lookupCard, __testing as indexTesting } from "../cards/lookup";
import { computeSemanticOverlayFromDeckEntries } from "../semantic/overlay/sem_overlay_compute";
import { retrieveBoundedDeckContextCandidates, selectDeckSemanticAnchors } from "../deck_context";
import { __testing as retrievalTesting } from "../deck_context/external_card_candidate_retrieval_v1";
const cardBytes=readFileSync(new URL("./fixtures/t02_baseline_c76397c/cards_index.json.gz",import.meta.url));
const legalBytes=readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.json.gz",import.meta.url));
const snapshot=JSON.parse(gunzipSync(legalBytes).toString("utf8"));
const fmt="historic" as any;
const now=new Date("2026-12-07T01:03:00Z");
const options={fetchSnapshot:async()=>snapshot,now};
const names=(xs:DeckContextCandidateScore[])=>xs.map(x=>x.candidate.card.name);
function row(name:string):DeckContextCandidateScore {
 return {candidate:{identityKey:"name:"+name,card:{name},retrievedByAnchors:[]},contextualScore:77,connectedDeckCardCount:1,relatedDeckCards:[],reasons:[],warnings:[],evidenceLevel:"limited"};
}
const normalize=(n:string)=>n.normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
function status(n:string) {
 const k=normalize(n), rows=snapshot.by_name_norm;
 if(Object.hasOwn(rows,k))return rows[k].historic;
 const matches=Object.keys(rows).filter(x=>x.startsWith(k+" // "));
 return matches.length===1?rows[matches[0]].historic:undefined;
}
const officialBans=["ajani, nacatl pariah // ajani, nacatl avenger", "ancient tomb", "arid mesa", "armageddon", "blood moon", "bloodstained mire", "brainstorm", "broadside bombardiers", "channel", "chrome mox", "commandeer", "crop rotation", "dark depths", "dark ritual", "daze", "demonic tutor", "devoted druid", "eldrazi temple", "entomb", "eye of ugin", "field of the dead", "fireblast", "flare of cultivation", "flare of denial", "flare of duplication", "flare of fortitude", "flare of malice", "flooded strand", "food chain", "force of will", "frantic search", "fury", "galvanic discharge", "grief", "guide of souls", "gut, true soul zealot", "intruder alarm", "land tax", "library of alexandria", "lightning bolt", "mana drain", "marsh flats", "memory lapse", "mind twist", "mishra's bauble", "misty rainforest", "mox opal", "mystical tutor", "nadu, winged wisdom", "natural order", "necropotence", "nexus of fate", "oko, thief of crowns", "once upon a time", "painter's servant", "polluted delta", "preordain", "pyrokinesis", "ragavan, nimble pilferer", "reanimate", "scalding tarn", "scholar of the lost trove", "seething song", "show and tell", "sneak attack", "solitude", "sorin, imperious bloodlord", "spreading seas", "strip mine", "subtlety", "survival of the fittest", "swords to plowshares", "temporal manipulation", "thassa's oracle", "the one ring", "tibalt's trickery", "time warp", "uro, titan of nature's wrath", "vampiric tutor", "veil of summer", "verdant catacombs", "windswept heath", "winter moon", "wooded foothills"];
const decks=[["reanimator-positive", [[4, "Faithless Looting"], [4, "Necromancy"], [4, "Life // Death"], [4, "Persist"], [4, "Thoughtseize"], [4, "Atraxa, Grand Unifier"], [4, "Griselbrand"], [4, "Ulamog, the Ceaseless Hunger"], [14, "Swamp"], [14, "Mountain"]]], ["digital-positive", [[4, "Oracle of the Alpha"], [4, "Rusko, Clockmaker"], [4, "Nashi, Illusion Gadgeteer"], [4, "Counterspell"], [4, "Thoughtseize"], [20, "Island"], [20, "Swamp"]]], ["banned-negative", [[4, "The One Ring"], [4, "Galvanic Discharge"], [4, "Guide of Souls"], [4, "Nadu, Winged Wisdom"], [4, "Sorin, Imperious Bloodlord"], [4, "Reanimate"], [36, "Swamp"]]], ["legacy-A-negative", [[4, "A-Monastery Swiftspear"], [4, "A-Dragon's Rage Channeler"], [4, "A-The One Ring"], [4, "A-Ocelot Pride"], [4, "Monastery Swiftspear"], [40, "Mountain"]]]] as [string,[number,string][]][];
afterEach(()=>{vi.unstubAllGlobals();clearLegalityIndexCacheForTests();indexTesting.clearCache();retrievalTesting.resetPreparedCorpusCache();});
describe("Historic certification and deterministic retrieval",()=>{
 it("has an independently reconciled projection, not a change to canonical identity",()=>{
  expect(SUPPORTED_DECK_FORMATS).toContain("historic");
  expect(snapshot.formats).toEqual(["standard","pioneer","modern","legacy","vintage","pauper","commander","historic"]);
  expect(Object.keys(snapshot.by_name_norm)).toHaveLength(38191);
  const counts:Record<string,number>={};const banned:string[]=[];
  for(const [key,r] of Object.entries(snapshot.by_name_norm) as [string,any][]){const st=r.historic??"unknown";counts[st]=(counts[st]??0)+1;if(st==="banned")banned.push(key);}
  expect(counts).toEqual({legal:16358,banned:84,not_legal:21748,unknown:1});
  expect(banned.sort()).toEqual(officialBans);
  expect(status("Orcish Bowmasters")).toBeUndefined();
  expect(snapshot.historic_certification.unverified_names).toEqual(["orcish bowmasters"]);
  expect(JSON.parse(readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.manifest.json",import.meta.url),"utf8")).historic_certification).toEqual(snapshot.historic_certification);
 });
 it("blocks bans, unknown names, conflict and old A- identities at both gates",async()=>{
  const legal=["Counterspell","Oracle of the Alpha","Rusko, Clockmaker","Nashi, Illusion Gadgeteer","Faithless Looting","Monastery Swiftspear","Life // Death"];
  const banned=["The One Ring","Reanimate","Ajani, Nacatl Pariah","Fireblast","Mind Twist"];
  const unknown=["Orcish Bowmasters","A-Monastery Swiftspear","A-The One Ring","no such identity"];
  const pred=await getFormatLegalPredicate(fmt,options);
  for(const n of legal)expect(pred(n),n).toBe(true);
  for(const n of [...banned,...unknown,"Black Lotus"])expect(pred(n),n).toBe(false);
  const got=await selectFormatLegalCandidates([...legal,...banned,...unknown,"Black Lotus"].map(row),fmt,options);
  expect(names(got.legal)).toEqual(legal);expect(names(got.unknown)).toEqual(unknown);expect(got.excluded).toBe(6);
  expect(got.degraded).toBe(true);
 });
 it("fails closed with absent certification, source mismatch, stale or unavailable data; no format leakage",async()=>{
  const {historic_certification,...uncertified}=snapshot;
  for(const [source,when] of [[uncertified,now],[{...snapshot,source_updated_at:"2026-11-29T00:00:00Z"},now],[snapshot,new Date("2027-01-01T00:00:00Z")]] as const){
   const o={fetchSnapshot:async()=>source,now:when};
   expect((await getFormatLegalPredicate(fmt,o))("Counterspell")).toBe(false);
   expect((await selectFormatLegalCandidates([row("Counterspell")],fmt,o)).unknown).toHaveLength(1);
  }
  expect((await getFormatLegalPredicate(fmt,{fetchSnapshot:async()=>{throw Error("offline")},now}))("Counterspell")).toBe(false);
  expect((await getFormatLegalPredicate("modern",options))("Counterspell")).toBe(true);
  expect((await getFormatLegalPredicate("pioneer",options))("Monstrous Rage")).toBe(false);
  expect((await getFormatLegalPredicate("pioneer",options))("Amalia Benavides Aguirre")).toBe(true);
  const conflict={...snapshot,by_name_norm:{...snapshot.by_name_norm,"orcish bowmasters":{historic:"legal"}}};
  expect((await getFormatLegalPredicate(fmt,{fetchSnapshot:async()=>conflict,now}))("Orcish Bowmasters")).toBe(false);
 });
 for(const [id,rows] of decks)it("diagnostic "+id,async()=>{
  expect(rows.reduce((n,r)=>n+r[0],0)).toBe(60);
  const copies:Record<string,number>={};
  for(const [n,k] of rows){const st=status(k)??"unknown";copies[st]=(copies[st]??0)+n;}
  const expected=id==="banned-negative"?{banned:24,legal:36}:id==="legacy-A-negative"?{unknown:16,legal:44}:{legal:60};
  expect(copies).toEqual(expected);
  vi.stubGlobal("fetch",async (url:unknown)=>{if(url==="/data/cards_index.json.gz")return new Response(new Uint8Array(cardBytes));if(url==="/data/cards_format_legalities.json.gz")return new Response(new Uint8Array(legalBytes));throw Error("unexpected fetch "+String(url));});
  const deck="Deck\n"+rows.map(([n,k])=>n+" "+k).join("\n");
  const {deckState}=await analyzeMtgaExportAsync(deck,{enableCardIndex:true});
  const entries=deckState.deck.entries;
  const overlay=await computeSemanticOverlayFromDeckEntries(entries,lookupCard);
  const anchors=selectDeckSemanticAnchors({entries,edges:overlay.edgesTop,idToName:overlay.idToName});
  const retrieval=await retrieveBoundedDeckContextCandidates({anchors,presentCards:entries.map(e=>({nameNorm:e.name_norm})),format:fmt,now});
  const candidates=retrieval.candidates;
  expect(candidates.every(c=>status(c.card.name)==="legal")).toBe(true);
  expect(new Set(candidates.map(c=>c.identityKey)).size).toBe(candidates.length);
  if(id.endsWith("positive"))expect(candidates.length).toBeGreaterThan(0);
  expect(overlay.missingUnique).toBe(id==="legacy-A-negative"?4:0);
  console.log("HISTORIC_DIAGNOSTIC",JSON.stringify({id,copies,missing:overlay.missingUnique,pool:candidates.length}));
 },120000);
});
