export type CastEvidence = "compatible"|"incompatible"|"unknown";
type Context = {name?:string;type_line?:string;raw_oracle?:string};
const cardTypes = ["artifact","battle","creature","enchantment","instant","planeswalker","sorcery"] as const;
function faceTypes(type:string): Set<string>[] {
  return type.split(/\s*\/\/\s*/).map(face=>new Set(face.split(/\s+[\u2014\u2013-]\s+/,1)[0].toLowerCase().split(/\s+/)));
}
/** Only explicit own cast conditions. A type restriction is not inferred from
 * effect text, quoted granted abilities, or a subtype/zone condition. */
export function classifyCastContext(from:Context,to:Context):CastEvidence {
  if(!from.type_line?.trim() || !to.raw_oracle?.trim()) return "unknown";
  const faces=faceTypes(from.type_line);
  const castable=faces.filter(f=>!f.has("land")&&cardTypes.some(t=>f.has(t)));
  if(!castable.length) return faces.every(f=>f.has("land"))?"incompatible":"unknown";
  if((to.raw_oracle.match(/"/g)?.length??0)%2) return "unknown";
  const text=to.raw_oracle.replace(/"[^"]*"/g," ").replace(/\([^()]*\)/g," ").toLowerCase();
  const predicates:((t:Set<string>)=>boolean)[]=[];
  let unresolved=false;
  for(const m of text.matchAll(/\bwhen(?:ever)?\s+([^,\n.]+),/g)){
    if(!/\bcast\b/.test(m[1]))continue;
    const c=/^you cast(?: or copy)? (.+)$/.exec(m[1]);
    if(!c){unresolved=true;continue;}
    const condition=c[1];
    if(condition==="a spell"||condition==="your first spell each turn"){predicates.push(()=>true);continue;}
    const typed=/^(?:a|an) (noncreature|instant or sorcery|artifact|battle|creature|enchantment|instant|planeswalker|sorcery) spell$/.exec(condition);
    if(!typed){unresolved=true;continue;}
    const kind=typed[1];
    predicates.push(t=>kind==="noncreature"?!t.has("creature"):kind==="instant or sorcery"?t.has("instant")||t.has("sorcery"):t.has(kind));
  }
  if(predicates.some(p=>castable.some(p))) return "compatible";
  return predicates.length&&!unresolved&&faces.every(f=>f.has("land")||cardTypes.some(t=>f.has(t)))?"incompatible":"unknown";
}

