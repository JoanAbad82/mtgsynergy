// Historic is a separate projection, never part of T01 identity reconciliation.
// Only the exact reviewed source can receive this certification.
export const HISTORIC_CERTIFICATION = {
  "schema_version": "historic-certification-v1",
  "source_updated_at": "2026-11-28T22:01:56.962+00:00",
  "base_source_sha256": "b1b3075ac18ef7bd9dbb404117fdd25ce1bb4e5ab5cd37f231087a4f5a403504",
  "identity_sha256": "607848b6f9ce6795a8523a658ff972f183cb9bade8e5ce732d15a51a3696c957",
  "reviewed_on": "2026-12-07",
  "sources": {
    "consolidated": "https://magic.wizards.com/en/banned-restricted-list",
    "announcement": "https://magic.wizards.com/en/news/announcements/banned-and-restricted-november-30-2026",
    "reversions": "https://magic.wizards.com/en/news/mtg-arena/state-of-the-formats-2026",
    "powered_cube": "https://magic.wizards.com/en/news/mtg-arena/announcing-the-arena-powered-cube",
    "omenpaths": "https://magic.wizards.com/en/news/mtg-arena/through-the-omenpaths-card-and-event-updates",
    "september_14": "https://magic.wizards.com/en/news/mtg-arena/announcements-september-14-2026",
    "format": "https://magic.wizards.com/en/formats/historic"
  },
  "consolidated_observed": "2026-12-07T01:02:18Z",
  "consolidated_html_sha256": "fb547f71a55a907ce40b8720cb0131f880e35ea0eb1237ff915a892c09fb8194",
  "confirmed_bans": [
    "ajani, nacatl pariah // ajani, nacatl avenger",
    "ancient tomb",
    "arid mesa",
    "armageddon",
    "blood moon",
    "bloodstained mire",
    "brainstorm",
    "broadside bombardiers",
    "channel",
    "chrome mox",
    "commandeer",
    "crop rotation",
    "dark depths",
    "dark ritual",
    "daze",
    "demonic tutor",
    "devoted druid",
    "eldrazi temple",
    "entomb",
    "eye of ugin",
    "field of the dead",
    "fireblast",
    "flare of cultivation",
    "flare of denial",
    "flare of duplication",
    "flare of fortitude",
    "flare of malice",
    "flooded strand",
    "food chain",
    "force of will",
    "frantic search",
    "fury",
    "galvanic discharge",
    "grief",
    "guide of souls",
    "gut, true soul zealot",
    "intruder alarm",
    "land tax",
    "library of alexandria",
    "lightning bolt",
    "mana drain",
    "marsh flats",
    "memory lapse",
    "mind twist",
    "mishra's bauble",
    "misty rainforest",
    "mox opal",
    "mystical tutor",
    "nadu, winged wisdom",
    "natural order",
    "necropotence",
    "nexus of fate",
    "oko, thief of crowns",
    "once upon a time",
    "painter's servant",
    "polluted delta",
    "preordain",
    "pyrokinesis",
    "ragavan, nimble pilferer",
    "reanimate",
    "scalding tarn",
    "scholar of the lost trove",
    "seething song",
    "show and tell",
    "sneak attack",
    "solitude",
    "sorin, imperious bloodlord",
    "spreading seas",
    "strip mine",
    "subtlety",
    "survival of the fittest",
    "swords to plowshares",
    "temporal manipulation",
    "thassa's oracle",
    "the one ring",
    "tibalt's trickery",
    "time warp",
    "uro, titan of nature's wrath",
    "vampiric tutor",
    "veil of summer",
    "verdant catacombs",
    "windswept heath",
    "winter moon",
    "wooded foothills"
  ],
  "suspensions": [],
  "unverified_names": [
    "orcish bowmasters"
  ],
  "unverified_reason": "Wizards consolidated list conflicts with State of the Formats 2026 on tabletop Orcish Bowmasters; omit Historic status pending reconciliation."
};

// A review is an explicit, source-bound record, never inferred from matching counts.
// Historic can be renewed without altering the T01 identity selection contract.
import { DELTA } from "./regulatory_legality_delta_20261130.mjs";

