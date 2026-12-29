"""
TheHub PRII Federation API — FastAPI server.

Generic SQLite-backed entity store that implements the INTSYS-PR federation
contract: /api/entities/{entityName} CRUD + /api/apps/public-settings + /api/auth/me.

Start with:
    python -m uvicorn server.backend.main:app --port 8000
(from the thehub-pr repo root, with the server optional-deps installed)
"""
from __future__ import annotations

import json
import logging
import os
import secrets
import sqlite3
import uuid
from contextlib import asynccontextmanager, closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import yaml
from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles

from hub.project_signs import build_project_signs, render_sign_html, write_project_signs
from server.backend.seed_federation import seed_federation_collections

REPO_ROOT = Path(__file__).parent.parent.parent
_desktop_data_home = os.environ.get("THEHUB_DATA_HOME", "").strip()
DB_PATH = (
    Path(_desktop_data_home) / "data" / "hub.db"
    if _desktop_data_home
    else REPO_ROOT / "data" / "hub.db"
)
REGISTRY_PATH = REPO_ROOT / "registry" / "producers.yaml"
AGGREGATE_PATH = REPO_ROOT / "data" / "aggregate"
SIGNS_OUT = REPO_ROOT / "reports" / "signs"
STATUS_PATH = REPO_ROOT / "data" / "federation_status.json"

# ── Lifecycle ─────────────────────────────────────────────────────────────────

log = logging.getLogger("hub.backend")

# ── Write authorization ────────────────────────────────────────────────────────
# Diagnostic mode ships without authentication: /api/auth/me always 401s and
# public-settings reports requires_auth=false, so nothing else stands between a
# caller and a route that writes to data/hub.db.
#
#   PRII_WRITE_TOKEN set    -> mutating routes require Authorization: Bearer <token>
#   PRII_WRITE_TOKEN unset  -> every mutating route fails closed
#
# Caveat when the token IS set: the browser UI has no write-credential input
# (federationClient sources only the federation access token, and AuthContext
# drops that when /api/auth/me 401s), so token mode currently suits API/CLI
# callers rather than the shipped UI. Wiring a write credential through the
# frontend is tracked in docs/MATURITY_AUDIT.md — aguayluz-pr's API_SECRET_KEY
# has the same gap, so it wants one federation-wide answer, not a local patch.
#
# Reads are unaffected in every case.
_WRITE_TOKEN = os.environ.get("PRII_WRITE_TOKEN", "")


def require_write_access(request: Request) -> None:
    """Authorize a mutating request by bearer token; fail closed if none is configured."""
    if _WRITE_TOKEN:
        scheme, _, presented = request.headers.get("authorization", "").partition(" ")
        if scheme.lower() != "bearer" or not secrets.compare_digest(
            presented, _WRITE_TOKEN
        ):
            raise HTTPException(
                status_code=401, detail="Missing or invalid write token"
            )
        return

    raise HTTPException(
        status_code=503,
        detail="Administrative writes are disabled until PRII_WRITE_TOKEN is configured",
    )


_WRITE_GUARD = [Depends(require_write_access)]


@asynccontextmanager
async def lifespan(app: FastAPI):
    _init_db()
    _seed_programs()
    _seed_federation()
    if not _WRITE_TOKEN:
        log.warning(
            "PRII_WRITE_TOKEN is unset — all mutating /api routes fail closed."
        )
    yield


