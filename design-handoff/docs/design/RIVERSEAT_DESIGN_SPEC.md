# RIVERSEAT — Product Design Specification

Version: 1.0 | 2026-12-12 | Cardano DevX Hackathon 2026
Status: Approved creative direction, brand concept, logo, Design System V1, Fund, Trade, Portfolio and Settle concepts. Integrated UX approved. Vector symbol assets, design tokens and editorial image files produced; editorial images approved by the user. Codex implementation prompts prepared; implementation and verification remain pending. This is a living design specification, not an implementation instruction to change contracts.

## 1. Product and guardrails

- Name: RIVERSEAT. Official tagline: **The on-chain market for poker action.**
- Poker staking protocol on Cardano: primary funding, secondary market for tokenized tournament shares, portfolio and on-chain settlement.
- Existing views: Fund, Trade, Portfolio, Settle.
- Existing stack: Aiken and MeshJS. User-reported baseline: 102 passing tests and 31 confirmed Yaci DevKit transactions; not independently re-run in this design phase.
- USDCx is the reference economic asset; ADA serves network requirements. Test assets and simulated scenarios only.
- Preserve existing financial thesis, architecture, contracts, transaction builders, validators, business rules, assets, units, rounding, wallet flows and all existing functionality. Do not introduce synthetic tokens, new markets, order books, price feeds or other unsupported financial mechanisms.
- Inspect the actual frontend and test suite before implementation. Keep any existing functionality even if absent from a mockup. Distinguish design concepts from implemented capabilities. Use actual state and data; no fabricated operational metrics or real-player endorsements.

## 2. Approved brand

- Creative direction: **High Performance Capital**.
- Graphic concept: **The Exchange**.
- Visual positioning: professional specialized financial market with competitive sports editorial personality; not a casino or generic Web3 app.
- Personality: sophisticated, precise, competitive, transparent. Archetype: competitor + strategist.
- References: Linear (software finish), Pendle (financial hierarchy), Triton (competitive editorial photography), Hyperliquid (market clarity), PokerStake (offer structure), Jupiter Poker and Pulse (domain references). References are inspiration, not templates.
- Official product language: English. Proposed editorial headline approved in Fund: **A new market. A new kind of position.**
- Product vocabulary: Fund action. Trade positions. Track ownership. Settle on-chain.

### Logo — approved geometry, no redesign

