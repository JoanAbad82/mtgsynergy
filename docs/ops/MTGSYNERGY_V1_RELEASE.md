# Synergy Explorer V1 - scope and limitations

The V1 implementation is an explanatory beta, not a rules judge, exhaustive search, or competitive deck recommender.

## What the explorer does

- Resolve one or two English card names against the local card snapshot; report unresolved names rather than ignore a missing seed.
- Recover at most 64 candidate cards and evaluate at most 128 candidate-anchor pairs; display at most eight ranked cards.
- Show directed detected relationships, a contextual score out of 100, evidence level, and the corresponding Oracle text. The score is a ranking signal, not SPS, legality, probability of winning, or a recommendation to add a card.
- Execute in the browser without a server-side deck-analysis backend. The existing deck analyzer is not changed by the explorer opt-in.

## Coverage and uncertainty

- The tested corpus covers explicit cast-type compatibility, token/ETB interactions, contextual sacrifice, and a bounded subset of blink (immediate exile-return of an eligible controlled object and supported entry-trigger evidence).
- Type and ability constraints, conditions, costs, granted abilities, zones, and the game state can limit a detected relationship. Unknown evidence is not proof of compatibility; some conditional cast paths require Oracle review. Generic visible reason labels do not model every ability or guarantee resolution.
- Ordinary land placement, some artifact-entry listeners, delayed or otherwise unsupported blink patterns, and other card interactions are incomplete. A missing result does not establish that no synergy exists.
- The explorer filters unsupported card-domain records but does not confirm format legality, mana/color feasibility, deck construction legality, or competitive quality. Check applicable official rules and format restrictions separately.

## Data and validation

- Snapshot: Scryfall Oracle Cards, 2026-12-07 10:02:02 UTC; 38,191 records. The build verifies the card, format-legality, and mana-signal manifests. Oracle/rules content remains third-party material, not Apache-2.0 licensed project code.
- Source and third-party rights: [Scryfall API](https://scryfall.com/docs/api), [Wizards Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy), and [Third-Party Notices](../../THIRD_PARTY_NOTICES.md). The site is unofficial fan content.
- C07 local acceptance: 1,056 tests passed, 23 earlier queries preserved (164 recommendations, 277 reasons), three new reserved queries reviewed (24 recommendations, 50 reasons; ten cast-scope paths required manual Oracle adjudication), 34 desktop and 14 emulated mobile browser queries matched the effective flow. These are bounded regression and acceptance results, not an independent review or a claim of exhaustive accuracy.
- V1 preparation does not imply publication. CI uses Node 22, npm ci, high-severity dependency audit, tests and static build; TypeScript standalone diagnostics are tracked as debt rather than represented as passing.
