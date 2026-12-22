export type EvidenceState = "compatible" | "incompatible" | "unknown";
type ContextCard = {name?:string;type_line?:string;raw_oracle?:string};
type ObjectKind = "permanent"|"creature"|"artifact"|"token"|"food"|"treasure"|"clue"|"blood"|"land"|"enchantment"|"planeswalker"|"battle";
type Evidence = {face:number;line:number;role:"cost"|"effect"|"grant"|"receiver";actor:"own"|"opponent"|"any";objects:ObjectKind[];token:"yes"|"no"|"either";text:string};
type Context = {evidence:Evidence[];uncertain:boolean;valid:boolean};
const kinds = ["permanent","creature","artifact","token","food","treasure","clue","blood","land","enchantment","planeswalker","battle"] as const;
const artifactKinds = ["food","treasure","clue","blood"];
const tidy = (s:string)=>s.replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').trim();
const lower = (s:string)=>tidy(s).toLowerCase();
const unquoted=(s:string)=>s.replace(/"[^"]*"/g," ").replace(/\([^)]*?\)/g," ").trim();
const objPattern="(?:"+kinds.join("|")+")s?";
function objects(s:string):ObjectKind[]{
 const r=lower(s).replace(/\b(?:a|an|another|one|two|three|four|five|any number of|up to|or more|one or more|nontoken|other|each|\d+)\b/g," ").replace(/\s+/g," ").trim();
 const parts=r.split(/\s*(?:,\s*(?:or\s+)?|\s+or\s+)\s*/).filter(Boolean);
 if(!parts.length||parts.some(x=>!new RegExp("^"+objPattern+"$").test(x)))return [];
 return [...new Set(parts.map(x=>kinds.find(k=>x===k||x===k+"s")!))];
}
function selfKinds(t:string):ObjectKind[]{const main=lower(t).split(/\s+[\u2014\u2013-]\s+/)[0];return kinds.filter(x=>x!=="permanent"&&x!=="token"&&new RegExp("\\b"+x+"\\b").test(main));}
function push(out:Evidence[],face:number,line:number,role:Evidence["role"],actor:Evidence["actor"],os:ObjectKind[],token:Evidence["token"],text:string){
 if(os.length)out.push({face,line,role,actor,objects:os,token,text});
}
function cardEvidence(card:ContextCard):Context{
 if(!card.raw_oracle?.trim()||!card.name?.trim()||!card.type_line?.trim())return {evidence:[],uncertain:true,valid:false};
 const raw=tidy(card.raw_oracle);if((raw.match(/"/g)?.length??0)%2)return {evidence:[],uncertain:true,valid:false};
 const faces=raw.split(/\s*\/\/\s*/),types=card.type_line.split(/\s*\/\/\s*/),names=card.name.split(/\s*\/\/\s*/);
 if(faces.length!==types.length||faces.length!==names.length)return {evidence:[],uncertain:true,valid:false};
 const evidence:Evidence[]=[];let uncertain=false;
 for(let fi=0;fi<faces.length;fi++){
  const name=lower(names[fi]),typesForSelf=selfKinds(types[fi]),lines=faces[fi].split(/\r?\n/);
  for(let li=0;li<lines.length;li++){
   const line=tidy(lines[li]),u=lower(unquoted(line));
   // Genuine receivers are conditions, not effects or quoted grants.
   for(const m of u.matchAll(/\bwhen(?:ever)?\s+([^,.\n]+),\s*/g)){
    if(!/\bsacrifices?\b/.test(m[1]))continue;
    const cond=/^(you|a player|any player|an opponent|each opponent) (?:create or )?sacrifices? (.+)$/.exec(m[1]);
    if(!cond||/^if\b/.test(u.slice((m.index??0)+m[0].length))){uncertain=true;continue;}
    const os=objects(cond[2]);if(!os.length){uncertain=true;continue;}
    const actor=cond[1]==="you"?"own":cond[1].includes("opponent")?"opponent":"any";
    push(evidence,fi,li,"receiver",actor,os,/\bnontoken\b/.test(cond[2])?"no":os.length===1&&os[0]==="token"?"yes":"either",line);
   }
   const colon=u.indexOf(":");
   const prefix=colon>=0?u.slice(0,colon):"";
   // Only the prefix of this ability is a cost. A loyalty or tap prefix is
   // not itself sacrifice; text after the colon is evaluated separately.
   const activated=prefix&&!/\b(?:when|whenever|at the beginning)\b/.test(prefix)?/\bsacrifice\s+(.+)$/.exec(prefix):null;
   const additional=/^as an additional cost to cast this spell,\s*(?:you may\s+)?sacrifice\s+([^.;]+)/.exec(u);
   const cost=activated??additional;
   if(cost){
    const rawObject=cost[1].trim().split(/,\s*(?=(?:discard|pay|tap|remove|exile|return)\b)/)[0].trim();
    let os=objects(rawObject),token:Evidence["token"]="either";
    const self=/^this (creature|artifact|enchantment|land|planeswalker|battle|permanent)$/.exec(rawObject);
    const boundPronoun=rawObject==="it"&&/\bfrom this (?:creature|artifact|enchantment|land|planeswalker|permanent)\b[^:]*\band sacrifice it$/.test(prefix);
    if(rawObject===name||self||boundPronoun){
     os=typesForSelf;token="no";
     if(self&&self[1]!=="permanent"&&!os.includes(self[1] as ObjectKind))os=[];
    }
    if(os.length)push(evidence,fi,li,"cost","own",os,token,line);else uncertain=true;
   }
   // Explicit effect subject: supported only for existing production keys.
   // The imperative "Sacrifice ..." is the resolving controller's action.
   const effect=colon>=0?u.slice(colon+1):u;
   for(const m of effect.matchAll(/(?:^|[.,;]\s*)\s*(each opponent|an opponent|target opponent|each player|you)\s+(?:may\s+)?sacrifices?\s+([^.;]+)/g)){
    let tail=m[2].split(/\b(?:of (?:their|your) choice|with the greatest power|with the least power|they control|you control|if)\b/)[0].trim();const os=objects(tail);
    if(os.length)push(evidence,fi,li,"effect",m[1].includes("opponent")?"opponent":m[1]==="each player"?"any":"own",os,"either",line);else uncertain=true;
   }
   const imperative=/(?:^|[.,;]\s*)\s*sacrifice\s+([^.;]+)/.exec(effect);
   if(imperative&&!additional&&!activated){const os=objects(imperative[1].split(/\b(?:of your choice|if)\b/)[0].trim());if(os.length)push(evidence,fi,li,"effect","own",os,"either",line);else uncertain=true;}
   // Bounded grant: explicit own creation with a self-sacrifice ability
   // on that token, or a scoped grant to an own known artifact-token class.
   const original=lower(line);
   const ownCreation=/(?:^|[.,:;\u2022])\s*(?:you may\s+)?create\s+(?:a|an|one|two|three|four|\d+|x)\s+(?:tapped\s+)?(?:\d+\/\d+\s+(?:colorless|white|blue|black|red|green)(?: and (?:white|blue|black|red|green))?\s+([a-z ]{1,60}) creature tokens?|(food|treasure|clue|blood) tokens?)\b/.exec(original);
   const quotedSelfCost=/"(?:\{[^}]+\}\s*,\s*)*sacrifice this (?:token|artifact)\s*:/i.test(line);
   if(ownCreation&&quotedSelfCost){
    const os:ObjectKind[]=ownCreation[2]?[ownCreation[2] as ObjectKind,"artifact"]:["creature",...(ownCreation[1]?.split(/\s+/).includes("artifact")?["artifact" as const]:[])];
    push(evidence,fi,li,"grant","own",os,"yes",line);
   }
   const grant=/^(food|treasure|clue|blood)s you control have\s+"/.exec(original);
   if(grant&&quotedSelfCost)push(evidence,fi,li,"grant","own",[grant[1] as ObjectKind,"artifact"],"yes",line);
  }
 }
 return {evidence,uncertain,valid:true};
}
function match(s:Evidence,d:Evidence):boolean{
 if(d.actor!=="any"&&s.actor!=="any"&&d.actor!==s.actor)return false;
 if(d.token==="yes"&&s.token==="no"||d.token==="no"&&s.token==="yes")return false;
 return d.objects.some(to=>s.objects.some(from=>{
  if(to==="token")return s.token!=="no";
  if(from==="token")return d.token!=="no";
  if(to==="permanent"||from==="permanent"||to===from)return true;
  if(to==="artifact"&&artifactKinds.includes(from))return true;
  if(from==="artifact"&&artifactKinds.includes(to))return s.token!=="no";
  return false;
 }));
}
export function classifyPreparedContextual(a:Context,b:Context,variant:string,s01:EvidenceState){
 const receivers=b.evidence.filter(x=>x.role==="receiver"),sources=a.evidence.filter(x=>x.role!=="receiver");
 let state:EvidenceState="unknown",why="unsupported or missing evidence";
 if(a.valid&&b.valid){
  if(!receivers.length&&!b.uncertain){state="incompatible";why="no genuine external receiver";}
  else if(receivers.some(d=>sources.some(s=>match(s,d)))){state="compatible";why="compatible scoped evidence";}
  else if(receivers.length&&sources.length&&!a.uncertain&&!b.uncertain){state="incompatible";why="known actor/object mismatch";}
 }
 if(variant==="R01"&&a.valid&&b.valid&&receivers.length&&state!=="incompatible"&&s01!=="incompatible"){
  return {state,keep:true,why:"receiver-first; retains unresolved source when not contradicted",source:sources,receiver:receivers};
 }
 if(variant==="H02"&&state==="unknown"&&a.valid&&b.valid&&receivers.length&&s01==="compatible"){
  state="compatible";why="S01 compatible fallback, no contextual contradiction";
 }
 return {state,keep:state==="compatible",why,source:sources,receiver:receivers};
}

export function prepareContextualSacrificeEvidence(card:ContextCard):Context { return cardEvidence(card); }
export function classifyContextual(from:ContextCard,to:ContextCard,variant:string,s01:EvidenceState){
 return classifyPreparedContextual(cardEvidence(from),cardEvidence(to),variant,s01);
}
