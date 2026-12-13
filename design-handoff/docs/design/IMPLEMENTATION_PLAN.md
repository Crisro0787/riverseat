# RIVERSEAT — Implementation plan v1.0

## Installation (Windows or any OS)
1. In the existing RIVERSEAT repository, record `git status --short --branch` and `git log -1 --oneline` before adding files. Do not discard existing work or assume the backup commit exists.
2. Extract this ZIP to a separate directory. Copy its complete contents into a new `design-handoff/` directory at the repository root. If that directory already exists, inspect and reconcile it; do not overwrite it blindly.
3. Start or resume Codex from the actual repository root. Paste only the Phase 0 prompt in CODEX_PROMPTS.md. The package contains no app changes and is not intended to be installed as a dependency.
4. Review the audit. Explicitly authorize the next phase, one at a time. No automatic commits, pushes, resets, clean commands, deployment, mainnet or changes to smart contracts. Once the audit identifies the real frontend path, copy approved assets into the existing project's appropriate static asset directory without replacing unrelated files.

## Phase gates
| Phase | Scope | Required evidence before advancing |
|---|---|---|
| 0 | Baseline and source audit | Actual branch/commit, dirty files, commands and outcomes, route/action/state inventory, gaps, safe file plan |
| 1 | Global shell and tokens | Existing four routes and wallet controls intact; correct brand, fonts, test indicator; screenshot and checks |
| 2 | Fund | Existing create/fund/cancel/refund and demo controls preserved; funding review uses actual logic; screenshot |
| 3 | Trade | Existing listing/purchase/cancellation and window logic preserved; no unsupported partial sale; screenshots of market and real confirmation if available |
| 4 | Portfolio | Ownership and custody accurate, original vs acquisition cost distinct; no invented valuation; screenshot |
| 5 | Settle | Authorized result input and payout rules unchanged; receipt from actual evidence; screenshot |
| 6 | Shared UX and responsive | Pending/rejection/error/confirmation states, keyboard focus, responsive screenshots; no optimistic financial state |
| 7 | Final regression | Actual baseline comparison, transaction coverage where safe, protected diff, four-view screenshots and unresolved gaps |

At each phase: report changed files, commands actually run, results, screenshots or precise blocker, unsupported fields/controls, existing behavior preserved and any deviations. Do not claim unexecuted tests passed. Do not advance automatically. Review and commit only on explicit user authorization. Prefer existing scripts and local test environments; do not reset existing DevKit state without permission. Never expose seeds, private keys, secrets or credentials in reports/screenshots.

## Visual acceptance
1440×900 is the principal judging viewport, plus 1280px, 768px and 390px widths. Fund: photographic split hero, metrics when reliable, editorial cards, right panel. Trade: compact heading, 8/4 market/operation split; no trading charts/order book. Portfolio: clear summary, full-width holdings table, certificate detail. Settle: compact heading, settlement center and review panel, receipt. Preserve English product copy, approved geometry, exact tokens, test environment and common shell. Use generated fictional portraits only for appropriate demo identities. If no browser tooling is available, state the gap and give exact manual steps; do not claim visual verification.

## Financial acceptance
USDCx reference asset; ADA network requirements separate. Use existing exact units, precision, rounding, constraints, transaction construction and role checks. No mainnet, real assets, invented data, synthetic tokens or new markets. The baseline of 102 tests / 31 confirmed Yaci DevKit transactions is user-reported and must not be treated as freshly verified. Compare only equivalent tests/scenarios; transaction counts may differ after repeated runs. No mock fallback masquerading as functional data. Keep every pre-existing action accessible.
