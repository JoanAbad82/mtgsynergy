import { resolveCardSynergySeeds, createCardSynergyCardsIndexAdapter } from "../../engine/card_synergy_explorer";
import { retrieveBoundedDeckContextCandidates, buildCandidateAnchorSemanticConnections, scoreDeckContextCandidate } from "../../engine/deck_context";
import type { DeckContextAnchor, CandidateAnchorSemanticConnection, DeckContextCandidateScore } from "../../engine/deck_context/types";
import { explainKey } from "../../engine/semantic/overlay/sem_profile";

const CANDIDATE_LIMIT = 8;
const EVALUATED_LIMIT = 64;
const PAIR_LIMIT = 128;
const norm = (n: string) => n.normalize("NFKD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

export interface VisibleExplorerReason {
  from: string; to: string; key: number; weight: number; label: string;
}
export interface VisibleExplorerRow {
  name: string; score: number; evidence: DeckContextCandidateScore["evidenceLevel"];
  oracleText: string; typeLine: string; reasons: VisibleExplorerReason[];
}
export interface VisibleExplorerResult {
  status: "ready" | "empty" | "unknown" | "partial";
  resolved: string[]; seedOracle: {name: string; text: string}[];
  retrieved: number; pairs: number; rows: VisibleExplorerRow[];
  messages: string[];
}

/** Explorer-only consumer of the C05 native opt-in interfaces. The final
 * scorer and comparator are the frozen AB_01/C05 flow, not a second scorer. */
export async function runVisibleExplorer(names: readonly [string] | readonly [string,string]): Promise<VisibleExplorerResult> {
  const first = {name: names[0].trim()};
  const cards = names.length === 2 ? [first, {name: names[1].trim()}] as const : [first] as const;
  const resolution = await resolveCardSynergySeeds(
    {cards},
    createCardSynergyCardsIndexAdapter(),
  );
  const resolved = resolution.resolvedSeeds.map(x => x.card);
  if (resolution.degradations.length) return {
    status: "unknown", resolved: resolved.map(c=>c.name), seedOracle: [],
    retrieved: 0, pairs: 0, rows: [],
    messages: resolution.degradations.map(d=>d.message),
  };
  const unique = new Map(resolved.map(c => [c.oracleId ? "oracle:"+c.oracleId : "name:"+norm(c.name), c]));
  const anchors: DeckContextAnchor[] = [...unique.entries()].sort((a,b)=>a[0].localeCompare(b[0])).map(([key,c],i)=>({
    ...c, key, nameNorm: norm(c.name), count: 1, rank: i, evidence: "limited",
  }));
  const retrieval = await retrieveBoundedDeckContextCandidates({
    anchors, presentCards: anchors.map(c=>({nameNorm:c.nameNorm, oracleId:c.oracleId})),
    directionalRecovery: "v2-01",
  });
  const messages = retrieval.degradations.map(d=>d.message);
  if (retrieval.candidates.length > EVALUATED_LIMIT) throw Error("Explorer candidate bound exceeded");
  const evidence = new Map<string, readonly CandidateAnchorSemanticConnection[]>();
  const scored: DeckContextCandidateScore[] = [];
  let pairs = 0, incomplete = 0;
  for (const candidate of retrieval.candidates.slice(0,EVALUATED_LIMIT)) {
    const built = await buildCandidateAnchorSemanticConnections({
      candidate: candidate.card, anchors, semanticProjection: "causal-v3",
    });
    pairs += built.evaluatedAnchorCount;
    if (pairs > PAIR_LIMIT) throw Error("Explorer pair bound exceeded");
    const hasIncompleteEvidence = built.degradations.some(d=>d.reason!=="no_cross_edge");
    if (hasIncompleteEvidence) incomplete++;
    // The existing scorer sorts the supplied array; preserve the original
    // direction/connection order for visible explanations.
    evidence.set(candidate.identityKey, [...built.connections]);
    if (!built.connections.length) continue;
    const row = scoreDeckContextCandidate({candidate, connections: built.connections, hasIncompleteEvidence});
    if (row.evidenceLevel !== "inconclusive") scored.push(row);
  }
  const rank = new Map(retrieval.candidates.map((c,i)=>[c.identityKey,i]));
  scored.sort((a,b)=>b.contextualScore-a.contextualScore
    ||b.connectedDeckCardCount-a.connectedDeckCardCount||b.reasons.length-a.reasons.length
    ||(rank.get(a.candidate.identityKey)??Infinity)-(rank.get(b.candidate.identityKey)??Infinity)
    ||a.candidate.card.name.localeCompare(b.candidate.card.name));
  const rows = scored.slice(0,CANDIDATE_LIMIT).map(row=>{
    const card = row.candidate.card;
    const reasons = (evidence.get(row.candidate.identityKey)??[]).flatMap(connection=>
      connection.directions.flatMap(direction=>direction.reasons.map(reason=>({
        from: direction.direction==="candidate_to_anchor" ? card.name : connection.anchorName,
        to: direction.direction==="candidate_to_anchor" ? connection.anchorName : card.name,
        key: reason.key, weight: reason.weight, label: explainKey(reason.key),
      }))));
    return {name:card.name,score:row.contextualScore,evidence:row.evidenceLevel,
      oracleText:card.oracleText??"",typeLine:card.typeLine??"",reasons};
  });
  if (new Set(rows.map(r=>norm(r.name))).size !== rows.length || rows.some(r=>anchors.some(a=>a.nameNorm===norm(r.name)))) throw Error("Explorer identity invariant");
  if (incomplete) messages.push("Evidencia incompleta en "+incomplete+" candidatas evaluadas.");
  return {
    status: rows.length ? "ready" : messages.length ? "partial" : "empty",
    resolved: anchors.map(c=>c.name), seedOracle: anchors.map(c=>({name:c.name,text:c.oracleText??""})),
    retrieved: retrieval.candidates.length, pairs, rows, messages,
  };
}