app = FastAPI(title="TheHub PRII Federation API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── DB helpers ─────────────────────────────────────────────────────────────────

def _conn() -> sqlite3.Connection:
    c = sqlite3.connect(DB_PATH)
    c.row_factory = sqlite3.Row
    return c


def _init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    c = _conn()
    c.execute("""
        CREATE TABLE IF NOT EXISTS entities (
            entity_type TEXT NOT NULL,
            entity_id   TEXT NOT NULL,
            data        TEXT NOT NULL,
            updated_at  TEXT NOT NULL,
            PRIMARY KEY (entity_type, entity_id)
        )
    """)
    c.commit()
    c.close()


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _row(row: sqlite3.Row) -> dict[str, Any]:
    d = json.loads(row["data"])
    d.setdefault("id", row["entity_id"])
    d.setdefault("created_date", row["updated_at"])
    d.setdefault("updated_date", row["updated_at"])
    return d


async def _read_json_body(request: Request) -> dict[str, Any]:
    """Parse the request body as a JSON object, or raise a clean 400.

    ``Request.json()`` raises ``json.JSONDecodeError`` on malformed JSON, which
    FastAPI otherwise lets escape as an unhandled 500. Every mutating route
    also assumes the parsed body is a ``dict`` (it immediately calls
    ``.get(...)`` on it), so a valid-JSON-but-wrong-shape body (a list, a
    string, `null`) is rejected here too instead of failing later downstream.
    """
    try:
        body = await request.json()
    except json.JSONDecodeError as error:
        raise HTTPException(status_code=400, detail=f"invalid JSON body: {error}") from error
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="request body must be a JSON object")
    return body


def _clamp_limit(value: Any, *, default: int = 500, minimum: int = 1, maximum: int = 2000) -> int:
    """Coerce a caller-supplied ``limit`` into ``[minimum, maximum]``.

    A non-int (including bool, which is technically an int subclass) falls
    back to ``default`` rather than raising, since ``limit`` is optional in
    every caller. Clamping (not just validating) also closes the negative-limit
    case where ``len(results) >= limit`` short-circuits true on the first
    match and silently returns exactly one row instead of the intended range.
    """
    if isinstance(value, bool) or not isinstance(value, int):
        return default
    return max(minimum, min(value, maximum))

# ── Seed ──────────────────────────────────────────────────────────────────────

_DOMAIN_MAP = {
    "public_money_intelligence_node": "Contracts",
    "spatial_operational_query_hub": "NetworkGraph",
    "spatial_operational_producer": "NetworkGraph",
    "water_grid_monitoring_node": "Infrastructure",
    "anomaly_intelligence_node": "UAP",
    "airspace_intelligence_node": "Airspace",
    "pre_officialization_signal_producer": "Signals",
}

_DISPLAY_NAMES = {
    "moneysweep-pr": "MoneySweep PR",
    "spiderweb-pr": "Spiderweb PR",
    "aguayluz-pr": "AguaYLuz PR",
    "ovnis-pr": "OVNIS PR",
    "skywatcher-pr": "Skywatcher PR",
    "centinelas-pr": "Centinelas PR",
}


def _seed_programs() -> None:
    if not REGISTRY_PATH.exists():
        return
    with open(REGISTRY_PATH) as f:
        registry = yaml.safe_load(f)

    c = _conn()
    ts = _now()
    for p in registry.get("producers", []):
        pid = p["program_id"]
        if c.execute(
            "SELECT 1 FROM entities WHERE entity_type='Programs' AND entity_id=?", (pid,)
        ).fetchone():
            continue

        status = p.get("status", "ready_for_discovery")
        row: dict[str, Any] = {
            "id": pid,
            "program_id": pid,
            "name": _DISPLAY_NAMES.get(pid, pid),
            "repo_name": p.get("repo", ""),
            "domain": _DOMAIN_MAP.get(p.get("role", ""), "ControlPlane"),
            "status": "Active",
            "lead_vector": p.get("role", ""),
            "github_sync_status": "Ready" if "ready" in status else "NotConnected",
            "federation_status": status,
            "description": f"Federation producer node: {p.get('role', '')}",
            "created_date": ts,
            "updated_date": ts,
        }
        c.execute(
            "INSERT OR IGNORE INTO entities (entity_type, entity_id, data, updated_at) VALUES (?,?,?,?)",
            ("Programs", pid, json.dumps(row), ts),
        )
    c.commit()
    c.close()


