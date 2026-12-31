"""Ingest a Hub aggregate into the server entity store (``data/hub.db``).

The aggregation pipeline (``hub aggregate`` / ``hub correlate``) writes canonical
JSONL streams to ``data/aggregate/``. The FastAPI server
(``server/backend/main.py``) reads a generic SQLite document store at
``data/hub.db`` and, until now, only ever saw the ``Programs`` rows it seeds from
the registry. Nothing connected the two halves.

This module is that bridge. It loads each aggregate stream into a store
collection keyed by the row's canonical id, so a running server serves the live
federation graph at ``/api/entities/<Collection>`` instead of a static snapshot.

Design notes:

* **Idempotent.** Re-ingesting the same aggregate replaces rows in place
  (``INSERT OR REPLACE`` on the ``(entity_type, entity_id)`` primary key) — no
  duplicates, stable counts. A row keeps the ``created_date`` it was first stored
  with; only ``updated_date`` moves on each ingest.
* **No server process required.** The bridge writes ``data/hub.db`` directly with
  the *same* DDL as ``server/backend/main.py::_init_db``, so the store and this
  bridge can never diverge; the server picks the rows up on its next read.
* **Canonical, lossless.** The full canonical row (including the aggregate's
  ``_producers`` provenance array) is stored verbatim in the JSON ``data`` column;
  only the store's own keys are added: ``id``, which the server's reads and
  mutations key off, and the ``created_date`` / ``updated_date`` pair.

Stream -> collection naming is a single module constant (``STREAM_TO_COLLECTION``)
so the frontend-facing retarget (Phase 2: map onto the UI's per-domain collection
names/fields) is a one-spot edit.

Every stage (canonical streams, the CrossoverLinks projection, the per-domain UI
aliases) reduces to the same shape: a collection name plus ``(id, payload)``
pairs to upsert. Phase 3 pulls that shape out into one shared skeleton
(``_ingest_pairs``) so each stage is just a producer of pairs feeding it.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from ._schemas import STREAM_ID_FIELD

# Store DDL — kept byte-identical to server/backend/main.py::_init_db.
_SCHEMA = """
    CREATE TABLE IF NOT EXISTS entities (
        entity_type TEXT NOT NULL,
        entity_id   TEXT NOT NULL,
        data        TEXT NOT NULL,
        updated_at  TEXT NOT NULL,
        PRIMARY KEY (entity_type, entity_id)
    )