Approved symbol in original 100 × 100 viewBox. The inner shape is negative space; use an even-odd path for transparent assets, preserving the silhouette.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <path fill="#82A8FF" fill-rule="evenodd" d="M20 20 H58 L80 42 L58 64 H20 L42 42 Z M20 64 H46 L62 80 H36 Z M40 31 H53 L64 42 L53 53 H40 L51 42 Z"/>
</svg>
```

The approved on-dark wordmark is uppercase RIVERSEAT, Space Grotesk bold, spaced lettering. The approved centered composition has the blue mark above the platinum wordmark with the tagline below in Steel. Horizontal logo for navigation; symbol alone for favicon/avatar; dark monochrome on light backgrounds and dark symbol on River Blue for brand signature. Do not change geometry or invent variants. Verify legibility at small sizes and produce actual vector assets during implementation; no font files supplied. Exact original preview used an explicit background-color inner path; verify transparent rendering matches that preview.

## 3. Design system V1.0

### Color tokens

| Token | Hex | Use |
| --- | --- | --- |
| Canvas / Obsidian | #0A0D12 | Main background |
| Surface / Graphite | #121720 | Cards and panels |
| Elevated | #1A212C | Modals and raised panels |
| Border / Slate | #242C38 | Dividers and outlines |
| River Blue | #82A8FF | Brand and primary actions |
| Platinum | #F3F5F7 | Primary text |
| Steel | #A1AAB9 | Secondary text |
| Confirmed | #45D5A0 | Success states |
| Failed | #F07880 | Errors / losses when applicable |
| Pending | #E7B86B | Pending / warning states |

Additional preview-only neutrals: #343D4A for stronger borders, #77818F for disabled text. Validate contrast and focus states before implementation. River Blue is the sole dominant brand accent. Semantic colors are not decoration; pair them with text or icons.

### Typography

| Role | Family | Size |
| --- | --- | --- |
| Display | Space Grotesk | 48px |
| Page title | Space Grotesk | 32px |
| Financial data | IBM Plex Mono | 28px (prominent figures) |
| Section title | Inter | 20px |
| Card title | Inter | 16px |
| Body | Inter | 14px |
| Metadata | Inter | 12px |

Use tabular numerals for comparable financial amounts. Load fonts legally using existing project dependencies or appropriate licensed sources; provide sensible fallbacks.

### Geometry and layout

- Desktop-first with responsive adaptation; dark native UI.
- Horizontal global navigation, not a permanent sidebar. Brand left; Fund, Trade, Portfolio, Settle in consistent order; wallet controls right. Persistent and visible Test environment indicator (not solely a footer).
- Content max width 1440px; desktop 12-column grid; outer margins 32–48px. 4px base spacing: 4, 8, 12, 16, 24, 32, 48, 64px.
- Section gaps 32–48px; card padding 24px; navigation height 72px; borders 1px; button radius 6px; card radius 8px; modal radius 12px.
- Primary buttons River Blue with dark text; secondary outlined; tertiary text links; disabled states clear. Financial inputs show amount and asset explicitly. Avoid glassmorphism, gratuitous gradients, huge radii, generic crypto art and filler charts.
- Transaction states when supported by actual state: Awaiting signature, Transaction submitted, Pending confirmation, Confirmed on-chain, Transaction failed. Use explicit text and icon. Do not show confirmation before actual confirmation.
- Motion: hover/buttons 150ms; panel 220ms; modal 250ms; confirmation 350ms; view transition 200ms. Respect reduced-motion preferences.
- Photography: monochrome sports editorial, directional light, dark backgrounds; competitor portraits, action details, tournament arena. Use licensed or generated fictional player portraits; do not imply real players endorse or use the MVP. No imagery of floating coins, money or casino clichés.

### Signature component: The Action Card

A recognizable representation of a tournament economic position. Fund uses editorial portraits; Trade and Portfolio use denser variants; Settle preserves position identity. Same identifiers and economic terms throughout lifecycle. The mockup uses RS-0001, Alex Morgan, fictional High Roller Championship, 10,000 USDCx buy-in, 1.10x markup, 40% offered, 68% of offered action funded (27.2% total action funded, 12.8% remaining), and 110 USDCx per 1% purely as illustrative arithmetic. Never substitute these for actual protocol values. Clearly distinguish percentage of total action from percentage of offer funded. Use existing integer units and exact calculations, not floating-point mock arithmetic.

## 4. Fund — Primary Market (approved concept)

### Goal and layout

- First impression: premium sports editorial meets a financial market. Show available offers and the purpose of the primary market quickly.
- Desktop target: 1440 × 900. Global nav; compact split hero (headline left, panoramic B&W fictional competitor photography right); market metrics strip; Discover action section; Create offer control; three-column Action Card grid (adapt responsively). Hero must not push market out of the first viewport unnecessarily.
- Hero label: `01 — PRIMARY MARKET`. Headline: `A new market. A new kind of position.` Supporting copy: `Discover tournament action. Fund competitive players. Own tokenized economic rights.` Official tagline and Powered by Cardano may be used.
- Metrics proposed: Active offers, Action funded, Available action. Only show if reliably derivable from existing data, with units and meaning clear; omit unsupported metrics. Earlier example figures (03, 8,740, 12,610) were illustrative, not actual data.
- Action Cards: position/offer ID, player, tournament, buy-in, markup, offered percentage, funding progress, available percentage where applicable, price per 1% action, View action. Explicit asset and funding status; keep progress denominator clear.
- `Create offer` preserves existing creation flow. Offer management, cancellation, refunds and existing admin/demo flows must remain discoverable and functional.

### Funding panel (right-side desktop; responsive equivalent on narrow screens)

- Preserve market context while inspecting a position. Show player/offer identity, original offer terms (buy-in, markup, available action, price per 1% if supported).
- Configure percentage using existing allowed granularity, bounds and exact calculations. Mock slider range 0.1–12.8% and shortcuts 1%, 2%, 5%, 10% were illustrative only; do not implement unless protocol permits. Disable invalid shortcuts and validate against current state.
- Position summary: economic rights percentage, funding amount in USDCx, total before network fees, ADA network requirements shown separately according to the existing transaction logic (including other network requirements if applicable).
- `Review funding` then existing wallet signature and transaction submission/confirmation flows. Do not fabricate fees or guarantee confirmation.
- Confirmation should expose position in Portfolio and existing transaction evidence when available.
- Risk copy: `Tournament returns are not guaranteed. This demonstration uses test assets only.`
- UX flow: Discover → Select → Configure → Review → Sign → Confirm. Include validation, disconnected wallet, cancellation, failure, pending, success, empty and loading states; preserve existing controls and error handling.

## 5. Trade — Secondary Market (approved concept)

### Goal and layout

- Functional flagship: professional fixed-price market, not a speculative trading terminal. Compact geometric hero rather than large photography; small consistent monochrome player portraits.
- Global nav with Trade active. Label `02 — SECONDARY MARKET`; headline `The market for action.` Supporting copy `Trade existing tournament positions. Transfer ownership on-chain.` Hero illustration: two abstract position cards and opposing transfer arrows, River Blue on Graphite.
- Desktop target 1440 × 900: compact header, metric strip, market listings and execution panel. When a listing is selected, use approximately eight columns for market and four for execution panel; responsive equivalent on small screens. Selected row highlighted with River Blue border/elevated surface.
- Metrics: Active listings, Listed action value (sum of active ask prices, not trading volume or valuation), Market type: Fixed price / Atomic exchange. Only derive from existing state; illustrative mock values 03 and 875 USDCx are not real.
- `Market listings` table: player/tournament, stable position/listing identifiers as available, action percentage, total ask price in USDCx, trading window status. Proposed filters: All listings, Pre-tournament, In progress, only where state supports them. `List position` opens existing listing flow. Preserve existing management/cancel controls if available.

### Buy an existing position

- Execution panel shows player/event, trading window, action percentage and existing economic terms. Original buy-in, markup and funding cost where reliably available; distinguish original funding cost from buyer's actual secondary purchase price.
- Seller's ask price, price per 1% action if calculable, difference relative to original funding cost (neutral color; label as premium/discount, not return or appreciation). Total before network fees in USDCx; ADA requirements separately according to existing logic.
- Example for visual reference only: RS-0001, Alex Morgan, fictional High Roller Championship, 2% action, 10,000 USDCx buy-in, 1.10x markup, original funding cost 220 USDCx, ask 240 USDCx, price per 1% 120 USDCx, premium 9.09%. Other illustrative rows: Maya Chen 5% / 300 USDCx; Daniel Cross 3% / 335 USDCx. Never use as actual data.
- `Review purchase` leads to existing review/sign/submit/confirm flow; explain atomic payment and ownership transfer only as supported by actual transaction. Risk copy: `Purchasing a position does not guarantee a tournament return. Test assets only.`
- Respect actual tradable lot size, ownership, asset quantities, validity intervals, permissions and exact arithmetic. Do not enable partial resale unless already supported.

### Sell an existing position

- `List your position.` Select an eligible owned position; display player/event, stable identifier, action percentage and original terms (read-only). Enter a fixed listing price in USDCx using existing allowed precision and bounds.
- Summary: action listed, price per 1%, difference vs. original cost if known, total listing value before applicable costs. Proposed shortcuts At cost / +5% / +10% were approved as conceptual UI conveniences, not valuation recommendations; only render if actual cost and rounding make them valid; no automatic price suggestions or preferential treatment.
- `Review listing` follows existing transaction flow. Clearly disclose original economic terms remain unchanged and a listing does not guarantee sale. Preserve listing cancellation/recovery and any existing controls; handle empty, invalid, pending and error states.

### Signature confirmation: Ownership Transfer

- After verified on-chain confirmation and ownership change only, show `Ownership transferred.` / `Atomic exchange confirmed on-chain.` Visual: seller and buyer panels, position card transferring left-to-right, USDCx payment right-to-left, label `ONE ATOMIC TRANSACTION`. Example 2% and 240 USDCx only for mockup.
- Show original rights preserved and settlement entitlement transferred if confirmed by protocol. Provide `View portfolio` and `View transaction` using real transaction evidence (local details/hash if no explorer). No fabricated confirmation, explorer link or transaction hash. Respect reduced motion; use existing confirmation state and design-system duration.

### Trading windows and continuity

- Separate tournament lifecycle (Funded, Tournament, Finished, Settled; illustrative) from trading eligibility. Trading open (success), restricted (warning), closed (neutral), with explicit text and actual rule-based state. No invented live tournament stacks, prices, odds, countdowns or windows.
- Maintain Action Card identity across Fund and Trade: same underlying economic agreement and identifiers, distinguish offer ID from unique position/listing ID if actual data model does. Fund = original funding, Trade = existing ownership exchange.
- No charts, price history, market depth, order book, implied returns, new markets or contract changes. Preserve all existing listing, execution, trading window and ownership flows. Verify against actual frontend before implementation.

## 5A. Portfolio — Asset Management (approved concept)

### Goal and layout

- Premium asset management: ownership, economic rights and provenance, not a speculative portfolio valuation. Global horizontal navigation with Portfolio active; label `03 — ASSET MANAGEMENT`; headline `Your action. Your ownership.` Supporting copy `Manage your tournament positions and track your economic rights.`
- Desktop target 1440 × 900: compact heading, two-part summary (capital in active positions and supporting counts/payouts), full-width positions table, right-side detail panel on selection. Responsive cards on narrow screens. Maintain global wallet and persistent test environment indicators.
- Summary: `Capital in active positions` based on actual current owner's acquisition costs, not mark-to-market; supporting Active positions, Settled positions, Settled payout where reliable. Do not treat listed positions as additional capital or double-count them; define count scope, and distinguish actual received payouts from merely calculated or claimable payouts.
- `Your positions` with Active, Listed, Settled filters if supported (Listed may be a subset of Active; explicit counts). Columns: position/player and tournament, stable position ID, action percentage, acquisition cost in USDCx, acquisition source (Primary/Secondary), status and View position. Preserve all existing portfolio and wallet-specific controls and flows.
- Illustrative data only: Alex Morgan / RS-0001 / High Roller Championship / 2% / 240 USDCx secondary / in progress; Maya Chen / RS-0002 / European Main Event / 5% / 287.50 USDCx primary / listed; Daniel Cross / RS-0003 / Championship Event / 2.5% / 287.50 USDCx primary / awaiting tournament. Total example acquisition cost 815 USDCx. One illustrative settled position and 450 USDCx payout, not real metrics. Never hard-code into functional UI.

### Signature component: The Position Certificate

- A visual representation of the existing economic position, not a new NFT, token, contract, legal certificate or standalone asset. Graphite surface with thin River Blue border, approved mark, RIVERSEAT wordmark, stable identifier, prominent blue action percentage, player/event, geometric nested rotated-square motif, original funding cost, current owner's acquisition cost, acquisition source, Cardano network. Keep `TEST ASSET` visible.
- Display `Ownership verified` only when actual ownership is verified by existing state; otherwise show appropriate status. For listed/escrowed assets represent custody and economic entitlement accurately according to existing implementation. `List for sale` only if eligible; `View on-chain` with real evidence (local hash/details when no explorer). Preserve other available actions such as settlement/refund/listing management where supported.
- Example position: 2% action, original cost 220 USDCx, acquisition cost 240 USDCx. Distinguish original offer ID from actual unique position/listing IDs as applicable.

### Economics, allocation and provenance

- Position economics separates original funding cost, current owner's acquisition cost, current listing ask if listed, and settlement payout if known. Do not equate asking price with market value or realized profit; omit unsupported market valuation or use an explicit unavailable state. If actual acquisition history is unavailable, say unavailable rather than inferring it from original terms or current ask.
- Optional `Capital allocation` donut by player or tournament based exclusively on reliable actual acquisition costs, not market value. Example 240/815 = 29.4%, 287.50/815 = 35.3%, 287.50/815 = 35.3%. Muted blue/steel segments and legend with values, no false live pricing. Omit if cost data unavailable or unnecessary.
- Optional `Position activity` timeline with actual events: Position issued, Listed on secondary market, Ownership transferred, Tournament in progress, Settlement. Only show verified available event history and distinguish future states from historical events; no fabricated history or timestamps.
- States: Awaiting tournament (neutral), In progress (blue), Listed for sale (amber), Ready to settle (blue), Settled (green), Refunded (neutral). Tournament, listing, ownership/custody and settlement state are distinct dimensions, not one mutually exclusive enum; map to existing protocol state. No implication of live external tournament feed.
- Maintain continuity into Trade and Settle, with existing eligibility/permissions. Handle disconnected wallet, no positions, loading, errors, unknown data, pending and confirmation. No invented market value, historical performance, extra assets, or financial logic.

## 5B. Settle — On-chain Settlement (approved concept)

### Goal and layout

- Institutional financial settlement: trust through verifiable execution, no large photography or promotional distractions.
- Global nav with Settle active. Label `04 — ON-CHAIN SETTLEMENT`; headline `Every position. Every outcome.` Supporting copy `Resolve tournament positions and verify their economic settlement on-chain.`
- Desktop 1440 × 900: compact heading with abstract shield/verification motif, three summary metrics, settlement center on the left and execution/details panel on the right. Responsive stacked equivalent on narrow screens.
- Summary metrics: Ready to settle, Settled positions, Confirmed payouts (USDCx). Only derive from available actual data; define scope and do not conflate calculated, claimable or confirmed payouts.
- Settlement center: Ready to settle, Pending results, Completed filters if supported; player/event, stable position ID, economic rights percentage, recorded tournament prize, calculated payout, status and applicable actions. Keep existing result registration, authorization, payout/claim, refund and administrative actions accessible where implemented. Do not add or change permissions.
- `Review settlement` opens actual position details and uses existing review/sign/submit/confirm logic. Preserve all existing settlement and result-recording operations, including zero-payout behavior if supported.

### Settlement Breakdown

- Show recorded result, economic rights, payout calculated by the existing protocol, acquisition cost and original funding cost separately if available. A simple branching diagram may show the holder's share versus other rights only when it faithfully represents the actual payout rules.
- Mock scenario only: RS-0001 / fictional Alex Morgan / High Roller Championship / 2% / recorded simulated prize 45,000 USDCx / illustrative proportional gross payout 900 USDCx / original cost 220 / current acquisition cost 240. The illustrative formula `prize × 2%` does not establish or change the contract formula. Use existing exact units, rules, arithmetic and rounding. Never assume this example is live data.
- Simulated prize input is a conceptual illustration; actual editable result inputs must follow existing roles, authorization and protocol rules. An ordinary holder must not gain result-editing privileges from the redesign.
- Distinguish result recorded, entitlement calculated, and payout actually confirmed. A confirmed chain transaction does not authenticate an external tournament outcome. No invented oracle, data provider, live tournament feed or verification claim.

### Signature component: The Settlement Receipt

- Visual representation of existing settlement evidence, not an additional token or contract. Graphite surface, thin border, RIVERSEAT mark and wordmark, restrained green confirmation symbol, heading `Settlement complete.` / `Confirmed on-chain` only when actual confirmation and payout state support it.
- Prominent confirmed payout with USDCx label; position ID, player/event, economic rights, acquisition source/cost, payout, gross realized result (payout minus actual acquisition cost, before fees, only when both known). Example 900 payout, 240 acquisition cost, +660 gross result is illustrative only. Do not equate confirmed execution with profitability.
- Blockchain evidence: actual network, hash, status and available transaction details. Copy actual hash and link to actual supported local details/explorer when available; no invented hash or public explorer link for local DevKit. Keep `TEST ASSET` visible. `Return to portfolio` and `View transaction details` as applicable.
- States: Awaiting result (neutral), Ready to settle (blue), Awaiting signature (amber in Settle), Settlement pending (amber), Settlement confirmed (green), Settled — No payout (neutral, if valid), Settlement failed (red). Map to actual lifecycle and permissions, and distinguish valid zero payout from failed or missing result. Resolve the existing shared signature-state convention consistently during implementation (neutral or amber for user action required, never green before confirmation).

## 5C. Integrated UX — approved

### One continuous asset lifecycle

- Global navigation: Fund / Trade / Portfolio / Settle. One shell, one wallet/network indicator, persistent `Test environment` visible even in panels. Preserve current wallet/provider controls and any existing demo tools; never simulate wallet connection or confirmation in functional UI.
- Fund → Portfolio: after actual issuance, expose View portfolio and transaction evidence. Portfolio → Trade: list an eligible owned position with its identity preselected when existing routes/state allow. Trade → Portfolio: after a confirmed purchase, show Ownership Transfer and the new owner's position. Portfolio → Settle: review eligible position, preserving identity. Settle → Portfolio: show confirmed receipt and update available position state after confirmation. These are navigational UX improvements, not new financial actions.
- Use stable real offer/position/listing identifiers and existing transaction evidence. Do not assume a token ID stays identical after transfer/burn/reissuance; keep the economic agreement traceable using the actual data model. Distinguish original funding cost, current acquisition cost, resale ask, calculated payout and confirmed payout; never use one as a substitute for another.

### Shared transaction experience

- Select/configure → Review → Wallet signature → Submitted/pending → Confirmed or failed. Display actual status and transaction ID when available. Keep review terms, rights, USDCx amount, ADA fee/network requirements and recipient/role where exposed by existing logic. Do not invent fees, ETA, minimums or a final state.
- Prevent duplicate submissions using existing in-flight state; show disabled controls with reason, do not blindly resubmit a transaction whose status is unknown. Handle wallet rejection distinctly from transaction failure and refresh/reconcile actual state before enabling retry. Preserve input where safe; no optimistic ownership or payout claims. If user switches wallet/network or relevant data changes, revalidate and require updated review when applicable.
- Empty, loading, disconnected, unsupported network, invalid amount, insufficient balance/network requirements, ineligible/expired position, stale listing, rejected signature, pending and confirmed states should be designed where relevant and supported. Use readable error messages plus existing technical details as appropriate. Never hide an existing admin/demo action just because it is absent in mockups.

### Layout, accessibility and visual QA

- Desktop 1440 × 900 primary review target. Proposed responsive checks: 1280px desktop, 768px tablet, 390px mobile. Adapt to actual app shell: 3-column Fund cards at adequate width, then 2 then 1; tables with responsive cards or controlled horizontal scrolling preserving labels; Trade/Settle split panes stack or open as accessible drawers on small screens. No clipped monetary amounts or unreachable actions.
- Focus-visible outline, keyboard-accessible controls, accessible field labels and validation, proper focus management for dialogs, status text in addition to color, reduced-motion support, and check WCAG AA contrast for normal text and relevant controls. Keep motion restrained, particularly Ownership Transfer and Settlement Receipt; green denotes confirmed execution, not returns.
- Proposed implementation sequence: baseline and UI audit → shared shell/tokens/brand assets → Fund → Trade → Portfolio → Settle → shared states and regression/visual QA. Do not modify validators, financial rules, transaction builders, or tests to fit the redesign. If a proposed UI requires missing data or logic, report the gap and retain the working behavior; omit unsupported metrics rather than fabricate.
- Local brand and editorial assets are included and approved in this handoff. Standalone pixel-perfect screen references are not included. The current written specification captures approved design intent, not pixel-perfect screenshots. Final Codex prompts must explicitly reference baseline commit, source map, approved assets and verification commands discovered in repository.

## 6. Implementation handoff and acceptance criteria

This file is the living source of approved design decisions; update it when final handoff is approved. Before implementation, copy into the actual repository (suggested `docs/design/RIVERSEAT_DESIGN_SPEC.md`) and commit it with the approved design references. Verify exact repo path and baseline commit rather than assuming them. Codex should read this file plus existing source code, not rely on chat history.

1. Audit frontend, routes, existing controls, data and transaction flows. Map each existing action to its redesigned component; identify gaps before changes.
2. Preserve a clean baseline commit. Implement visual changes separately and incrementally, shared components first. Do not overwrite user work or change contracts/financial logic.
3. Use test data clearly identified as such; use existing actual demo state for functional screens.
4. Verify responsive layout, keyboard/focus, contrast, empty/loading/error/pending states, exact display of ADA and USDCx, and all existing interactions.
5. Re-run available test suite and relevant demo transactions; report actual results compared with the baseline. Do not claim 102 tests or 31 transactions were revalidated unless actually verified.
6. Capture screenshots of all four implemented views and compare against approved references. Report deviations and blockers explicitly.

## 7. Approval record

| Decision | State |
| --- | --- |
| High Performance Capital | Approved |
| The Exchange | Approved |
| Existing logo geometry and visual direction | Approved |
| Design System V1.0 | Approved |
| Fund conceptual design and UX | Approved |
| Trade detailed design | Approved |
| Portfolio detailed design | Approved |
| Settle detailed design | Approved |
| Integrated UX | Approved |
| Vector assets and design tokens | Produced; wordmark font verification pending |
| Editorial assets | Produced; approved |
| Codex implementation prompts | Prepared; not executed |
| Repository implementation / verification | Not started in design conversation |

Mockups and visual concepts were created in conversation, not exported as pixel-perfect screenshots. The written specification captures their intent and details; later implementation needs actual frontend inspection and final visual review.

## 8. Asset package v1.0

- Exact approved symbol geometry is preserved in transparent SVGs (even-odd negative space). Favicon PNGs are rasterized at 16, 32, 64 px.
- Wordmark SVGs retain live text; Space Grotesk and Inter are not bundled and final rendering must be verified with the intended fonts installed. No font files included.
- The package includes `docs/design/DESIGN_TOKENS.json`. Four generated grayscale WebP assets included: one 1680×720 hero and three 800×600 player images cropped from panoramic compositions; see `assets/editorial/README.md`. Editorial visual direction and images approved by the user. No source repository changes or test reruns performed.


## 9. Implementation handoff v1.0

Read IMPLEMENTATION_PLAN.md and CODEX_PROMPTS.md in this directory. Import the package into a separate `design-handoff/` directory at the repository root after recording the pre-import git state. Do not blindly merge the packaged assets into existing paths. Phase 0 is read-only with respect to tracked app source. All other phases require explicit user authorization, one at a time.