def _seed_federation() -> None:
    """Fill the three federation control-plane collections from the snapshot.

    Kept thin on purpose — the projection lives in seed_federation.py, which
    explains why the readiness measurement is committed rather than computed
    here (this process has no producer checkouts to measure).
    """
    c = _conn()
    try:
        seed_federation_collections(
            c, _now(), status_path=STATUS_PATH, registry_path=REGISTRY_PATH
        )
    finally:
        c.close()

# ── System / health ────────────────────────────────────────────────────────────

@app.get("/health")
def health():
    with closing(_conn()) as c:
        row = c.execute("SELECT COUNT(*) as n FROM entities").fetchone()
        n = row["n"] if row else 0
    return {"status": "ok", "entity_count": n}


@app.get("/api/health")
def api_health():
    return health()


@app.get("/api/apps/public-settings")
def public_settings():
    return {
        "id": "thehub-pr",
        "name": "TheHub — PRII Federation Control Plane",
        # write_token_required lets the UI distinguish "this server wants a bearer
        # token on writes" from "this server accepts writes from my network". The
        # browser cannot read PRII_WRITE_TOKEN, so without this both look identical
        # until a write 401s. Only the boolean is exposed, never the token.
        "public_settings": {
            "requires_auth": False,
            "mode": "diagnostic",
            "write_token_required": bool(_WRITE_TOKEN),
        },
    }


@app.get("/api/admin-companion/capabilities")
def admin_companion_capabilities():
    """The complete bounded iOS surface; absence means deny.

    This endpoint intentionally advertises no execution, secret, deployment,
    certification, role, schema, or Lockstep-override authority.
    """
    return {
        "contract": "THEHUB_ADMIN_BOUNDARY/1.0",
        "client_class": "thehub_ios",
        "token_audience": "federation-admin-companion",
        "default_effect": "DENY",
        "capabilities": [
            "federation.status.read",
            "federation.search",
            "report.read",
            "certification.status.read",
            "alert.read",
        ],
        "workstation_manager_access": False,
    }


@app.get("/api/auth/me")
def auth_me():
    raise HTTPException(status_code=401, detail="No auth in diagnostic mode")

# ── Notifications ───────────────────────────────────────────────────────────────
# "What's new since you last looked" + per-subscriber push/SMS preferences. The
# decision logic lives in server/backend/notifications.py (pure, unit-tested); these
# routes are the thin HTTP surface. Single-operator by default (subscriber_id
# "operator"), consistent with the diagnostic no-auth mode, but the store is keyed by
# subscriber so it extends to real multi-user auth without a schema change.
from server.backend import notifications as _notif  # noqa: E402
from server.backend.federation_manager_api import router as federation_manager_router  # noqa: E402

app.include_router(federation_manager_router)

_ALERT_COLLECTION = "GovernanceAlerts"


def _load_alerts() -> list[dict[str, Any]]:
    with closing(_conn()) as c:
        rows = c.execute(
            "SELECT data, updated_at, entity_id FROM entities WHERE entity_type=? "
            "ORDER BY updated_at DESC LIMIT 2000",
            (_ALERT_COLLECTION,),
        ).fetchall()
    return [_row(r) for r in rows]


@app.get("/api/notifications")
def notifications(since: Optional[str] = Query(None), subscriber: str = Query("operator")):
    """New alerts since ``since`` (or the subscriber's stored cursor), ranked."""
    with closing(_conn()) as c:
        store = _notif.NotificationStore(c)
        cursor = since if since is not None else store.get_cursor(subscriber)
    fresh = _notif.rank_new_alerts(_load_alerts(), cursor)
    return {
        "cursor": cursor,
        "count": len(fresh),
        "critical_count": sum(1 for a in fresh if a.get("is_critical")),
        "items": fresh,
    }


@app.post("/api/notifications/ack", dependencies=_WRITE_GUARD)
async def notifications_ack(request: Request):
    """Advance the subscriber's last-seen cursor (marks the digest read)."""
    body = await _read_json_body(request)
    subscriber = body.get("subscriber", "operator")
    last_seen = body.get("last_seen") or _now()
    with closing(_conn()) as c:
        _notif.NotificationStore(c).set_cursor(last_seen, subscriber)
    return {"subscriber": subscriber, "last_seen": last_seen}