"""

# Aggregate stream (file stem) -> store collection name (entity_type).
STREAM_TO_COLLECTION: Dict[str, str] = {
    "sources": "Sources",
    "entities": "Entities",
    "relationships": "Relationships",
    "funding_awards": "FundingAwards",
    "transactions": "Transactions",
    "observations": "Observations",
    "alerts": "Alerts",
    "source_monitors": "SourceMonitors",
    "correlations": "Correlations",
}

# The field holding each stream's deterministic id. correlations.jsonl rows are
# canonical federation_relationship rows, so they key off relationship_id.
_ID_FIELD: Dict[str, str] = {**STREAM_ID_FIELD, "correlations": "relationship_id"}

# graph_summary.json lands as a single row in this collection (Dashboard counts).
_SUMMARY_COLLECTION = "FederationSummary"
_SUMMARY_ID = "graph_summary"

# Source monitor (ADR 0013). Every producer reports its sources in the
# `source_monitors` federation stream with a per-source last_success_at. The
# canonical rows land in SourceMonitors via STREAM_TO_COLLECTION, and
# project_source_monitors() projects them into the MonitoredSources collection the
# UI reads. MonitoredSources is replaced wholesale on ingest, so a source dropped
# from a producer leaves the hub. (ADR 0012's hub-side registry reader, `hub
# source-monitor`, was retired once the last producer emitted the stream.)
SOURCE_MONITORS_STREAM_FILE = "source_monitors.jsonl"
MONITOR_COLLECTION = "MonitoredSources"
MONITOR_SUMMARY_COLLECTION = "SourceMonitorSummary"
MONITOR_SUMMARY_ID = "source_monitor_summary"
MONITOR_SUMMARY_SCHEMA_VERSION = "prii_source_monitor_v1"

# Producers expected to report through the source_monitors stream. Hub-owned, so a
# producer missing from an aggregate's stream is a visible gap rather than a silent
# absence. Keep in step with registry/producers.yaml.
MONITOR_STREAM_PRODUCERS: Tuple[str, ...] = (
    "aguayluz-pr",
    "centinelas-pr",
    "moneysweep-pr",
    "ovnis-pr",
    "skywatcher-pr",
    "spiderweb-pr",
)
MONITOR_STREAM_GAP_ERROR = (
    "reports through the source_monitors stream, but this aggregate has no rows from it"
)

# ── Phase 2: frontend-facing CrossoverLinks projection ────────────────────────
# The Crossover Workspace (server/frontend/src/lib/crossover.js) is explicit-only:
# it renders the "CrossoverLinks" collection. Phase 1 above loads the canonical
# `correlations` stream verbatim into "Correlations"; this projects those rows
# into the workspace's display shape and curates the volume so the frontend's
# bounded page (useEntityData caps at _CROSSOVER_CAP) shows the strongest links.
_CROSSOVER_COLLECTION = "CrossoverLinks"
_CROSSOVER_CAP = 500

# producer program_id -> crossover-config.js CROSSOVER_MODULES string.
_PRODUCER_MODULE: Dict[str, str] = {
    "aguayluz-pr": "AguaYLuz-PR", "ovnis-pr": "Ovnis-PR", "moneysweep-pr": "MoneySweep-PR",
    "spiderweb-pr": "Spiderweb-PR", "skywatcher-pr": "Skywatcher-PR", "centinelas-pr": "Centinelas-PR",
}
# correlate relationship_type -> crossover-config.js correlation_type.
_CROSSOVER_TYPE: Dict[str, str] = {
    "spatial_proximity": "Geography", "spatial_correlation": "Geography",
    "temporal_proximity": "Temporal", "temporal_correlation": "Temporal",
    "entity_correlation": "Entity",
}
# aguayluz is the dense side we collapse AGAINST; spatial links dedupe to the
# nearest cross-producer match per one of these (minority) entities, otherwise
# municipality-centroid geocoding explodes them (one case ~ thousands of assets).
_MINORITY_PRODUCERS = {"ovnis-pr", "spiderweb-pr", "skywatcher-pr", "centinelas-pr", "moneysweep-pr"}


def _first_producer(entity: Dict[str, Any]) -> str:
    ps = entity.get("_producers") or []
    return str(ps[0]) if ps else ""


def _crossover_band(score: float) -> str:
    return "High" if score >= 70 else "Medium" if score >= 40 else "Low"


def project_crossover_links(aggregate_dir: str | Path) -> List[Tuple[str, Dict[str, Any]]]:
    """Reshape ``correlations.jsonl`` into the explicit CrossoverLinks the workspace reads.

    Curation: keep every entity-name correlation; collapse spatial/temporal links
    to the single nearest cross-producer match per minority-producer entity; cap
    the total to ``_CROSSOVER_CAP`` by descending confidence. Returns
    ``(crossover_id, payload)`` pairs; empty if there is no correlations stream.
    """
    agg = Path(aggregate_dir)
    corr_path = agg / "correlations.jsonl"
    if not corr_path.exists():
        return []
    ent_path = agg / "entities.jsonl"
    ents = {e["entity_id"]: e for e in _read_jsonl(ent_path)} if ent_path.exists() else {}

    name_links: List[Dict[str, Any]] = []
    spatial_best: Dict[str, Dict[str, Any]] = {}
    for r in _read_jsonl(corr_path):
        if r.get("relationship_type") == "entity_correlation":
            name_links.append(r)
            continue
        a, b = r.get("source_entity_id"), r.get("target_entity_id")
        key = a if _first_producer(ents.get(a, {})) in _MINORITY_PRODUCERS else b
        conf = r.get("confidence") or 0
        if key is not None and (key not in spatial_best or conf > (spatial_best[key].get("confidence") or 0)):
            spatial_best[key] = r

    curated = name_links + list(spatial_best.values())
    curated.sort(key=lambda r: r.get("confidence") or 0, reverse=True)

    out: List[Tuple[str, Dict[str, Any]]] = []
    for r in curated[:_CROSSOVER_CAP]:
        a = ents.get(r.get("source_entity_id"), {})
        b = ents.get(r.get("target_entity_id"), {})
        score = round((r.get("confidence") or 0) * 100)
        sm = _PRODUCER_MODULE.get(_first_producer(a), "Hub")
        tm = _PRODUCER_MODULE.get(_first_producer(b), "Hub")
        cid = r.get("relationship_id") or f"xover_{r.get('source_entity_id')}_{r.get('target_entity_id')}"
        basis = r.get("match_basis")
        out.append((cid, {
            "crossover_id": cid,
            "source_module": sm, "target_module": tm,
            "source_record_id": r.get("source_entity_id"),
            "target_record_id": r.get("target_entity_id"),
            "source_label": a.get("name") or r.get("source_entity_id"),
            "target_label": b.get("name") or r.get("target_entity_id"),
            "related_modules": sorted({sm, tm}),
            "correlation_type": _CROSSOVER_TYPE.get(r.get("relationship_type") or "", "Other"),
            "status": "Candidate",
            "confidence_score": score,
            "confidence_band": _crossover_band(score),
            "rationale": r.get("explanation", ""),
            "matching_criteria": [basis] if basis else [],
            "source_ids": [],
            "evidence_tier": None,
            "created_from": "hub correlate",
        }))
    return out


# ── Phase 3: best-effort per-domain page collections ──────────────────────────
# The per-producer PAGES read rich per-domain collections. The canonical aggregate
# only carries id / name / entity_type / confidence / location / _producers, so this
# is a BEST-EFFORT projection: real entity lists + coordinates, with the rich fields
# the canonical lacks (municipality name, amounts, dates, operator, …) left null.
# GraphNodes/GraphEdges/UnifiedSources are NOT this function's job — the generic
# _UI_PROJECTIONS pass below already covers every producer's entities/relationships.
# Collections with no canonical source (witness/risk/anomaly records and the
# governance ledgers) are intentionally NOT populated here. AirspaceEvents maps
# skywatcher, but that producer currently exports a synthetic-only package, so the
# collection stays empty until skywatcher ships a real FR24 capture.
_LEDGER_CAP = 500

# (producer program_id, canonical entity_type) -> per-domain collection.
_PRODUCER_LEDGER: Dict[Tuple[str, str], str] = {
    ("aguayluz-pr", "utility_asset"): "InfrastructureAssets",
    ("ovnis-pr", "uap_case"): "UnifiedCases",
    ("moneysweep-pr", "recipient"): "Vendors",
    ("moneysweep-pr", "contract"): "Contracts",  # sparse (a few canonical contract entities); rich contract fields pending
    ("skywatcher-pr", "airspace_observation"): "AirspaceEvents",
    ("centinelas-pr", "public_matter"): "PublicMatters",
}
# UnifiedCases also back the Ovnis page's PatternObservations view.
_LEDGER_ALIAS: Dict[str, str] = {"UnifiedCases": "PatternObservations"}


def _ledger_row(e: Dict[str, Any]) -> Tuple[str, Dict[str, Any]]:
    """One canonical entity -> a per-domain page row (best-effort, generous aliases)."""
    eid = str(e["entity_id"])
    loc = e.get("location") or {}
    attrs = e.get("attributes")
    attrs = attrs if isinstance(attrs, dict) else {}
    name = e.get("name")
    etype = e.get("entity_type")
    payload: Dict[str, Any] = {
        "id": eid, "entity_id": eid,
        # id aliases the various page components key on:
        "asset_id": eid, "vendor_id": eid, "event_id": eid,
        "case_id": eid, "pattern_id": eid, "contract_id": eid, "matter_id": eid,
        "name": name, "title": name, "label": name or eid,
        "normalized_name": e.get("normalized_name"), "summary": e.get("normalized_name"),
        # type aliases (source-of-truth is entity_type):
        "entity_type": etype, "asset_type": etype, "event_type": etype,
        # band the raw 0–1 confidence into the same Low/Medium/High vocabulary the
        # generic UI projections use (_conf01_band), so a row reads consistently
        # across collections; keep the raw score too.
        "confidence": _conf01_band(e.get("confidence")),
        "confidence_score": e.get("confidence"),
        "latitude": loc.get("lat"), "longitude": loc.get("lon"),
        "source_id": e.get("source_id"), "_producers": e.get("_producers"),
        # rich, operator-facing fields carried through the canonical export in the
        # entity's `attributes` block (producers that emit them — e.g. aguayluz-pr —
        # populate these columns; producers that don't leave them None).
        "municipality": loc.get("municipality") or attrs.get("municipality"),
        "region": attrs.get("region"),
        "status": attrs.get("status"),
        "sensitivity": attrs.get("sensitivity"),
        "award_amount": attrs.get("award_amount"), "award_date": attrs.get("award_date"),
        "event_date": attrs.get("event_date"),
        "operator": attrs.get("operator"),
        "owner_agency": attrs.get("owner_agency"),
        "evidence_tier": attrs.get("evidence_tier"),
        "review_status": attrs.get("review_status"),
    }
    return eid, payload


def _ledger_collection(e: Dict[str, Any]) -> Optional[str]:
    """The ledger collection for an entity, checking every contributing producer.

    ``_producers`` is a sorted set (aggregate.py), not an owner-ordered list, so a
    multi-producer row (e.g. a recipient both centinelas-pr and moneysweep-pr
    contributed) can't just check index 0 — that misses the mapping if the
    alphabetically-first producer isn't the one ``_PRODUCER_LEDGER`` maps.
    """
    etype = str(e.get("entity_type") or "")
    for p in e.get("_producers") or []:
        collection = _PRODUCER_LEDGER.get((str(p), etype))
        if collection:
            return collection
    return None


def project_producer_collections(aggregate_dir: str | Path) -> Dict[str, List[Tuple[str, Dict[str, Any]]]]:
    """Best-effort projection of canonical entities into the per-producer page collections.

    Maps ``(producer, entity_type) -> collection`` for any producer on the row, keeps
    real (non-synthetic) rows with a canonical id, prefers geocoded + high-confidence,
    caps ``_LEDGER_CAP`` per collection. Returns ``{collection: [(entity_id, payload), ...]}``.
    """
    agg = Path(aggregate_dir)
    ent_path = agg / "entities.jsonl"
    if not ent_path.exists():
        return {}

    buckets: Dict[str, List[Dict[str, Any]]] = {}
    for e in _read_jsonl(ent_path):
        if e.get("synthetic") or not e.get("entity_id"):
            continue
        collection = _ledger_collection(e)
        if not collection:
            continue
        buckets.setdefault(collection, []).append(e)

    out: Dict[str, List[Tuple[str, Dict[str, Any]]]] = {}
    for collection, rows in buckets.items():
        rows.sort(
            key=lambda e: (((e.get("location") or {}).get("lat") is not None), e.get("confidence") or 0),
            reverse=True,
        )
        projected = [_ledger_row(e) for e in rows[:_LEDGER_CAP]]
        out[collection] = projected
        alias = _LEDGER_ALIAS.get(collection)
        if alias:
            out[alias] = projected

    return out


# Alert modules that put a specific water asset's service continuity at risk.
_CONTINUITY_ALERT_MODULES = {"CONTAMINATION", "HYDRO_OPS", "DAM_SAFETY", "POWER_OPS"}
# Only alerts in a live lifecycle state imply a *current* risk; closed/rejected/draft
# alerts must not surface as active continuity risks.
_ACTIVE_ALERT_STATUS = {"active", "validated"}
# Canonical 0-5 alert severity -> the UI's Low/Medium/High/Critical vocabulary.
_SEVERITY_BAND = {0: "Low", 1: "Low", 2: "Medium", 3: "High", 4: "Critical", 5: "Critical"}


def _is_aguayluz(row: Dict[str, Any]) -> bool:
    """True if aguayluz-pr contributed this row. ``module`` is a producer-defined
    string, so scope water projections by provenance, not module name alone."""
    return "aguayluz-pr" in (row.get("_producers") or [])


def project_continuity_risks(aggregate_dir: str | Path) -> List[Tuple[str, Dict[str, Any]]]:
    """Derive the AguaYLuz Continuity Risks collection from canonical streams.

    A water asset's service continuity is at risk when either:

    * it depends on the grid — the producer emits a water -[energized_by]-> power
      relationship (from the water<->power crosswalk); or
    * an asset-anchored alert (CONTAMINATION/HYDRO_OPS/DAM_SAFETY/POWER_OPS with an
      ``entity_id``) is active against it.

    This is computed Hub-side from the aggregate (relationships + alerts + entities);
    no new producer stream is required. Returns ``(risk_id, payload)`` pairs shaped
    for the Continuity Risks EntityLedger.
    """
    agg = Path(aggregate_dir)
    ent_path = agg / "entities.jsonl"
    if not ent_path.exists():
        return []  # nothing to join against
    ents = {e["entity_id"]: e for e in _read_jsonl(ent_path) if e.get("entity_id")}

    out: List[Tuple[str, Dict[str, Any]]] = []

    def _name(eid: Optional[str]) -> Optional[str]:
        e = ents.get(str(eid)) if eid else None
        return e.get("name") if e else None

    # Power-dependency risks from `energized_by` relationships.
    rel_path = agg / "relationships.jsonl"
    if rel_path.exists():
        for r in _read_jsonl(rel_path):
            if r.get("relationship_type") != "energized_by":
                continue
            water_id, power_id = r.get("source_entity_id"), r.get("target_entity_id")
            if not water_id or water_id not in ents:
                continue
            loc = ents[water_id].get("location") or {}
            risk_id = f"risk_dep_{water_id}"
            out.append((risk_id, _nonnull({
                "id": risk_id, "risk_id": risk_id,
                "asset_id": str(water_id), "related_asset_id": str(power_id) if power_id else None,
                "name": _name(water_id), "title": _name(water_id),
                "risk_type": "Dependency", "dependency_type": "WaterToPower",
                "severity": "High",  # a grid outage takes the asset offline
                "confidence": _conf01_band(r.get("confidence")),
                "summary": f"Depends on grid feed from {_name(power_id) or power_id} "
                           "(spatial proxy — confirm feeder).",
                "latitude": loc.get("lat"), "longitude": loc.get("lon"),
                "municipality": loc.get("municipality"),
                "_producers": ents[water_id].get("_producers"),
            })))

    # Asset-anchored alert risks (only alerts that name a specific entity).
    alert_path = agg / "alerts.jsonl"
    if alert_path.exists():
        for a in _read_jsonl(alert_path):
            module = a.get("module")
            asset_id = a.get("entity_id")
            if module not in _CONTINUITY_ALERT_MODULES or not asset_id or asset_id not in ents:
                continue
            if not _is_aguayluz(a):
                continue  # another producer's like-named module is not a water risk
            if a.get("status") not in _ACTIVE_ALERT_STATUS:
                continue  # closed/rejected/draft alerts are not current risks
            loc = (ents[asset_id].get("location") or {}) or (a.get("location") or {})
            risk_id = f"risk_alert_{a.get('alert_id')}"
            sev = a.get("severity")
            out.append((risk_id, _nonnull({
                "id": risk_id, "risk_id": risk_id, "asset_id": str(asset_id),
                "name": _name(asset_id), "title": _name(asset_id),
                "risk_type": "Outage" if module == "POWER_OPS" else "Capacity",
                "severity": _SEVERITY_BAND.get(sev if isinstance(sev, int) else -1, "Medium"),
                "confidence": _conf01_band(a.get("confidence")),
                "summary": f"{module} alert active against this asset.",
                "latitude": loc.get("lat"), "longitude": loc.get("lon"),
                "municipality": loc.get("municipality"),
                "_producers": ents[asset_id].get("_producers"),
            })))

    return out[:_LEDGER_CAP]


# Alert module -> the AguaYLuz feed's utility-domain label. Must be one of the
# feed's recognized DOMAINS (Water/Power/Wastewater/Hydrology) — the Water Events
# KPI counts utility_domain == "Water", so contamination maps to Water (not a new
# label the KPI and manual-entry select would miss).
_MODULE_DOMAIN = {
    "CONTAMINATION": "Water", "HYDRO_OPS": "Hydrology",
    "DAM_SAFETY": "Hydrology", "POWER_OPS": "Power",
}


def project_livefeed(aggregate_dir: str | Path) -> List[Tuple[str, Dict[str, Any]]]:
    """Project aguayluz water alerts into the AguaYLuz feed's ``LiveFeedItems``.

    The feed component reads ``LiveFeedItems`` scoped to ``module == "AguaYLuz-PR"``.
    Historically only manual entries populated it; this surfaces the real,
    federation-exported water alerts (SDWIS/reservoir/dam) in the same feed. Rows
    are marked ``Verified`` (federation-sourced, not a manual promotion candidate).
    """
    agg = Path(aggregate_dir)
    alert_path = agg / "alerts.jsonl"
    if not alert_path.exists():
        return []
    out: List[Tuple[str, Dict[str, Any]]] = []
    for a in _read_jsonl(alert_path):
        # Scope to aguayluz-authored water alerts: `module` is a producer-defined
        # string, so another producer's like-named POWER_OPS/HYDRO_OPS must not
        # leak into the AguaYLuz feed. Require both provenance and a water module.
        module = a.get("module")
        if module not in _MODULE_DOMAIN or not _is_aguayluz(a):
            continue
        attrs = a.get("attributes")
        attrs = attrs if isinstance(attrs, dict) else {}
        loc = a.get("location") or {}
        munis = attrs.get("municipalities") or []
        aid = str(a.get("alert_id"))
        out.append((aid, _nonnull({
            "id": aid, "module": "AguaYLuz-PR",
            "utility_domain": _MODULE_DOMAIN.get(module),
            "title": attrs.get("asset_name") or a.get("alert_type") or module,
            "event_type": a.get("alert_type"),
            "facility_name": attrs.get("asset_name"),
            "municipality": loc.get("municipality") or (munis[0] if munis else None),
            "severity": a.get("severity"),
            "source_id": a.get("source_id"),
            "sync_status": "NeedsReview" if attrs.get("review_status") == "needs_review" else "Verified",
            "occurred_at": a.get("observed_at"),
            "last_refetched_at": a.get("observed_at"),
            "_producers": a.get("_producers"),
        })))
    return out[:_LEDGER_CAP]


# The 13 components of an aguayluz `outdoor_condition` (its
# schemas/outdoor_condition.v1.schema.json). Each one carries its own state —
# REPORTED, NONE_ACTIVE, STALE, NOT_COVERED, NOT_INGESTED, NOT_CONFIGURED or
# SOURCE_FAILED — and that state is projected as `<component>_state` for every
# component, so a blank value cell can always say *why* it is blank.
_OUTDOOR_COMPONENTS = (
    "rip_current", "marine_alerts", "sea_state", "beach_water_quality", "uv", "heat",
    "air_quality", "rainfall_24h", "river_flood", "nws_alerts", "tropical_cyclone",
    "earthquakes", "access_closures",
)


def _joined(rows: Any, key: str) -> Optional[str]:
    """``"; "``-joined distinct ``key`` values of a list of dicts, or ``None``."""
    if not isinstance(rows, list):
        return None
    seen: List[str] = []
    for row in rows:
        value = row.get(key) if isinstance(row, dict) else None
        if value and str(value) not in seen:
            seen.append(str(value))
    return "; ".join(seen) or None


def _surf_ft(period: Dict[str, Any]) -> Optional[str]:
    lo, hi = period.get("surf_min_ft"), period.get("surf_max_ft")
    if isinstance(lo, (int, float)) and isinstance(hi, (int, float)):
        return f"{lo:g}" if lo == hi else f"{lo:g}–{hi:g}"
    return period.get("surf_height_text")


def project_outdoor_conditions(aggregate_dir: str | Path) -> List[Tuple[str, Dict[str, Any]]]:
    """Project aguayluz `outdoor_condition` entities into ``OutdoorConditions``.

    aguayluz-pr exports one entity per municipio whose ``attributes.components``
    holds the composed snapshot (rip current, surf, buoy sea state, UV, heat, air
    quality, beach advisories, river flood, rain, NWS alerts, storms, quakes and
    El Yunque closures). This flattens the headline value of each component into a
    ledger column and keeps every component's state beside it; the raw components
    ride along for detail. A component that is not covered, stale or failed has no
    value here — never a default that reads as "safe".
    """
    agg = Path(aggregate_dir)
    ent_path = agg / "entities.jsonl"
    if not ent_path.exists():
        return []
    out: List[Tuple[str, Dict[str, Any]]] = []
    for e in _read_jsonl(ent_path):
        if e.get("entity_type") != "outdoor_condition" or not _is_aguayluz(e):
            continue
        eid = e.get("entity_id")
        attrs = e.get("attributes")
        attrs = attrs if isinstance(attrs, dict) else {}
        comps = attrs.get("components")
        comps = comps if isinstance(comps, dict) else {}

        def comp(name: str) -> Dict[str, Any]:
            c = comps.get(name)
            return c if isinstance(c, dict) else {}

        rip, sea, uv, heat = comp("rip_current"), comp("sea_state"), comp("uv"), comp("heat")
        aqi, beach, river, rain = comp("air_quality"), comp("beach_water_quality"), comp("river_flood"), comp("rainfall_24h")
        today_raw = rip.get("today")
        today: Dict[str, Any] = today_raw if isinstance(today_raw, dict) else {}
        quakes = comp("earthquakes").get("recent")
        magnitudes: List[float] = [
            float(q["magnitude"]) for q in (quakes if isinstance(quakes, list) else [])
            if isinstance(q, dict) and isinstance(q.get("magnitude"), (int, float))
        ]
        closures = comp("access_closures").get("closures")
        advisories = beach.get("advisories")
        flooding = river.get("gauges_in_flood")
        drivers = attrs.get("drivers") if isinstance(attrs.get("drivers"), list) else []
        loc = e.get("location") or {}
        row = {
            "id": str(eid), "condition_id": str(eid),
            "name": e.get("name"), "title": e.get("name"),
            "municipality": attrs.get("municipality") or loc.get("municipality"),
            "geoid": attrs.get("geoid"), "coastal": attrs.get("coastal"),
            "level": attrs.get("level"),
            "drivers": drivers,
            "driver_summary": _joined(drivers, "reason"),
            "stale_components": attrs.get("stale_components"),
            "unavailable_components": attrs.get("unavailable_components"),
            "as_of": attrs.get("as_of"), "composed_at": attrs.get("composed_at"),
            "scope_note": attrs.get("scope_note"),
            "latitude": loc.get("lat"), "longitude": loc.get("lon"),
            # rip current + surf (NWS Surf Zone Forecast, today's period)
            "rip_current_risk": today.get("rip_current_risk"),
            "surf_ft": _surf_ft(today) if today else None,
            "surf_zone": rip.get("zone_name"),
            "marine_alerts": _joined(comp("marine_alerts").get("alerts"), "event"),
            # nearest PR buoy (PROXIMITY)
            "buoy_station": sea.get("station"), "buoy_distance_km": sea.get("distance_km"),
            "wave_height_ft": sea.get("wave_height_ft"), "dominant_period_s": sea.get("dominant_period_s"),
            "water_temp_f": sea.get("water_temp_f"), "wind_speed_kt": sea.get("wind_speed_kt"),
            "uv_index": uv.get("uv_index"), "uv_category": uv.get("uv_category"),
            "heat_band": heat.get("heat_band_24h"), "heat_index_max_f": heat.get("heat_index_max_f_24h"),
            "aqi": aqi.get("aqi"), "aqi_category": aqi.get("category"),
            "aqi_parameter": aqi.get("parameter"), "aqi_area": aqi.get("reporting_area"),
            "beach_advisories": len(advisories) if isinstance(advisories, list) else None,
            "beach_advisory_names": _joined(advisories, "beach"),
            "river_flood_category": river.get("worst_category"),
            "river_gauges_in_flood": len(flooding) if isinstance(flooding, list) else None,
            "rain_24h_mean_in": rain.get("obs_mean_in"), "rain_24h_max_in": rain.get("obs_max_in"),
            "rain_date": rain.get("data_date"),
            "nws_alerts": _joined(comp("nws_alerts").get("alerts"), "event"),
            "storms": _joined(comp("tropical_cyclone").get("storms"), "storm"),
            "quake_max_magnitude": max(magnitudes) if magnitudes else None,
            "closures": len(closures) if isinstance(closures, list) else None,
            "closure_assets": _joined(closures, "asset"),
            "components": comps,
            "evidence_state": e.get("evidence_state"),
            "_producers": e.get("_producers"),
        }
        for name in _OUTDOOR_COMPONENTS:
            row[f"{name}_state"] = comp(name).get("state")
        out.append((str(eid), _nonnull(row)))
    out.sort(key=lambda pair: str(pair[1].get("municipality") or ""))
    return out[:_LEDGER_CAP]


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_schema(conn: sqlite3.Connection) -> None:
    conn.execute(_SCHEMA)
    conn.commit()


def _read_jsonl(path: Path) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            rows.append(json.loads(line))
    return rows


def _stored_created_date(conn: sqlite3.Connection, collection: str, entity_id: str) -> Optional[str]:
    """The ``created_date`` a stored row already carries, or None (no row, or undated)."""
    row = conn.execute(
        "SELECT data FROM entities WHERE entity_type=? AND entity_id=?", (collection, entity_id)
    ).fetchone()
    return json.loads(row[0]).get("created_date") if row else None


def _upsert(conn: sqlite3.Connection, collection: str, entity_id: str,
            payload: Dict[str, Any], ts: str) -> None:
    """Store one row, mirroring server/backend/main_core.py::bulk_create semantics.

    ``created_date`` is when the Hub first stored the row: the payload's own date
    wins, then the date already stored, then ``ts`` for a row seen for the first time.
    """
    item = dict(payload)
    item["id"] = entity_id
    item["created_date"] = item.get("created_date") or _stored_created_date(conn, collection, entity_id) or ts
    item["updated_date"] = ts
    conn.execute(
        "INSERT OR REPLACE INTO entities (entity_type, entity_id, data, updated_at) "
        "VALUES (?,?,?,?)",
        (collection, entity_id, json.dumps(item, sort_keys=True), ts),
    )


# ── Phase 2: frontend-facing per-domain projections ──────────────────────────
# Alongside the canonical collections above, several UI pages read per-domain
# collections whose field names differ from the canonical streams (Sources.jsx ->
# UnifiedSources, Spiderweb.jsx -> GraphNodes/GraphEdges, GovernanceAlertsPanel ->
# GovernanceAlerts). We project each stream into its UI collection, keeping the
# full canonical payload (incl. _producers) and *adding* the UI field aliases, so
# those pages render live aggregate data without losing provenance. Streams keep
# their canonical collection too (the aggregate graph stays intact for consumers).

# Canonical alert status -> the UI's GovernanceAlerts review_status. The panel
# treats only {"Open","Acknowledged"} as open, so live alerts must be translated
# or they render as closed/hidden. Unknown -> "Open" (surface it for review).
_ALERT_REVIEW_STATUS = {
    "draft": "Open", "active": "Open", "validated": "Acknowledged",
    "closed": "Closed", "rejected": "Rejected",
}


def _conf01_band(value: Any) -> Optional[str]:
    """Bucket a 0..1 confidence into the UI's Low/Medium/High select values."""
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return "Low" if v < 0.5 else "Medium" if v < 0.8 else "High"


