# RC28 candidate: administrative municipality-only observation location

This proposal is isolated from TheHub main and production. Its direct parent is current TheHub main `048931c3ae1334ec16ad0d9a0b9ede4cb2958506`. The original frozen `federation_observation.schema.json` SHA-256 was `a34b164d53aac42d15461b384ea9b5c3fe35706131a0ab14b1fb388b170d307a`; this isolated candidate has SHA-256 `e4c2cf98d3d5d34841114d3fd44c421784e245e9f7937851600afca887f6ddf7` (calculated in real CI). The exact byte hash is mirrored in `schemas/FROZEN.sha256`.

## Motivation and identity boundary
The actual pinned Centinelas exporter emits `location: {"municipality":"San Juan"}` for synthetic municipal signals, while the existing TheHub observation schema mandates `lat` and `lon` for *every* present location object. TheHub's municipality correlation helper uses this administrative name directly; its point extractor must return null. A municipality-only name is NOT coordinates, certified polygon containment, municipality ID or canonical identity.

## Candidate change and allowed envelopes
`location` is accepted when it is either (1) a WGS84 point containing both numeric, range-constrained latitude and longitude, optionally a municipality, or (2) a nonempty municipality string with neither latitude nor longitude. Half-points, altitude without a point, empty municipality, bad numerical ranges and null location must fail. No implicit centroid, geometry creation or raw-name normalization.

## Contract and release
The change broadens allowed inputs under a development-only schema; the release process still requires actual full producer-to-Hub package acceptance with pinned exact heads, prior consumer regression and spatial invariants, governance approval, rollback/replay validation, independent security/privacy/evidence QA, and explicit deployment authorization. No active federation producer, production schema, or main branch was modified. New inputs from this candidate are not automatically compatible with deployed Hub instances.

Rollback: delete this isolated branch or return its ref to base after explicit approval and lease check. Restore previous `schemas/FROZEN.sha256` only with the original schema. This is not a certified release.
