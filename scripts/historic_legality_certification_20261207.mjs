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

export function certifyHistoricProjection(byNameNorm, selection, sourceHash, sourceUpdatedAt) {
  const c = HISTORIC_CERTIFICATION;
  if (sourceHash !== c.base_source_sha256) return null;
  if (sourceUpdatedAt !== c.source_updated_at || selection.digest !== c.identity_sha256 ||
      selection.selected.size !== 38191 || Object.keys(byNameNorm).length !== 38191) {
    throw Error("Historic certification source/identity mismatch");
  }
  const banned = [], projected = [], counts = { legal: 0, banned: 0, not_legal: 0 };
  for (const [key, card] of selection.selected) {
    if (!Object.hasOwn(byNameNorm, key)) throw Error("Historic canonical key mismatch: " + key);
    const status = card.legalities?.historic;
    if (!Object.hasOwn(counts, status)) throw Error("Unreviewed Historic status: " + key);
    counts[status]++;
    if (status === "banned") banned.push(key);
    if (c.unverified_names.includes(key)) {
      if (status !== "legal") throw Error("Historic conflict baseline changed: " + key);
    } else projected.push([key, status]);
  }
  if (JSON.stringify(banned.sort()) !== JSON.stringify(c.confirmed_bans) ||
      counts.legal !== 16359 || counts.banned !== 84 || counts.not_legal !== 21748) {
    throw Error("Historic status distribution or official bans mismatch");
  }
  // Apply only after all preconditions have been checked.
  for (const [key, status] of projected) byNameNorm[key].historic = status;
  return c;
}
