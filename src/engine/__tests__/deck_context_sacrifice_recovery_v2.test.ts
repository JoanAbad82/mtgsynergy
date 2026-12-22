import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { classifyContextual, prepareContextualSacrificeEvidence, classifyPreparedContextual } from "../semantic/overlay/sem_sacrifice_contextual_evidence_v1";
import { __testing } from "../deck_context/sacrifice_recovery_v2";
import type { CardRecordMin } from "../cards/types";

const index=JSON.parse(gunzipSync(readFileSync("public/data/cards_index.json.gz")).toString("utf8")).by_name;
const record=(name:string):CardRecordMin=>{ expect(index[name]).toBeDefined(); return {...index[name],name,name_norm:name.toLowerCase()}; };
const context=(r:CardRecordMin)=>({name:r.name,type_line:r.type_line??undefined,raw_oracle:r.oracle_text??undefined});

describe("prepared sacrifice evidence exactness",()=>{
  it("preserves complete classifications for real Oracle pairs and every existing variant",()=>{
    const names=["Viscera Seer","Carrion Feeder","Professor Onyx","Mortician Beetle","Mayhem Devil","Cauldron Familiar","Experimental Confectioner","Glaring Fleshraker","Plains","Extus, Oriq Overlord // Awaken the Blood Avatar"];
    const cards=names.map(record);
    for(const a of cards)for(const b of cards)for(const variant of ["H01","H02","R01"])for(const s01 of ["compatible","incompatible","unknown"] as const){
      const x=context(a),y=context(b);
      expect(classifyPreparedContextual(prepareContextualSacrificeEvidence(x),prepareContextualSacrificeEvidence(y),variant,s01)).toEqual(classifyContextual(x,y,variant,s01));
    }
  });
  it("reuses unchanged evidence, invalidates on exact source fields and does not share across record identity",()=>{
    const a=record("Viscera Seer"),b=record("Plains"),c=record("Mortician Beetle");
    const first=__testing.cachedEvidence(a);
    expect(__testing.cachedEvidence(a)).toBe(first);
    expect(__testing.cachedEvidence({...a})).not.toBe(first);
    a.oracle_text=b.oracle_text;
    const second=__testing.cachedEvidence(a);
    expect(second).not.toBe(first);
    expect(second).toEqual(prepareContextualSacrificeEvidence(context(a)));
    a.name=c.name;
    expect(__testing.cachedEvidence(a)).not.toBe(second);
    const third=__testing.cachedEvidence(a);
    a.type_line=b.type_line;
    expect(__testing.cachedEvidence(a)).not.toBe(third);
    expect(__testing.cachedEvidence(a)).toEqual(prepareContextualSacrificeEvidence(context(a)));
  });
});