@app.get("/api/notifications/preferences")
def get_preferences(subscriber: str = Query("operator")):
    with closing(_conn()) as c:
        sub = _notif.NotificationStore(c).get_subscription(subscriber)
    return {"subscriber": subscriber, **sub, "domains": sorted(set(_notif.DOMAIN_FOR_MODULE.values())),
            "channels": list(_notif.VALID_CHANNELS), "timing": list(_notif.VALID_TIMING)}


@app.put("/api/notifications/preferences", dependencies=_WRITE_GUARD)
async def set_preferences(request: Request):
    """Set channel (push/sms/none) + timing (asap/brief) prefs, global or per-domain."""
    body = await _read_json_body(request)
    try:
        prefs, targets, subscriber = _notif.validate_subscription(
            body.get("prefs", {}), body.get("targets", {}), body.get("subscriber", "operator")
        )
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    with closing(_conn()) as c:
        _notif.NotificationStore(c).set_subscription(prefs, targets, subscriber, _now())
    return {"subscriber": subscriber, "prefs": prefs, "targets": targets}

# ── Generic entity CRUD ────────────────────────────────────────────────────────

@app.get("/api/entities/{entity_name}")
def list_entities(
    entity_name: str,
    sort: str = Query("-created_date"),
    limit: int = Query(500, ge=1, le=2000),
):
    # Order by the write timestamp before applying LIMIT so a bounded page returns
    # the most-recently-touched rows rather than an arbitrary slice — otherwise, past
    # `limit` rows, genuinely-new items can be dropped before the client re-sorts.
    # `sort` is a "-field"/"field" recency hint; only its leading sign is honored here
    # (all fields collapse to updated_at, the indexed write time). `direction` is a
    # validated literal, so interpolating it into the query is injection-safe.
    direction = "ASC" if sort and not sort.startswith("-") else "DESC"
    with closing(_conn()) as c:
        rows = c.execute(
            f"SELECT data, updated_at, entity_id FROM entities WHERE entity_type=? "
            f"ORDER BY updated_at {direction} LIMIT ?",
            (entity_name, limit),
        ).fetchall()
    return [_row(r) for r in rows]


@app.post("/api/entities/{entity_name}", dependencies=_WRITE_GUARD)
async def create_entity(entity_name: str, request: Request):
    body = await _read_json_body(request)
    ts = _now()
    entity_id = (
        body.get("id")
        or body.get(f"{entity_name.rstrip('s').lower()}_id")
        or body.get("program_id")
        or str(uuid.uuid4())
    )
    body.setdefault("id", entity_id)
    body.setdefault("created_date", ts)
    body["updated_date"] = ts

    c = _conn()
    try:
        c.execute(
            "INSERT INTO entities (entity_type, entity_id, data, updated_at) VALUES (?,?,?,?)",
            (entity_name, entity_id, json.dumps(body), ts),
        )
        c.commit()
    except sqlite3.IntegrityError as error:
        raise HTTPException(
            status_code=409, detail=f"{entity_name}/{entity_id} already exists"
        ) from error
    finally:
        c.close()
    return body


@app.get("/api/entities/{entity_name}/{entity_id}")
def get_entity(entity_name: str, entity_id: str):
    with closing(_conn()) as c:
        row = c.execute(
            "SELECT data, updated_at, entity_id FROM entities WHERE entity_type=? AND entity_id=?",
            (entity_name, entity_id),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"{entity_name}/{entity_id} not found")
    return _row(row)


