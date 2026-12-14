# ADR 0019 — Infrastructure obsolescence registry ownership proposal (PR-IOM)

- **Status:** Proposed — **NOT ACCEPTED**
- **Date:** 2026-12-08
- **Authority:** TheHub federation architecture; this document does not grant a new permission.
- **Source work:** `aguayluz-pr` PR #441 (baseline, merge `4f98753743505a12ffdbe052a89563e14f178337`) and PR #469 (v0.2, merge `da4c0c3d4eb29f0b24e759455c5991d45c9ad3d9`).
- **Non-binding precedents:** [ADR 0009](0009-persistent-federation-identity-authority.md), [ADR 0013](0013-landfill-registry-ownership-proposal.md) and [ADR 0018](0018-moneysweep-financial-intelligence-domain-boundaries-proposal.md) are Proposed, not ratified.
- **Machine-readable form:** [`docs/governance/infrastructure_obsolescence_ownership_proposal.v1.json`](../governance/infrastructure_obsolescence_ownership_proposal.v1.json), checked by `tests/test_infrastructure_obsolescence_ownership_proposal.py`.

## Problem and decision boundary

The Puerto Rico Infrastructure Obsolescence Master (PR-IOM, execution vector `PR-IOM-001`)
asks which obsolete components in Puerto Rico's electricity and water systems can be
replaced, refurbished, remanufactured or retrofitted. AguaYLuz now holds an evidence package
in `research/pr_iom_v0_1/`:
- source receipts;
- a component record schema (`schemas/pr-iom/v0.1/`);
- candidate component records, every one held at `O0_UNVERIFIED`.

The investigation needs facts that other producers own: spatial bindings, procurement and
funding, and docket monitoring. TheHub has no decision on which producer owns which part.
No producer can settle that on its own.

The following **candidate partition is submitted for review only**:

- **AguaYLuz (candidate registry producer):** the component obsolescence registry, its
  taxonomy, status codes and replacement-strategy codes, source receipts, and replacement
  status observations. A component's identity, manufacturer and production status must be
  proven per record from a primary source. A component named only by plant or substation is
  not bound to an asset identity.
- **Spiderweb (spatial producer):** relationships between registry components and geographic
  assets (`LOCATED_AT`, `SERVES`), defaulting to `CANDIDATE_NOT_IDENTITY`. This requires
  asset and component types that Spiderweb's hub-facing schemas do not yet have.
- **MoneySweep:** procurement contracts, awards, vendors and federal funding (for example
  FEMA project 673691 / PW 10710). MoneySweep consumes component identities from AguaYLuz and
  does not keep a component registry. This is consistent with ADR 0018's candidate rule, which
  is itself still Proposed.
- **Centinelas:** monitoring regulator dockets and procurement announcements for new
  obsolescence, spare-parts and replacement filings.
- **TheHub:** cross-producer coordination, validation and evidence-promotion gates under
  accepted policy. Persistent identity equality (ADR 0009) remains proposed.
- **Mucaro-AI:** adjacent only (not a core member under ECPAF v2.1). It may assist document
  extraction but owns no record.

## Mandatory acceptance criteria before ratification

1. A named TheHub architecture owner decides the partition above. This draft is not approval.
2. Authoritative sources are proven per component record, with contradictions preserved.
   Name-only or proximity-only matches never establish identity.
3. Source bytes are frozen with SHA-256 receipts. Raw operator documents stay out of the
   repositories; operator-restricted records are never published.
4. Duplicate controls are checked against Spiderweb's boundary, MoneySweep's finance
   ownership (ADR 0018) and Centinelas's monitoring scope.
5. A licensed engineer reviews before any record moves past `O0_UNVERIFIED` or any
   replacement strategy is recommended (PR-IOM step 27).
6. Repository-specific reviews, exact-head CI, security and GUI checks, qualified merge,
   merged-head replay, consumer pin reconciliation and TheHub LOCKSTEP all pass before any
   release claim.

## Explicit non-effects

This proposal does not:
- create a canonical registry, add a development vector or change `registry/producers.yaml`;
- change any schema or frozen manifest, or authorize identity merges;
- transfer source ownership, or enable promotion, release or deployment.

Any missing approval, source or check remains `OPEN`/`BLOCKED`/`UNVERIFIED`. Certification
remains **WITHHELD**.
