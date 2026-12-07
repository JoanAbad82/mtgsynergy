import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { describe, it, expect } from "vitest";
import { certifyHistoricProjection, requireHistoricReview, verifyHistoricProjection } from "../../../scripts/historic_legality_certification_20261207.mjs";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const snapshot = JSON.parse(gunzipSync(readFileSync("public/data/cards_format_legalities.json.gz")).toString("utf8"));
const manifest = JSON.parse(readFileSync("public/data/cards_format_legalities.manifest.json","utf8"));
const historicFixtureBytes=readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.json.gz",import.meta.url));
const historicFixture=JSON.parse(gunzipSync(historicFixtureBytes).toString("utf8"));
const historicalManifest=JSON.parse(readFileSync(new URL("./fixtures/t04_1_ba2355f/cards_format_legalities.manifest.json",import.meta.url),"utf8"));
const freshHash = "f2177fb9c6a4266842f4badca1c1e1809a959dd685d74299d359133cb20d10ec";
const freshIdentity = "cf26a9806235ea4c0edee8c14298411ebc0c7ed481e72636c7e08b115df76af5";
const freshDate = "2026-12-07T10:02:02.404+00:00";
function input() {
  // Source-specific synthetic projection from the frozen predecessor; the actual
  // new source is separately replayed and compared by the maintenance procedure.
  const projection = structuredClone(historicFixture.by_name_norm);
  projection["the noble serpent"]=projection['"the ignoble serpent"'];
  delete projection['"the ignoble serpent"'];
  const selected = new Map<string,any>();
  for (const [k, row] of Object.entries(projection) as [string,any][]) {
    selected.set(k,{legalities:{...row,historic:k==="orcish bowmasters"?"legal":row.historic}});
    delete row.historic;
  }
  return {projection,selection:{selected,digest:freshIdentity}};
}
describe("reviewed snapshot renewal and Historic continuity",()=>{
  it("rejects an unreviewed source rather than silently dropping Historic",()=>{
    const {projection,selection}=input();
    const before=JSON.stringify(projection);
    expect(()=>certifyHistoricProjection(projection,selection,"0".repeat(64),freshDate)).toThrow(/review|certif/i);
    expect(JSON.stringify(projection)).toBe(before);
  });
  it("certifies the explicitly reviewed new snapshot without extending source age",()=>{
    const {projection,selection}=input();
    const cert=certifyHistoricProjection(projection,selection,freshHash,freshDate);
    expect(cert?.source_updated_at).toBe(freshDate);
    expect(cert?.base_source_sha256).toBe(freshHash);
    expect(cert?.identity_sha256).toBe(freshIdentity);
    expect(projection["orcish bowmasters"].historic).toBeUndefined();
    expect(projection["counterspell"].historic).toBe("legal");
    expect(projection["the one ring"].historic).toBe("banned");
  });
  it("does not mutate when a reviewed regulatory expectation fails",()=>{
    const {projection,selection}=input();
    projection["monstrous rage"].pioneer="legal";
    const before=JSON.stringify(projection);
    expect(()=>certifyHistoricProjection(projection,selection,freshHash,freshDate)).toThrow(/regulatory/i);
    expect(JSON.stringify(projection)).toBe(before);
  });
  it("does not mutate on changed bans or identity",()=>{
    const {projection,selection}=input();
    selection.selected.get("the one ring").legalities.historic="legal";
    const before=JSON.stringify(projection);
    expect(()=>certifyHistoricProjection(projection,selection,freshHash,freshDate)).toThrow(/ban|distribution/i);
    expect(JSON.stringify(projection)).toBe(before);
    expect(()=>certifyHistoricProjection(projection,{...selection,digest:"0".repeat(64)},freshHash,freshDate)).toThrow(/identity/i);
  });
  it("rejects a coherent-looking artifact which silently lost Historic",()=>{
    const dir=mkdtempSync(join(tmpdir(),"mtg-refresh-"));
    try {
      const root=join(dir,"public/data");mkdirSync(root,{recursive:true});
      const data=structuredClone(snapshot), m=structuredClone(manifest);
      delete data.historic_certification;delete m.historic_certification;
      data.formats=data.formats.filter((f:string)=>f!=="historic");m.formats=data.formats;
      for(const row of Object.values(data.by_name_norm) as any[])delete row.historic;
      const gz=gzipSync(JSON.stringify(data));m.sha256_gz=hash(gz);
      writeFileSync(join(root,"cards_format_legalities.json.gz"),gz);
      writeFileSync(join(root,"cards_format_legalities.manifest.json"),JSON.stringify(m));
      const r=spawnSync(process.execPath,[resolve("scripts/verify_cards_format_legalities.mjs")],{cwd:dir,encoding:"utf8"});
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/Historic/i);
    } finally {rmSync(dir,{recursive:true,force:true});}
  });
  it("preserves the original certificate and exact published historical artifact",()=>{
    expect(hash(historicFixtureBytes)).toBe("11045f67e18d0d6825123f13abf582fae331b934a561318ff276cf06461c8c0e");
    expect(()=>verifyHistoricProjection(historicFixture,historicalManifest)).not.toThrow();
  });
  it("ships a newer, explicitly reviewed coordinated source with Historic",()=>{
    const manifests=["cards_index","cards_format_legalities","cards_mana_signals"].map(n=>JSON.parse(readFileSync("public/data/"+n+".manifest.json","utf8")));
    const activeSource=manifest.source_sha256_compressed;
    const review=requireHistoricReview(activeSource);
    const activeCert=review.certificate;
    expect(manifests.map(m=>m.identity_sha256)).toEqual(Array(3).fill(activeCert.identity_sha256));
    expect(manifests.map(m=>m.source_sha256_compressed??m.sha256_source_compressed)).toEqual(Array(3).fill(activeSource));
    expect(Date.parse(snapshot.source_updated_at)).toBeGreaterThan(Date.parse(historicFixture.source_updated_at));
    expect(snapshot.source_updated_at).toBe(activeCert.source_updated_at);
    expect(snapshot.regulatory_delta).toBeUndefined();
    expect(()=>verifyHistoricProjection(snapshot,manifest)).not.toThrow();
    for(const [name,format,status] of review.regulatoryExpectations)expect(snapshot.by_name_norm[name][format]).toBe(status);
  });
});
