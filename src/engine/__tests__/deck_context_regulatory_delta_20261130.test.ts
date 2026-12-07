import { createHash } from "node:crypto";
import { applyRegulatoryDelta, SOURCE_SHA256 } from "../../../scripts/regulatory_legality_delta_20261130.mjs";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { getFormatLegalPredicate, selectFormatLegalCandidates } from "../deck_context/format_legality_v1";
import type { DeckContextCandidateScore } from "../deck_context/types";
const snapshot = JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.json.gz",import.meta.url))).toString("utf8"));
const options = {fetchSnapshot:async()=>snapshot, now:new Date("2026-12-07T00:00:00Z")};
const cases = [
 ["monstrous rage","pioneer","banned"],["wildgrowth walker","pioneer","banned"],
 ["badgermole cub","pioneer","banned"],["academic dispute","pioneer","banned"],
 ["amalia benavides aguirre","pioneer","legal"],["basking broodscale","modern","banned"],
 ["malevolent rumble","modern","banned"]
] as const;
function row(name:string):DeckContextCandidateScore {
 return {candidate:{identityKey:"name:"+name,card:{name},retrievedByAnchors:[]},contextualScore:77,connectedDeckCardCount:1,relatedDeckCards:[],reasons:[],warnings:[],evidenceLevel:"limited"};
}
describe("Wizards November 30 2026 regulatory delta",()=>{
 for(const [name,format,status] of cases)it(name+" "+format+" "+status,async()=>{
  expect(snapshot.by_name_norm[name][format]).toBe(status);
  expect((await getFormatLegalPredicate(format,options))(name)).toBe(status==="legal");
  const result=await selectFormatLegalCandidates([row(name)],format,options);
  expect(result.legal).toHaveLength(status==="legal"?1:0);
  expect(result.excluded).toBe(status==="banned"?1:0);
  expect(result.unknown).toHaveLength(0);
 });
 it("public Pioneer example excludes the new prohibition",()=>{
  const text=readFileSync("src/components/analyzer/sections/ExamplesSection.tsx","utf8");
  const deck=text.match(/const example1 = `([\s\S]*?)`;/)![1];
  expect(deck).not.toContain("Monstrous Rage");
  expect(deck.split("\n")).toContain("4 Infuriate");
  expect(snapshot.by_name_norm.infuriate.pioneer).toBe("legal");
 });
 it("retains format isolation, unknown and Vintage restriction",async()=>{
  expect((await getFormatLegalPredicate("modern",options))("monstrous rage")).toBe(true);
  expect((await getFormatLegalPredicate("pioneer",options))("absent-identity")).toBe(false);
  expect((await getFormatLegalPredicate("vintage",options))("black lotus")).toBe(false);
 });
});

describe("regulatory delta provenance and exact scope",()=>{
 const oldBytes=readFileSync(new URL("./fixtures/t02_baseline_c76397c/cards_format_legalities.json.gz",import.meta.url));
 const old=JSON.parse(gunzipSync(oldBytes).toString("utf8"));
 it("changes exactly seven cells, with original source age and identity preserved",()=>{
  expect(createHash("sha256").update(oldBytes).digest("hex")).toBe("6a7d7c37bca83a1b837f90ec2379f25138c2f494ce3c43d90b6b9698bffda315");
  const expected=structuredClone(old);
  const meta=applyRegulatoryDelta(expected.by_name_norm,SOURCE_SHA256);
  expect(meta?.effective_date).toBe("2026-11-30");
  // T04.1 is an additive projection; the entire T03.1 contract remains exact
  // over the original formats, with no change to any old cell or metadata.
  const historicalBytes=readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.json.gz",import.meta.url));
  expect(createHash("sha256").update(historicalBytes).digest("hex")).toBe("11045f67e18d0d6825123f13abf582fae331b934a561318ff276cf06461c8c0e");
  const historical=JSON.parse(gunzipSync(historicalBytes).toString("utf8"));
  const legacyProjection = structuredClone(historical);
  delete legacyProjection.historic_certification;
  legacyProjection.formats = legacyProjection.formats.filter((format:string)=>format!=="historic");
  for (const row of Object.values(legacyProjection.by_name_norm) as Record<string,unknown>[]) delete row.historic;
  expect(legacyProjection).toEqual({...expected,regulatory_delta:meta});
  const manifest=JSON.parse(readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.manifest.json",import.meta.url),"utf8"));
  expect(manifest.regulatory_delta).toEqual(meta);
  expect(manifest.source_updated_at).toBe(old.source_updated_at);
  expect(manifest.identity_sha256).toBe("607848b6f9ce6795a8523a658ff972f183cb9bade8e5ce732d15a51a3696c957");
  expect(Object.keys(historical.by_name_norm)).toHaveLength(38191);
 });
 it("does not override a different snapshot; rejects partial baseline without mutating",()=>{
  const data=structuredClone(old.by_name_norm);
  expect(applyRegulatoryDelta(data,"different-source")).toBeNull();
  expect(data).toEqual(old.by_name_norm);
  data["malevolent rumble"].modern="banned";
  const before=structuredClone(data);
  expect(()=>applyRegulatoryDelta(data,SOURCE_SHA256)).toThrow("baseline mismatch");
  expect(data).toEqual(before);
 });
});