def _loc(row: Dict[str, Any], key: str) -> Any:
    loc = row.get("location")
    return loc.get(key) if isinstance(loc, dict) else None


def _nonnull(fields: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in fields.items() if v is not None}


def _alias_source(row: Dict[str, Any]) -> Dict[str, Any]:
    return _nonnull({
        "source_id": row.get("source_id"),
        "title": row.get("source_name"),
        "source_type": row.get("source_type"),
        "url": row.get("source_url") or row.get("source_ref"),
        "program_id": _first_producer(row) or None,
    })


def _alias_node(row: Dict[str, Any]) -> Dict[str, Any]:
    return _nonnull({
        "node_id": row.get("entity_id"),
        "label": row.get("name"),
        "node_type": row.get("entity_type"),
        "municipality": _loc(row, "municipality"),
        "latitude": _loc(row, "lat"),
        "longitude": _loc(row, "lon"),
        "confidence": _conf01_band(row.get("confidence")),
        "program_id": _first_producer(row) or None,
    })


def _alias_edge(row: Dict[str, Any]) -> Dict[str, Any]:
    return _nonnull({
        "edge_id": row.get("relationship_id"),
        "source_node_id": row.get("source_entity_id"),
        "target_node_id": row.get("target_entity_id"),
        "relationship_type": row.get("relationship_type"),
        "confidence": _conf01_band(row.get("confidence")),
    })