@app.patch("/api/entities/{entity_name}/{entity_id}", dependencies=_WRITE_GUARD)
async def update_entity(entity_name: str, entity_id: str, request: Request):
    patch = await _read_json_body(request)
    with closing(_conn()) as c:
        row = c.execute(
            "SELECT data, updated_at, entity_id FROM entities WHERE entity_type=? AND entity_id=?",
            (entity_name, entity_id),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"{entity_name}/{entity_id} not found")

        data = json.loads(row["data"])
        data.update(patch)
        ts = _now()
        data["updated_date"] = ts
        c.execute(
            "UPDATE entities SET data=?, updated_at=? WHERE entity_type=? AND entity_id=?",
            (json.dumps(data), ts, entity_name, entity_id),
        )
        c.commit()
    return data


@app.delete("/api/entities/{entity_name}/{entity_id}", status_code=204, dependencies=_WRITE_GUARD)
def delete_entity(entity_name: str, entity_id: str):
    with closing(_conn()) as c:
        c.execute(
            "DELETE FROM entities WHERE entity_type=? AND entity_id=?",
            (entity_name, entity_id),
        )
        c.commit()
    return Response(status_code=204)


@app.post("/api/entities/{entity_name}/filter")
async def filter_entities(entity_name: str, request: Request):
    body = await _read_json_body(request)
    filters = body.get("filters", {})
    if not isinstance(filters, dict):
        raise HTTPException(status_code=400, detail="filters must be a JSON object")
    limit = _clamp_limit(body.get("limit", 500))
    sort: str = body.get("sort") or "-created_date"
    if not isinstance(sort, str):
        raise HTTPException(status_code=400, detail="sort must be a string")

    # Order by write time before the (oversized) prefetch cap so the Python-side filter
    # scans the right end of the range — otherwise, past the cap, matching rows can be
    # missed. Honor the caller's requested direction (as list_entities does) so ascending
    # requests (e.g. chronological chat transcripts) aren't silently reversed.
    direction = "ASC" if not sort.startswith("-") else "DESC"
    with closing(_conn()) as c:
        rows = c.execute(
            f"SELECT data, updated_at, entity_id FROM entities WHERE entity_type=? "
            f"ORDER BY updated_at {direction} LIMIT ?",
            (entity_name, max(limit * 10, 5000)),
        ).fetchall()

    results = []
    for r in rows:
        d = _row(r)
        if all(d.get(k) == v for k, v in filters.items()):
            results.append(d)
        if len(results) >= limit:
            break
    return results


@app.post("/api/entities/{entity_name}/bulk", dependencies=_WRITE_GUARD)
async def bulk_create(entity_name: str, request: Request):
    body = await _read_json_body(request)
    items = body.get("items", [])
    if not isinstance(items, list) or not all(isinstance(item, dict) for item in items):
        raise HTTPException(status_code=400, detail="items must be a JSON array of objects")
    ts = _now()
    created = []
    with closing(_conn()) as c:
        for item in items:
            entity_id = item.get("id") or str(uuid.uuid4())
            item.setdefault("id", entity_id)
            item.setdefault("created_date", ts)
            item["updated_date"] = ts
            c.execute(
                "INSERT OR REPLACE INTO entities (entity_type, entity_id, data, updated_at) VALUES (?,?,?,?)",
                (entity_name, entity_id, json.dumps(item), ts),
            )
            created.append(item)
        c.commit()
    return created

# ── Diagnostic-mode stub endpoints ─────────────────────────────────────────────
# These three subsystems (function execution, conversational agents, binary file
# storage) are intentionally NOT implemented in this hub build. They are bound to
# live producer feeds / external backends that are out of local scope, so the hub
# ships them as *diagnostic-mode stubs* rather than fabricating real behaviour.
#
# Each returns an explicit, self-documenting payload carrying a stable, machine-
# readable contract: `status="not_implemented"`, `mode="diagnostic"`,
# `implemented=False`, a `feature` name, and a documented `reason`. The HTTP status
# is deliberately kept at 200 (not 501): the single-product frontend treats any
# non-2xx response as a hard error, and these stubs must let the diagnostic UI stay
# functional (degrading gracefully) instead of throwing. Compatibility keys the
# frontend reads (e.g. `id` for a created agent conversation) are preserved.

