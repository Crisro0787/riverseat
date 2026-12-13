# RIVERSEAT — Codex prompts v1.0

Paste only one phase at a time in Codex from the repo root. Phase 0 is the only initial instruction. Later phases must be expressly approved. The prompts are in English; report findings in Spanish if convenient.

## Phase 0 — Audit

```text
RIVERSEAT — PHASE 0 ONLY: READ-ONLY FRONTEND AND BASELINE AUDIT

Read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `design-handoff/docs/design/DESIGN_TOKENS.json`, `design-handoff/docs/design/IMPLEMENTATION_PLAN.md`, `design-handoff/docs/design/CODEX_PROMPTS.md` and `design-handoff/assets/editorial/README.md`. Read any applicable AGENTS.md and project docs.

Do not modify application source, contracts, transaction logic, tests, configuration, dependencies or Git history. Do not start the redesign. Do not reset or overwrite any local work, run destructive commands, push or deploy. Inspect the repository and:
1. Report actual root, branch, HEAD, recent relevant commits and dirty/untracked files; distinguish imported design files from pre-existing changes. Check whether a known-good MVP backup commit can actually be identified; if uncertain report the blocker, do not create one automatically.
2. Identify frontend framework, package manager, routes, entry points, existing styling, static assets, wallet/provider, demo tooling, state/data sources, transaction handlers/builders and relevant Aiken/MeshJS boundaries. List file paths.
3. Map each existing user/admin/demo action and status in Fund, Trade, Portfolio and Settle to its proposed design component; include cancellation, refunds, result entry, listing management, signing and confirmations if present. Identify roles, exact amount units/granularity, network settings, and existing data provenance. Identify unsupported fields, metrics and states, especially acquisition cost/history, trading windows and actual payout evidence.
4. Discover exact existing commands for build, lint/typecheck, tests, app startup and local DevKit integration. Run non-destructive available checks where safe, with existing dependencies. Do not install or reset services without approval. Do not submit transactions unless existing disposable test procedures can be verified safe and separately authorized; report what is not run. The stated 102 tests and 31 confirmed Yaci DevKit transactions are historical user-reported figures, not results of this audit.
5. If existing app and browser tools are available, capture current screenshots of all four views at 1440×900; report what was actually captured. No secrets in screenshots. Otherwise give exact manual capture steps and blocker.
6. Propose a minimal file-by-file Phase 1 plan including approved asset destination and likely protected paths. Identify risks, gaps and any decision required before editing. Return the audit in the conversation (or a new non-source report only if explicitly authorized). Stop and wait for approval of Phase 1. Do not change any application files.
```

## Phase 1 — Foundation

```text
RIVERSEAT — PHASE 1 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only the approved shared foundation (spec sections 2–3). Establish tokens in the existing style system, exact approved symbol/wordmark and favicon, Space Grotesk / Inter / IBM Plex Mono with sensible fallbacks and legal existing font resources, native dark shell, 72px horizontal desktop navigation, four existing routes, wallet/network controls and persistent Test environment indicator. Use 1440px content maximum, 4px grid, 6/8/12px radii. Keep all old screen functionality visible. Check logo at 16/32px, font rendering and contrast; capture shell/current views at 1440×900. Do not redesign individual views yet.
```

## Phase 2 — Fund

```text
RIVERSEAT — PHASE 2 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only Fund (spec section 4): split compact editorial hero using `fund-hero.webp`, exact approved copy, reliable metrics, Discover action, three-column responsive Action Cards, existing Create offer and management/cancel/refund/demo operations. Use approved portraits only for matching fictional demo identities, otherwise neutral placeholder. Show buy-in, markup, action offered and progress denominator clearly. Right-side details/funding panel or accessible mobile equivalent; use existing allowed quantities, exact arithmetic, ADA requirements and review/sign/submit/confirm logic. No new slider granularity, fake totals or unsupported metrics. Verify create/fund/cancel/refund pathways as available and capture market and review panel.
```

## Phase 3 — Trade