def _alias_alert(row: Dict[str, Any]) -> Dict[str, Any]:
    status = row.get("status")
    review = _ALERT_REVIEW_STATUS.get(status, "Open") if isinstance(status, str) else "Open"
    attrs = row.get("attributes")
    attrs = attrs if isinstance(attrs, dict) else {}
    return _nonnull({
        "module": row.get("module"),
        "entity_name": row.get("module"),
        "severity": row.get("severity"),
        # Producer-declared life-safety flag (severity>=4 and still actionable);
        # drives the notification center's critical grouping and the push/SMS fan-out.
        "is_critical": bool(row.get("is_critical")),
        "review_status": review,
        "occurred_at": row.get("observed_at"),
        "record_id": row.get("entity_id"),
        "summary": attrs.get("summary") or row.get("alert_type"),
    })


# (stream, id field, UI collection, alias projector) — canonical row + UI aliases.
_UI_PROJECTIONS: List[Tuple[str, str, str, Callable[[Dict[str, Any]], Dict[str, Any]]]] = [
    ("sources", "source_id", "UnifiedSources", _alias_source),
    ("entities", "entity_id", "GraphNodes", _alias_node),
    ("relationships", "relationship_id", "GraphEdges", _alias_edge),
    ("alerts", "alert_id", "GovernanceAlerts", _alias_alert),
]