DIAGNOSTIC_STUB_REASONS: dict[str, str] = {
    "functions": (
        "Federation function execution is bound to live producer feeds and is "
        "disabled in the diagnostic-mode hub build."
    ),
    "agents": (
        "The conversational agents subsystem is not provisioned in diagnostic "
        "mode; it activates only with a configured agent backend."
    ),
    "files": (
        "Binary file storage is not provisioned in diagnostic mode; this hub "
        "build retains no upload backend."
    ),
    "integrations": (
        "External integration services are not provisioned in diagnostic mode; "
        "configure a provider backend before using this feature."
    ),
}


def _diagnostic_stub(feature: str, **extra: Any) -> dict[str, Any]:
    """Build the stable diagnostic-mode contract for an unimplemented subsystem.

    The returned mapping always carries ``status``, ``mode``, ``implemented``,
    ``feature`` and ``reason`` keys; ``extra`` supplies endpoint-specific
    compatibility keys (e.g. ``id`` / ``result`` / ``file_id``) the frontend reads.
    """
    reason = DIAGNOSTIC_STUB_REASONS[feature]
    payload: dict[str, Any] = {
        "status": "not_implemented",
        "mode": "diagnostic",
        "implemented": False,
        "feature": feature,
        "reason": reason,
        "message": f"{feature} not implemented in diagnostic mode",
    }
    payload.update(extra)
    return payload


@app.api_route("/api/functions/{function_name}/invoke", methods=["POST"])
async def invoke_function(function_name: str, request: Request) -> dict[str, Any]:
    return _diagnostic_stub("functions", function=function_name, result=None)


