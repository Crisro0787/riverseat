# Protocol specification

[**RIVERSEAT MVP specification**](riverseat.md) defines the protocol proposed for the Cardano DevX Hackathon 2026. It covers primary funding, fixed-price secondary trading, and operator-certified settlement with simulated tournaments and test assets.

The [gift-card specification](giftcard.md) describes the generated cardano-init example currently implemented in the repository. Use it as a reference for the existing blueprint and transaction wiring while reviewing the RIVERSEAT design.

## Conventions

- Specifications are human-readable Markdown. The build and test recipes operate on the implementation.
- Describe actors, assets, validators, transaction flows, invariants and acceptance criteria.
- Read the relevant specification before changing a validator or transaction. Update the specification in the same change and flag any discrepancy between the code and protocol intent.