```text
RIVERSEAT — PHASE 3 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only Trade (spec section 5): compact geometric header, fixed-price listings with small consistent portraits, reliable metrics, eight/four-column market and execution panel at desktop. Preserve original rights, distinguish cost and ask, neutral premium/discount, valid trading window, eligible lot and listing controls. Use existing purchase/list/cancel handlers and permissions. Build Ownership Transfer visual only after actual confirmation and verified change of ownership. Never invent a transaction hash or market history. Capture market and purchase/list panels; capture confirmed state only if actually verified in safe existing demo workflow.
```

## Phase 4 — Portfolio

```text
RIVERSEAT — PHASE 4 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only Portfolio (spec section 5A): acquisition-cost summary only if reliable, full-width holdings table, responsive detail panel and Position Certificate (visual representation only). Distinguish custody/ownership, listing status, tournament lifecycle and settlement. Display actual original cost, current owner's cost, ask and confirmed payout separately where known; no market valuation or invented history. Optional allocation chart/timeline only with reliable data. Keep all wallet and position operations and link to eligible Trade/Settle workflows. Capture dashboard and certificate.
```

## Phase 5 — Settle

```text
RIVERSEAT — PHASE 5 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only Settle (spec section 5B): compact institutional header, settlement center, selected review panel, breakdown derived strictly from existing contract/business rules, and Settlement Receipt based on actual confirmation. Preserve every existing result-recording, role-gated, settlement and refund operation. Do not grant holders result-entry permission or introduce external oracle/verification. Distinguish recorded simulated result, calculated entitlement and confirmed payout; handle zero payout where supported. Use actual network and transaction evidence, no fictitious hash/explorer. Capture center, review and actual confirmed receipt if safely available.
```

## Phase 6 — Integrated UX

```text
RIVERSEAT — PHASE 6 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Implement only cross-view consistency and accessibility (spec section 5C). Reuse existing transaction states: review, wallet signature, submitted/pending, confirmed, rejected/failed; preserve unknown state and reconcile before retry, prevent duplicates, use actual wallet/network state. Add contextual transitions only when supported. Ensure keyboard/focus, accessible dialogs and labels, semantic status text, contrast, reduced motion, responsive layout at 1440×900, 1280, 768 and 390 widths. Never hide existing admin/demo controls. Capture all four views and key responsive examples; report untestable states.
```

## Phase 7 — Verification

```text
RIVERSEAT — PHASE 7 ONLY

Before doing anything, read `design-handoff/docs/design/RIVERSEAT_DESIGN_SPEC.md`, `DESIGN_TOKENS.json`, `IMPLEMENTATION_PLAN.md` and `design-handoff/assets/editorial/README.md` (the latter three paths are relative to their respective package folders). Read the Phase 0 audit and prior phase reports if available; inspect the actual repository and applicable AGENTS.md. Execute ONLY the named phase. Preserve all current functionality, the Cardano test-only environment, Aiken validators, financial formulas, asset units, transaction builders, signing, role permissions and existing tests. No synthetic tokens, new markets, order books, price feeds, fake operational data, mainnet, destructive Git operations, automatic commit/push or unrelated refactors. Use the approved local assets; no redesign of logo. Missing data or capability: omit unsupported optional UI or keep existing behavior and document the gap; never invent it. Reuse existing stack and components; no new dependency without a concrete need and user approval. Run the relevant discovered checks. Report changed files, exact commands/results, screenshots or blocker, and deviations. Stop after this phase for review.

Do not start new design or features. Compare final diff against verified baseline; report any protected file changes, inspect every mapped existing action and run actual discovered build/lint/typecheck/test commands. Use only authorized disposable local Yaci DevKit scenarios to verify end-to-end Fund → Trade → Portfolio → Settle plus cancellation/refund, invalid inputs, rejected signature and zero payout where supported. Do not assume historic transaction counts will match; report actual tests, failures, transaction evidence and unverified scenarios. Capture final four desktop screenshots and responsive examples, compare to design spec, list visual deviations and blockers. If failures occur, report and propose focused fixes; do not modify contracts/tests to manufacture success. Stop for user acceptance; no automatic commit, push or deployment.
```