@app.api_route("/api/agents/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def agents_stub(path: str, request: Request):
    if request.method == "GET":
        return []
    return _diagnostic_stub("agents", id=str(uuid.uuid4()))


@app.api_route("/api/integrations/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
async def integrations_stub(path: str, request: Request):
    return _diagnostic_stub("integrations", integration=path)


@app.post("/api/files/upload", dependencies=_WRITE_GUARD)
async def files_upload() -> dict[str, Any]:
    return _diagnostic_stub("files", file_id=str(uuid.uuid4()))


@app.get("/api/connectors/{name}/connection")
def connectors_stub(name: str):
    return {"status": "not_connected", "name": name}

# ── Project consolidation signs ────────────────────────────────────────────────
# Built live from the current aggregate (data/aggregate) so the UI can generate and
# preview signs on demand — the same artifact `hub project-signs` writes from the CLI.
@app.get("/api/project-signs")
def project_signs():
    signs = build_project_signs(AGGREGATE_PATH)
    return {"count": len(signs), "signs": signs}


@app.get("/api/project-signs/{project_id}/html", response_class=HTMLResponse)
def project_sign_html(project_id: str):
    for sign in build_project_signs(AGGREGATE_PATH):
        if sign["project_id"] == project_id:
            return HTMLResponse(render_sign_html(sign))
    raise HTTPException(status_code=404, detail="project sign not found")


@app.post("/api/project-signs/generate", dependencies=_WRITE_GUARD)
async def project_signs_generate(request: Request):
    # Optional {"write": true} also persists the HTML + index.json to reports/signs,
    # mirroring the CLI; otherwise it just (re)builds and returns the signs.
    body: dict[str, Any] = {}
    try:
        body = await request.json()
    except Exception:  # noqa: BLE001 - empty/invalid body is fine
        body = {}
    if body.get("write"):
        summary = write_project_signs(AGGREGATE_PATH, SIGNS_OUT)
        return {k: v for k, v in summary.items()}
    signs = build_project_signs(AGGREGATE_PATH)
    return {
        "count": len(signs),
        "out_dir": None,
        "synthetic_count": sum(1 for s in signs if s["synthetic"]),
        "signs": signs,
    }


# ── Static frontend (one served product) ───────────────────────────────────────
# When the frontend is built (`npm --prefix server/frontend run build`), serve it
# from the same origin as /api so the hub is a single deployable product. If dist/
# is absent (API-only dev, with Vite on :5173), these routes simply don't mount.
# Registered LAST, after every /api and /health route, so the catch-all never
# shadows an API route.

# ── MCP federation API ─────────────────────────────────────────────────────────
# Mount the runtime Router as HTTP routes. Guarded so a failure in the MCP layer
# can never take down the entity API. Registered before the SPA catch-all below
# so its GET routes (/healthz, /readyz, /mcp/capabilities) are not shadowed.
try:
    from server.backend.mcp_api import build_mcp_api, create_default_hub_router

    app.include_router(
        build_mcp_api(
            create_default_hub_router(),
            write_authorizer=require_write_access,
        )
    )
except Exception as _mcp_exc:  # pragma: no cover - defensive mount guard
    import logging as _logging

    _logging.getLogger("hub.mcp").warning("MCP API not mounted: %s", _mcp_exc)

DIST = REPO_ROOT / "server" / "frontend" / "dist"
_SPA_INDEX = DIST / "index.html"
_SPA_ROOT_FILES = {
    "favicon.ico": DIST / "favicon.ico",
    "manifest.webmanifest": DIST / "manifest.webmanifest",
    "robots.txt": DIST / "robots.txt",
}

# Root assets the build (public/) and the offline shell emit beside index.html,
# with the media type each is served as. Exact names only; a filesystem path is
# never derived from request text. A listed asset that is not in dist/ is a 404,
# not the SPA shell: a script or manifest request answered with HTML fails
# opaquely in the browser (and a service worker must never register as HTML).
_ROOT_ASSET_MEDIA_TYPES = {
    "offline-client.js": "text/javascript",
    "sw.js": "text/javascript",
    "offline-manifest.json": "application/json",
    "manifest.json": "application/manifest+json",
    "icon-180.png": "image/png",
    "icon-192.png": "image/png",
    "icon-512.png": "image/png",
    "geo/pr_municipios.geojson": "application/geo+json",
    "branding/aguayluz-pr.png": "image/png",
    "branding/centinelas-pr.png": "image/png",
    "branding/moneysweep-pr.png": "image/png",
    "branding/ovnis-pr.png": "image/png",
    "branding/skywatcher-pr.png": "image/png",
    "branding/spiderweb-pr.png": "image/png",
    "branding/thehub-pr.png": "image/png",
}
_SPA_ROOT_FILES.update({name: DIST / name for name in _ROOT_ASSET_MEDIA_TYPES})


# Directories the build emits beside index.html that are served as files: Vite's
# hashed bundles, and Cesium's runtime (workers, assets, widget CSS), which Cesium
# fetches by URL from /cesium/ (see cesiumRuntimeAssets in vite.config.js).
_STATIC_DIRS = ("assets", "cesium")


def _spa_file(full_path: str) -> Path:
    candidate = _SPA_ROOT_FILES.get(full_path)
    if candidate is not None and candidate.is_file():
        return candidate
    return _SPA_INDEX


def _mount_static_dirs(target: FastAPI, dist: Path) -> None:
    for name in _STATIC_DIRS:
        if (dist / name).is_dir():
            target.mount(f"/{name}", StaticFiles(directory=dist / name), name=name)


def _spa_response(full_path: str) -> FileResponse:
    if full_path.startswith("api/"):
        raise HTTPException(status_code=404, detail="Not found")
    media_type = _ROOT_ASSET_MEDIA_TYPES.get(full_path)
    if media_type is not None:
        candidate = _SPA_ROOT_FILES[full_path]
        if not candidate.is_file():
            raise HTTPException(status_code=404, detail="Not found")
        return FileResponse(candidate, media_type=media_type)
    return FileResponse(_spa_file(full_path))


if DIST.is_dir():
    _mount_static_dirs(app, DIST)

    @app.get("/{full_path:path}")
    def spa(full_path: str):
        # Root files are explicitly allowlisted; all other paths receive the SPA
        # shell. /api/* is handled above; block it here so unknown API paths 404.
        return _spa_response(full_path)