def _project_ui(agg: Path, stream: str, id_field: str,
                alias: Callable[[Dict[str, Any]], Dict[str, Any]]) -> List[Tuple[str, Dict[str, Any]]]:
    path = agg / f"{stream}.jsonl"
    if not path.exists():
        return []
    out: List[Tuple[str, Dict[str, Any]]] = []
    for row in _read_jsonl(path):
        eid = row.get(id_field)
        if not eid:
            continue
        out.append((str(eid), {**row, **alias(row)}))
    return out


def _alias_stream_monitor(row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """A canonical source_monitors row in the MonitoredSources display shape.

    The display key is ``<producer>:<source_ref>`` (the key ADR 0012's registry
    reader used) so detail links stayed stable when producers moved to the stream;
    the canonical ``mon_…`` id is kept as ``stream_monitor_id``.
    """
    producer = _first_producer(row)
    ref = row.get("source_ref")
    if not producer or not ref:
        return None
    raw_lineage = row.get("lineage")
    lineage: Dict[str, Any] = raw_lineage if isinstance(raw_lineage, dict) else {}
    return {
        **row,
        "monitor_id": f"{producer}:{ref}",
        "stream_monitor_id": row.get("monitor_id"),
        "producer": producer,
        "source_id": ref,
        "status": row.get("declared_status"),
        "url": row.get("source_url"),
        # Package-level age for the export-age fallback when no per-source success is known.
        "producer_last_package_at": row.get("extracted_at"),
        "observed_at": row.get("extracted_at"),
        "lineage": {**lineage, "registry_path": row.get("registry_path"),
                    "adapter": "source_monitors stream (producer export)"},
        "origin": "stream",
    }


def project_source_monitors(
    aggregate_dir: str | Path, now: Optional[str] = None,
) -> Optional[Tuple[List[Tuple[str, Dict[str, Any]]], Dict[str, Any]]]:
    """Project the source_monitors stream into MonitoredSources plus its summary.

    Returns ``None`` when the aggregate has no stream file, so the caller leaves
    the previous monitor rows in place. Every producer in
    MONITOR_STREAM_PRODUCERS that has no stream rows gets a zero-count summary
    entry carrying a gap error.
    """
    agg = Path(aggregate_dir)
    stream_path = agg / SOURCE_MONITORS_STREAM_FILE
    if not stream_path.exists():
        return None

    by_producer: Dict[str, List[Dict[str, Any]]] = {}
    for raw in _read_jsonl(stream_path):
        row = _alias_stream_monitor(raw)
        if row is not None:
            by_producer.setdefault(row["producer"], []).append(row)

    rows: Dict[str, Dict[str, Any]] = {}
    for producer_rows in by_producer.values():
        for row in producer_rows:
            rows.setdefault(row["monitor_id"], row)

    producers: Dict[str, Any] = {}
    for pid in MONITOR_STREAM_PRODUCERS:
        if pid not in by_producer:
            producers[pid] = {
                "origin": "stream",
                "count": 0,
                "package_created_at": None,
                "registries": [],
                "excluded": {},
                "errors": [MONITOR_STREAM_GAP_ERROR],
            }
    for pid, producer_rows in by_producer.items():
        extracted = sorted(str(r.get("extracted_at") or "") for r in producer_rows)
        producers[pid] = {
            "origin": "stream",
            "count": len(producer_rows),
            "package_created_at": extracted[-1] or None,
            "registries": sorted({str(r["registry_path"]) for r in producer_rows if r.get("registry_path")}),
            "excluded": {},
            "errors": [],
        }
    summary = {
        "schema_version": MONITOR_SUMMARY_SCHEMA_VERSION,
        "generated_at": now,
        "producers": dict(sorted(producers.items())),
        "stream_producers": sorted(by_producer),
        "total": len(rows),
        "error_count": sum(len(p.get("errors") or []) for p in producers.values()),
    }
    return sorted(rows.items()), summary


# ── Phase 3: shared producer skeleton ─────────────────────────────────────────
# Every stage above (canonical streams, CrossoverLinks, per-domain UI aliases)
# ultimately produces the same shape: a collection name plus a list of
# (id, payload) pairs to upsert. _ingest_pairs is the one place that shape gets
# written to the store and tallied, so each stage is just a producer of pairs.


def _canonical_pairs(agg: Path, stream: str, id_field: str,
                      ) -> Optional[Tuple[List[Tuple[str, Dict[str, Any]]], int]]:
    """(id, row) pairs for a canonical stream, plus its count of id-less rows.

    Returns ``None`` if the stream file is absent (caller skips it entirely,
    as opposed to a present-but-empty file — see ``_ingest_pairs(..., always=True)``).
    """
    path = agg / f"{stream}.jsonl"
    if not path.exists():
        return None
    pairs: List[Tuple[str, Dict[str, Any]]] = []
    missing = 0
    for row in _read_jsonl(path):
        eid = row.get(id_field)
        if not eid:
            missing += 1
            continue
        pairs.append((str(eid), row))
    return pairs, missing


def _ingest_pairs(conn: sqlite3.Connection, collection: str,
                   pairs: List[Tuple[str, Dict[str, Any]]], ts: str,
                   collections: Dict[str, int], missing: int = 0,
                   skipped: Optional[Dict[str, int]] = None, always: bool = False) -> None:
    """Upsert ``(id, payload)`` pairs into ``collection`` and tally the counts.

    ``always`` records the collection's count even when ``pairs`` is empty
    (used for canonical streams, where a present-but-empty file is still
    reported); projections instead only tally when they produced rows.
    """
    n = 0
    for eid, payload in pairs:
        _upsert(conn, collection, eid, payload, ts)
        n += 1
    if n or always:
        collections[collection] = n
    if missing and skipped is not None:
        skipped[collection] = missing


def ingest_aggregate(aggregate_dir: str | Path, db_path: str | Path) -> dict:
    """Load a Hub aggregate directory into the SQLite entity store.

    Returns a summary::

        {
          "db": "<db_path>",
          "collections": {"Entities": 12, "Sources": 4, ...},
          "skipped": {"Entities": 0, ...},   # rows missing their canonical id
          "total": 16,
        }

    Streams (and graph_summary.json) that are absent are silently skipped;
    ``total == 0`` signals "nothing to ingest" for the caller.
    """
    agg = Path(aggregate_dir)
    db = Path(db_path)
    db.parent.mkdir(parents=True, exist_ok=True)

    ts = _now()
    collections: Dict[str, int] = {}
    skipped: Dict[str, int] = {}

    conn = sqlite3.connect(db)
    try:
        _ensure_schema(conn)
        for stream, collection in STREAM_TO_COLLECTION.items():
            result = _canonical_pairs(agg, stream, _ID_FIELD[stream])
            if result is None:
                continue
            pairs, missing = result
            _ingest_pairs(conn, collection, pairs, ts, collections, missing, skipped, always=True)

        summary_path = agg / "graph_summary.json"
        if summary_path.exists():
            payload = json.loads(summary_path.read_text(encoding="utf-8"))
            _ingest_pairs(conn, _SUMMARY_COLLECTION, [(_SUMMARY_ID, payload)], ts, collections, always=True)

        # Phase 3: project correlations into the workspace's explicit CrossoverLinks.
        _ingest_pairs(conn, _CROSSOVER_COLLECTION, project_crossover_links(agg), ts, collections)

        # Phase 3: project each stream into its per-domain UI collection.
        for stream, id_field, collection, alias in _UI_PROJECTIONS:
            _ingest_pairs(conn, collection, _project_ui(agg, stream, id_field, alias), ts, collections)

        # Phase 3: best-effort per-domain page collections (Vendors/InfrastructureAssets/…)
        # not covered by the generic UI projections above.
        for collection, rows in project_producer_collections(agg).items():
            _ingest_pairs(conn, collection, rows, ts, collections)

        # Water-monitoring surfaces derived Hub-side from canonical streams:
        # Continuity Risks (energized_by relationships + asset-anchored alerts),
        # the AguaYLuz live feed (water alerts projected into LiveFeedItems) and
        # the per-municipio outdoor-conditions layer.
        _ingest_pairs(conn, "ContinuityRisks", project_continuity_risks(agg), ts, collections)
        _ingest_pairs(conn, "LiveFeedItems", project_livefeed(agg), ts, collections)
        _ingest_pairs(conn, "OutdoorConditions", project_outdoor_conditions(agg), ts, collections)

        # Source monitor (ADR 0013): MonitoredSources is projected from the
        # source_monitors stream. Untouched when the aggregate has no stream file.
        monitors = project_source_monitors(agg, now=ts)
        if monitors is not None:
            monitor_pairs, monitor_summary = monitors
            _ingest_pairs(conn, MONITOR_COLLECTION, monitor_pairs, ts, collections, always=True)
            # Drop sources this run did not write. Deleting afterwards, not before,
            # lets the surviving rows keep their created_date.
            conn.execute("DELETE FROM entities WHERE entity_type=? AND updated_at<>?", (MONITOR_COLLECTION, ts))
            _ingest_pairs(conn, MONITOR_SUMMARY_COLLECTION, [(MONITOR_SUMMARY_ID, monitor_summary)],
                          ts, collections, always=True)

        conn.commit()
    finally:
        conn.close()

    return {
        "db": str(db),
        "collections": collections,
        "skipped": skipped,
        "total": sum(collections.values()),
    }
