type Context = {name?:string;type_line?:string;raw_oracle?:string};
type BlinkScope = {artifact:boolean;excludedSubtype?:string};
type Evidence = {types:Set<string>;subtypes:Set<string>;blink?:BlinkScope;selfEtb:boolean;doubler:"artifact-creature"|"permanent"|null;exileListener:boolean};
function evidence(c:Context):Evidence|undefined {
  if(!c.name?.trim()||!c.type_line?.trim()||!c.raw_oracle?.trim()||c.type_line.includes("//")||c.raw_oracle.includes("//"))return;
  if((c.raw_oracle.match(/"/g)?.length??0)%2)return;
  const [main,subtypes=""]=c.type_line.toLowerCase().split(/\s+[\u2014\u2013-]\s+/,2),types=new Set(main.split(/\s+/)),sub=new Set(subtypes.split(/\s+/));
  const text=c.raw_oracle.replace(/"[^"]*"/g," ").replace(/\([^()]*\)/g," ").toLowerCase();
  const lines=text.split(/\r?\n/).map(x=>x.trim());
  let blink:BlinkScope|undefined,selfEtb=false,doubler:Evidence["doubler"]=null,exileListener=false;
  for(const line of lines){
    // Immediate return of the exact controlled object, in the same ability.
    // No target opponent, delayed linked exile, token-only, or arbitrary zone change.
    const b=/(?:^|,\s*)(?:you may\s+)?exile (?:another |up to one )?target (?:non-([a-z]+) )?(artifact or creature|creature) you control, then return (?:it|that card) to the battlefield under (?:its owner's|your) control\./.exec(line);
    if(b)blink={artifact:b[2]==="artifact or creature",excludedSubtype:b[1]};
    if(line==="if an artifact or creature entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.")doubler="artifact-creature";
    if(line==="if a permanent entering causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time.")doubler="permanent";
    if(/^whenever a creature is exiled from the battlefield, put a \+1\/\+1 counter on this creature\.$/.test(line))exileListener=true;
    const comma=line.indexOf(",");
    if(comma<0)continue;
    const condition=line.slice(0,comma),effect=line.slice(comma+1).trim();
    const self=condition==="when "+c.name.toLowerCase()+" enters"||/^when this (?:creature|artifact|permanent|enchantment|land) enters(?: the battlefield)?$/.test(condition);
    if(!self||!["artifact","creature","enchantment","land","planeswalker","battle"].some(t=>types.has(t)))continue;
    // Bounded positive ETB evidence. Do not equate any ETB, including drawback
    // or replacement text, with a beneficial retrigger.
    if(/^(?:you may )?(?:draw (?:a|one|two|three|\d+) cards?\.|investigate\.|scry [1-9]\d*\.|surveil [1-9]\d*\.|gain [1-9]\d* life\.|search your library for a basic land card, put that card onto the battlefield tapped, then shuffle\.|return target card from your graveyard to your hand\.|create (?:a|an|one|two|three|\d+) [^.]+ tokens?\.)/.test(effect))selfEtb=true;
  }
  return {types,subtypes:sub,blink,selfEtb,doubler,exileListener};
}
export function isBlinkContext(c:Context):boolean {const e=evidence(c);return !!e&&(!!e.blink||!!e.doubler||e.exileListener);}
export function blinkEvidenceRole(c:Context):"blink"|"etb"|"other" {const e=evidence(c);return e?.selfEtb?"etb":e?.blink?"blink":"other";}
export function classifyBlinkContext(from:Context,to:Context):"etb"|"exile"|"none"{
  const a=evidence(from),b=evidence(to);
  if(!a||!b||from.name?.toLowerCase()===to.name?.toLowerCase())return "none";
  if(a.blink&&b.exileListener)return "exile";
  if(a.blink&&b.selfEtb&&(b.types.has("creature")||a.blink.artifact&&b.types.has("artifact"))&&(!a.blink.excludedSubtype||!b.subtypes.has(a.blink.excludedSubtype)))return "etb";
  if(a.selfEtb&&b.doubler&&(b.doubler==="permanent"||a.types.has("artifact")||a.types.has("creature")))return "etb";
  return "none";
}