const expectations = DELTA.changes.map(([name, format, , after]) => [name, format, after]);
const sourceCounts = { legal: 16359, banned: 84, not_legal: 21748 };
const originalReview = {
  certificate: HISTORIC_CERTIFICATION, sourceCounts,
  unverifiedSourceStatuses: {"orcish bowmasters":"legal"},
  regulatoryExpectations: expectations
};
const renewedCertificate = {
  ...HISTORIC_CERTIFICATION,
  source_updated_at: "2026-12-07T10:02:02.404+00:00",
  base_source_sha256: "f2177fb9c6a4266842f4badca1c1e1809a959dd685d74299d359133cb20d10ec",
  identity_sha256: "cf26a9806235ea4c0edee8c14298411ebc0c7ed481e72636c7e08b115df76af5",
  consolidated_observed: "2026-12-07T12:17:05.982275+00:00",
  consolidated_html_sha256: "fb547f71a55a907ce40b8720cb0131f880e35ea0eb1237ff915a892c09fb8194",
  regulatory_expectations: [
  [
    "monstrous rage",
    "pioneer",
    "banned"
  ],
  [
    "wildgrowth walker",
    "pioneer",
    "banned"
  ],
  [
    "badgermole cub",
    "pioneer",
    "banned"
  ],
  [
    "academic dispute",
    "pioneer",
    "banned"
  ],
  [
    "amalia benavides aguirre",
    "pioneer",
    "legal"
  ],
  [
    "basking broodscale",
    "modern",
    "banned"
  ],
  [
    "malevolent rumble",
    "modern",
    "banned"
  ]
]
};
const renewedReview = {
  certificate: renewedCertificate, sourceCounts: { ...sourceCounts },
  unverifiedSourceStatuses: {"orcish bowmasters":"legal"},
  regulatoryExpectations: renewedCertificate.regulatory_expectations
};
const reviews = new Map([originalReview, renewedReview].map(r => [r.certificate.base_source_sha256,r]));

export function requireHistoricReview(sourceHash) {
  const review = reviews.get(sourceHash);
  if (!review) throw Error("Historic certification requires explicit review of this source");
  return review;
}

function checkRegulatory(rows, review) {
  for (const [name, format, expected] of review.regulatoryExpectations) {
    if (rows[name]?.[format] !== expected) throw Error("Historic renewal regulatory expectation mismatch: " + name + " / " + format);
  }
}

export function certifyHistoricProjection(byNameNorm, selection, sourceHash, sourceUpdatedAt) {
  const review = requireHistoricReview(sourceHash), c = review.certificate;
  const expectedSize = Object.values(review.sourceCounts).reduce((a,b)=>a+b,0);
  if (sourceUpdatedAt !== c.source_updated_at || selection.digest !== c.identity_sha256 ||
      selection.selected.size !== expectedSize || Object.keys(byNameNorm).length !== expectedSize) {
    throw Error("Historic certification source/identity mismatch");
  }
  checkRegulatory(byNameNorm, review);
  const banned = [], projected = [], counts = { legal: 0, banned: 0, not_legal: 0 };
  for (const [key, card] of selection.selected) {
    if (!Object.hasOwn(byNameNorm, key) || Object.hasOwn(byNameNorm[key],"historic")) throw Error("Historic canonical key/projection mismatch: " + key);
    const status = card.legalities?.historic;
    if (!Object.hasOwn(counts, status)) throw Error("Unreviewed Historic status: " + key);
    counts[status]++;
    if (status === "banned") banned.push(key);
    if (c.unverified_names.includes(key)) {
      if (status !== review.unverifiedSourceStatuses[key]) throw Error("Historic conflict baseline changed: " + key);
    } else projected.push([key, status]);
  }
  if (JSON.stringify(banned.sort()) !== JSON.stringify(c.confirmed_bans) ||
      Object.keys(counts).some(k=>counts[k]!==review.sourceCounts[k]) ||
      c.unverified_names.some(k=>!selection.selected.has(k))) {
    throw Error("Historic status distribution or official bans mismatch");
  }
  for (const [key, status] of projected) byNameNorm[key].historic = status;
  return c;
}

export function verifyHistoricProjection(payload, manifest) {
  if (!payload.formats.includes("historic")) throw Error("Historic projection missing; refusing incomplete renewal");
  const review = requireHistoricReview(manifest.source_sha256_compressed), cert = review.certificate;
  if (JSON.stringify(payload.historic_certification) !== JSON.stringify(cert) ||
      JSON.stringify(manifest.historic_certification) !== JSON.stringify(cert) ||
      manifest.identity_sha256 !== cert.identity_sha256 ||
      payload.source_updated_at !== cert.source_updated_at ||
      JSON.stringify(payload.formats) !== JSON.stringify(manifest.formats)) {
    throw Error("Historic certification metadata mismatch");
  }
  checkRegulatory(payload.by_name_norm, review);
  const expected = {...review.sourceCounts,unknown:cert.unverified_names.length};
  for (const name of cert.unverified_names) expected[review.unverifiedSourceStatuses[name]]--;
  const counts = {legal:0,banned:0,not_legal:0,unknown:0}, banned=[], unknown=[];
  for (const [key,row] of Object.entries(payload.by_name_norm)) {
    const status = row.historic ?? "unknown";
    if (!Object.hasOwn(counts,status)) throw Error("Uncertified Historic status");
    counts[status]++;
    if(status==="banned")banned.push(key);
    if(status==="unknown")unknown.push(key);
  }
  if (Object.keys(counts).some(k=>counts[k]!==expected[k]) ||
      JSON.stringify(banned.sort())!==JSON.stringify(cert.confirmed_bans) ||
      JSON.stringify(unknown.sort())!==JSON.stringify(cert.unverified_names)) {
    throw Error("Historic certification distribution mismatch");
  }
}
