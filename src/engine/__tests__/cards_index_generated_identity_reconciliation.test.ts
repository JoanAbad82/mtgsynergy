import {readFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {describe,it,expect} from "vitest";
import {reconcileCanonicalCards,assertCanonicalProjection} from "../../../scripts/canonical_card_identity.mjs";
const read=(name:string)=>JSON.parse(gunzipSync(readFileSync("public/data/"+name+".json.gz")).toString("utf8"));
const oracle=read("cards_index"), legal=read("cards_format_legalities"), mana=read("cards_mana_signals");
const lookup=(k:string)=>oracle.by_name[oracle.by_name_norm[k]];
describe("canonical identity across generated real indexes",()=>{
  it.each([
    ["blink","Enchantment","legacy","{2}{U}{B}"],
    ["drowned","Creature","pauper","{1}{U}"],
    ["grave robbers","Creature","legacy","{1}{B}{B}"],
    ["no way out","Sorcery","pauper","{2}{B}"],
    ["agents of s.h.i.e.l.d.","Creature","pauper","{2}{W}"],
    ["heroes for hire","Enchantment","legacy","{3}{R}{R}"],
    ["joven and chandler","Legendary Creature","commander","{2}{R}{R}{R}"],
    ["unquenchable fury","Enchantment","legacy","{2}{R}"],
    ["bounty hunter","Creature","legacy","{2}{B}{B}"],
    ["storm crow","Creature","pauper","{1}{U}"],
    ["llanowar elves","Creature","pauper","{G}"],
  ])("aligns exact card identity %s",(key,type,format,cost)=>{
    expect(lookup(key)?.type_line).toContain(type);
    expect(legal.by_name_norm[key]?.[format]).toBe("legal");
    if(cost!==null)expect(mana.by_name_norm[key]?.mana_cost).toBe(cost);
  });
  it("does not project a name-only choice for distinct unsupported variants",()=>{
    for(const key of ["everythingamajig","scavenger hunt","very cryptic command"]){
      expect(lookup(key)).toBeUndefined();
      expect(legal.by_name_norm[key]).toBeUndefined();
      expect(mana.by_name_norm[key]).toBeUndefined();
    }
  });
  it("preserves the exact art-series key but never merges it into the playable front face",()=>{
    expect(lookup("delver of secrets // delver of secrets")?.type_line).toBe("Card\n//\nCard");
    expect(lookup("delver of secrets // insectile aberration")?.type_line).toContain("Creature");
    expect(legal.by_name_norm["delver of secrets // delver of secrets"]?.modern).toBe("not_legal");
    expect(legal.by_name_norm["delver of secrets // insectile aberration"]?.modern).toBe("legal");
  });
});


describe("build-time identity selection",()=>{
  const real={name:"Same",oracle_id:"real",layout:"normal",type_line:"Creature",legalities:{pauper:"legal"},mana_cost:"{U}"};
  const art={name:"Same",oracle_id:"art",layout:"front_card",type_line:"Card",legalities:{pauper:"not_legal"}};
  const token={name:"Same",oracle_id:"token",layout:"token",type_line:"Token Creature",legalities:{pauper:"not_legal"}};
  const face={name:"Same // Other",oracle_id:"face",layout:"transform",legalities:{pauper:"legal"}};
  const second={...real,oracle_id:"different",mana_cost:"{R}"};
  it("selects the unique supported exact object regardless of row order, not token or face alias",()=>{
    const a=reconcileCanonicalCards([real,art,token,face]);
    const b=reconcileCanonicalCards([face,token,art,real]);
    expect(a.digest).toBe(b.digest);
    expect(a.selected.get("same")?.oracle_id).toBe("real");
    expect(a.selected.get("same // other")?.oracle_id).toBe("face");
  });
  it("leaves conflicting distinct supported identities unresolved in both orders",()=>{
    for(const rows of [[real,second],[second,real]]){
      const r=reconcileCanonicalCards(rows);
      expect(r.selected.has("same")).toBe(false);
      expect(r.ambiguous).toEqual(["same"]);
    }
  });
  it("does not silently substitute an A-prefix variant",()=>{
    const r=reconcileCanonicalCards([real]);
    expect(r.selected.has("a-same")).toBe(false);
  });
  it("rejects mismatched source digest, timestamp, identity or keys",()=>{
    const r=reconcileCanonicalCards([real]);
    const doc={by_name_norm:{same:"Same"}};
    const manifest={identity_sha256:r.digest,source_sha256_compressed:"hash",bulk_updated_at:"date"};
    expect(()=>assertCanonicalProjection(doc,manifest,r,"hash","date")).not.toThrow();
    expect(()=>assertCanonicalProjection(doc,manifest,r,"wrong","date")).toThrow();
    expect(()=>assertCanonicalProjection(doc,manifest,r,"hash","wrong")).toThrow();
    expect(()=>assertCanonicalProjection(doc,{...manifest,identity_sha256:"wrong"},r,"hash","date")).toThrow();
    expect(()=>assertCanonicalProjection({by_name_norm:{wrong:"Same"}},manifest,r,"hash","date")).toThrow();
  });
  it("binds the three real manifests to the same exact identity and key set",()=>{
    const manifests=["cards_index","cards_format_legalities","cards_mana_signals"].map(n=>JSON.parse(readFileSync("public/data/"+n+".manifest.json","utf8")));
    expect(manifests[0].identity_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(manifests.every(m=>m.identity_sha256===manifests[0].identity_sha256)).toBe(true);
    const keys=Object.keys(oracle.by_name_norm).sort();
    expect(Object.keys(legal.by_name_norm).sort()).toEqual(keys);
    expect(Object.keys(mana.by_name_norm).sort()).toEqual(keys);
  });
});
