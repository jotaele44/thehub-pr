from __future__ import annotations

import ast
import json
import re
import subprocess
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .jsx_text import TextSegment, iter_text_segments, source_dialect
from .scanner import is_test_source
from .strict_scan import strict_scan_repository

MUTATING = {"POST", "PUT", "PATCH", "DELETE"}
ROUTE_RE = re.compile(r"<Route\b[^>]*\bpath\s*=\s*[\"']([^\"']+)[\"']", re.S)
NAV_RE = re.compile(
    r"(?:\bto|\bhref|\bpath)\s*=\s*(?:[\"']([^\"']+)[\"']|\{[\"']([^\"']+)[\"']\})"
    r"|\bpath\s*:\s*[\"']([^\"']+)[\"']",
    re.S,
)
# High-strength state words. They are looked for only in text a user can see
# (string literals, template literals and JSX text, via ``iter_text_segments``),
# never in comments, identifiers or attribute names.
RISKY_WORD_RE = re.compile(r"\b(?:CERTIFIED|CURRENT|LIVE|CONFIRMED|AUTHORITATIVE)\b", re.I)
# A claim word inside code is not copy: module specifiers, URL and API paths, storage and
# message keys, element ids, enum values and CSS class lists.
CODE_JOINER_RE = re.compile(r"[/@_.:]")
CSS_TOKEN_RE = re.compile(r"[a-z0-9:/\[\]().%_!#-]+")
TOKEN_EDGE = "\"'`()[]{},;:!?."
PLACEHOLDER = "${\u2026}"


@dataclass(frozen=True)
class Finding:
    code: str
    repository: str
    dimension: str
    subject: str
    detail: str
    evidence: tuple[str, ...] = ()
    severity: str = "P1"

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "repository": self.repository,
            "dimension": self.dimension,
            "subject": self.subject,
            "detail": self.detail,
            "evidence": list(self.evidence),
            "severity": self.severity,
        }


def _load(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8", errors="replace")


def _iter_files(root: Path, configured: Iterable[str]) -> Iterable[Path]:
    seen: set[Path] = set()
    for raw in configured:
        path = root / raw
        if path.is_file():
            seen.add(path)
        elif path.is_dir():
            for item in path.rglob("*"):
                if (
                    item.is_file()
                    and item.suffix.lower() in {".js", ".jsx", ".ts", ".tsx", ".vue"}
                    and not is_test_source(item.relative_to(root))
                ):
                    seen.add(item)
    yield from sorted(seen)


def _git_head(root: Path) -> str | None:
    if not (root / ".git").exists():
        return None
    try:
        return subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def _normal_route(value: str) -> str:
    value = value.strip()
    if not value:
        return value
    method, sep, path = value.partition(" ")
    if sep and method.upper() in {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}:
        return f"{method.upper()} {path.rstrip('/') or '/'}"
    return value.rstrip("/") or "/"


def _route_decorator_path(route: Any) -> str | None:
    for item in route.evidence:
        if item.startswith("decorator:"):
            return _normal_route(item.removeprefix("decorator:") or "/")
    return None


def _capability_endpoint_bindings(
    endpoint: str,
    backend_files: set[str],
    routes: Iterable[Any],
) -> tuple[set[str], str | None]:
    normalized = _normal_route(endpoint)
    method, separator, path = normalized.partition(" ")
    if not separator:
        return set(), f"invalid-endpoint:{endpoint}"

    eligible = [
        route
        for route in routes
        if route.method.upper() == method
        and (not backend_files or route.source in backend_files)
    ]
    local = [route for route in eligible if _route_decorator_path(route) == path]
    declarations = {
        (route.source, route.line, route.handler, route.router_symbol)
        for route in local
    }
    if len(declarations) == 1:
        return {
            _normal_route(f"{route.method} {route.path}")
            for route in local
        }, None
    if len(declarations) > 1:
        evidence = ",".join(
            f"{source}:{line}:{handler}:{router}"
            for source, line, handler, router in sorted(declarations)
        )
        return set(), f"ambiguous-endpoint:{endpoint}:{evidence}"

    exact = [route for route in eligible if _normal_route(route.path) == path]
    exact_keys = {_normal_route(f"{route.method} {route.path}") for route in exact}
    if len(exact_keys) == 1:
        return exact_keys, None
    if len(exact_keys) > 1:
        return set(), f"ambiguous-mounted-endpoint:{endpoint}:{','.join(sorted(exact_keys))}"
    return set(), f"unresolved-endpoint:{endpoint}"


def _existing_capability_bindings(
    root: Path,
    contract: dict[str, Any],
    routes: Iterable[Any],
) -> tuple[set[str], set[str], list[str]]:
    backend_bindings: set[str] = set()
    gui: set[str] = set()
    gaps: list[str] = []
    for rel in contract.get("discovery", {}).get("existing_gui_capability_manifests", []):
        path = root / rel
        if not path.is_file():
            gaps.append(f"missing-existing-gui-manifest:{rel}")
            continue
        try:
            manifest = _load(path)
        except (OSError, json.JSONDecodeError) as exc:
            gaps.append(f"invalid-existing-gui-manifest:{rel}:{type(exc).__name__}")
            continue
        for capability in manifest.get("capabilities", []):
            if capability.get("status") not in {None, "active", "staged"}:
                continue
            capability_id = str(capability.get("id", "unknown"))
            backend = capability.get("backend", {})
            backend_files = {
                str(item) for item in backend.get("files", []) if isinstance(item, str)
            }
            for endpoint in backend.get("endpoints", []):
                if isinstance(endpoint, str):
                    bindings, gap = _capability_endpoint_bindings(
                        endpoint,
                        backend_files,
                        routes,
                    )
                    backend_bindings.update(bindings)
                    if gap:
                        gaps.append(f"existing-gui-endpoint:{rel}:{capability_id}:{gap}")
            for route in capability.get("frontend", {}).get("routes", []):
                if isinstance(route, str):
                    gui.add(_normal_route(route))
    return backend_bindings, gui, gaps


def _gui_routes(root: Path, contract: dict[str, Any]) -> tuple[set[str], dict[str, str]]:
    routes: set[str] = set()
    evidence: dict[str, str] = {}
    for rel in contract["discovery"].get("route_files", []):
        path = root / rel
        if not path.is_file():
            continue
        source = _read(path)
        for match in ROUTE_RE.finditer(source):
            route = _normal_route(match.group(1))
            routes.add(route)
            evidence.setdefault(route, f"{rel}:{source[:match.start()].count(chr(10)) + 1}")
    return routes, evidence


def _navigation_targets(root: Path, contract: dict[str, Any]) -> set[str]:
    targets: set[str] = set()
    for rel in contract["discovery"].get("navigation_files", []):
        path = root / rel
        if not path.is_file():
            continue
        source = _read(path)
        for match in NAV_RE.finditer(source):
            value = next((group for group in match.groups() if group), None)
            if value and value.startswith("/"):
                targets.add(_normal_route(value))
    return targets


def _allowlisted(value: str, entries: list[dict[str, Any]]) -> bool:
    for entry in entries:
        try:
            if re.search(entry["pattern"], value):
                return True
        except re.error:
            continue
    return False


def _declared_read_only_post(value: str, entries: list[dict[str, Any]]) -> bool:
    for entry in entries:
        if not str(entry.get("rationale", "")).strip() or not entry.get("evidence"):
            continue
        if _normal_route(str(entry.get("route", ""))) == value:
            return True
    return False


def _guard_text_matches(text: str, patterns: list[str]) -> bool:
    structural_patterns = {r"Depends\(", r"dependencies\s*="}
    for pattern in patterns:
        if pattern in structural_patterns:
            continue
        try:
            if re.search(pattern, text):
                return True
        except re.error:
            continue
    return False


def _guarded(root: Path, route: Any, patterns: list[str]) -> bool:
    path = root / route.source
    if not path.is_file():
        return False
    source = _read(path)
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return False

    for node in ast.walk(tree):
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        if node.name != route.handler or not any(
            decorator.lineno == route.line for decorator in node.decorator_list
        ):
            continue
        route_text = ast.get_source_segment(source, node) or ""
        route_text += "\n" + "\n".join(
            ast.get_source_segment(source, decorator) or ""
            for decorator in node.decorator_list
        )
        if _guard_text_matches(route_text, patterns):
            return True

    for node in ast.walk(tree):
        if isinstance(node, (ast.Assign, ast.AnnAssign)):
            value = node.value
            if not isinstance(value, ast.Call):
                continue
            function_name = (
                value.func.id
                if isinstance(value.func, ast.Name)
                else value.func.attr
                if isinstance(value.func, ast.Attribute)
                else ""
            )
            if function_name != "APIRouter":
                continue
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            if not any(
                isinstance(target, ast.Name) and target.id == route.router_symbol
                for target in targets
            ):
                continue
            dependencies = next(
                (keyword.value for keyword in value.keywords if keyword.arg == "dependencies"),
                None,
            )
            dependency_text = ast.get_source_segment(source, dependencies) if dependencies else ""
            if dependency_text and _guard_text_matches(dependency_text, patterns):
                return True
    return False


def _provenance_text(root: Path, contract: dict[str, Any]) -> str:
    files = contract.get("provenance", {}).get("frontend_evidence_files", [])
    return "\n".join(_read(root / rel) for rel in files if (root / rel).is_file())


def _token_variants(field: str) -> tuple[str, ...]:
    parts = field.split("_")
    camel = parts[0] + "".join(part[:1].upper() + part[1:] for part in parts[1:])
    return field, camel, field.replace("_", "-")


def _risky_claims(root: Path, contract: dict[str, Any]) -> list[tuple[str, str, int]]:
    claims: list[tuple[str, str, int]] = []
    frontend = contract["discovery"].get("frontend_roots", [])
    for path in _iter_files(root, frontend):
        rel = path.relative_to(root).as_posix()
        source = _read(path)
        for segment in iter_text_segments(source, dialect=source_dialect(path)):
            match = next(
                (m for m in RISKY_WORD_RE.finditer(segment.text) if _reads_as_copy(segment, m)), None
            )
            if match is None:
                continue
            text = " ".join(segment.text.split())[:180]
            # A template's text joins its parts with "${…}", so only its start
            # offset maps back to the source; other segments are raw slices.
            offset = segment.offset if segment.kind == "template" else segment.offset + match.start()
            claims.append((text, rel, source.count("\n", 0, offset) + 1))
            if len(claims) >= 250:
                return claims
    return claims


def _reads_as_copy(segment: TextSegment, match: re.Match[str]) -> bool:
    """Whether a claim word is one a person reads, rather than part of code."""
    text = segment.text.strip()
    if not any(ch.isspace() for ch in text):
        if segment.kind == "jsx":
            return True  # a word between tags is always shown
        # A one-token literal is a key, id, path, module specifier or enum value, unless
        # it is a word with capitals, such as a 'LIVE' or 'Live' badge.
        if CODE_JOINER_RE.search(text) or text.islower():
            return False
        return True
    tokens = [token for token in text.split() if token != PLACEHOLDER]
    css_like = [token for token in tokens if CSS_TOKEN_RE.fullmatch(token)]
    marked = [token for token in tokens if "-" in token or any(ch.isdigit() for ch in token)]
    if tokens and len(css_like) == len(tokens) and 2 * len(marked) >= len(tokens):
        return False  # a CSS class list
    start, end = match.start(), match.end()
    raw = segment.text
    while start and not raw[start - 1].isspace():
        start -= 1
    while end < len(raw) and not raw[end].isspace():
        end += 1
    token = raw[start:end].strip(TOKEN_EDGE)
    return not (token.startswith(("/", "@", "./", "../")) or "://" in token)


def _claim_declared(text: str, contract: dict[str, Any]) -> bool:
    for claim in contract.get("state_claims", []):
        try:
            if re.search(claim["frontend_pattern"], text, flags=re.I):
                return True
        except re.error:
            continue
    return False


def _authority_findings(repo_id: str, contract: dict[str, Any], matrix: dict[str, Any]) -> list[Finding]:
    expected = matrix.get("repositories", {}).get(repo_id)
    if not expected:
        return [
            Finding(
                "AUTHORITY_UNDECLARED",
                repo_id,
                "authority",
                repo_id,
                "Repository has no federation authority row.",
                severity="P0",
            )
        ]
    mapping = {
        "semantic_authority": "semantic_authority",
        "mutation_authority": "mutation_authority",
        "identity_authority": "identity_authority",
        "geometry_authority": "geometry_authority",
        "provenance_authority": "provenance_authority",
    }
    findings: list[Finding] = []
    for field, expected_field in mapping.items():
        actual = contract.get("authority", {}).get(field)
        target = expected.get(expected_field)
        if actual != target:
            findings.append(
                Finding(
                    "AUTHORITY_DRIFT",
                    repo_id,
                    "authority",
                    field,
                    f"contract={actual!r} federation_matrix={target!r}",
                    ("federation-audit/manifests/gui-backend-authority-matrix.json",),
                    "P0",
                )
            )
    return findings


def audit_repository(
    repo_root: Path,
    repo: dict[str, Any],
    contract: dict[str, Any],
    *,
    contract_source: str,
    authority_matrix: dict[str, Any],
) -> dict[str, Any]:
    repo_id = repo["id"]
    findings: list[Finding] = []
    expected_sha = repo["commit"]

    if contract.get("repository", "").lower() != repo["repository"].lower():
        findings.append(
            Finding(
                "CONTRACT_REPOSITORY_MISMATCH",
                repo_id,
                "authority",
                "repository",
                "Contract repository does not match audit manifest.",
                severity="P0",
            )
        )
    if contract.get("source_commit") != expected_sha:
        findings.append(
            Finding(
                "CONTRACT_SHA_DRIFT",
                repo_id,
                "state",
                "source_commit",
                f"contract={contract.get('source_commit')} manifest={expected_sha}",
                severity="P0",
            )
        )
    actual_sha = _git_head(repo_root)
    if actual_sha and actual_sha != expected_sha:
        findings.append(
            Finding(
                "WORKSPACE_SHA_DRIFT",
                repo_id,
                "state",
                "HEAD",
                f"workspace={actual_sha} manifest={expected_sha}",
                severity="P0",
            )
        )
    if contract_source != "repository":
        findings.append(
            Finding(
                "CONTRACT_NOT_LOCAL",
                repo_id,
                "authority",
                ".federation/gui_backend_contract.json",
                "Parity contract is using control-plane fallback rather than a repository-local contract.",
                severity="P1",
            )
        )

    traces, index = strict_scan_repository(repo_root, repo)
    existing_backend, existing_gui, manifest_gaps = _existing_capability_bindings(
        repo_root,
        contract,
        index.routes,
    )
    for gap in manifest_gaps:
        findings.append(Finding("CAPABILITY_MANIFEST_GAP", repo_id, "executability", gap, gap))

    resolved_gui_targets = {
        _normal_route(str(trace.observations.get("resolved_target")))
        for trace in traces
        if trace.surface.get("kind") == "gui-control" and trace.observations.get("resolved_target")
    }
    accounted_backend = existing_backend | resolved_gui_targets
    backend_allow = contract.get("backend_only_allowlist", [])
    for backend_route in index.routes:
        key = _normal_route(f"{backend_route.method} {backend_route.path}")
        if key not in accounted_backend and not _allowlisted(key, backend_allow):
            findings.append(
                Finding(
                    "UNCLASSIFIED_BACKEND",
                    repo_id,
                    "executability",
                    key,
                    "Backend route is neither GUI-bound nor explicitly classified as intentional "
                    "backend-only.",
                    (f"{backend_route.source}:{backend_route.line}",),
                    "P1",
                )
            )

    bad_gui = {
        "UI_NO_OP",
        "TARGET_MISSING",
        "CONTRACT_MISMATCH",
        "PARTIALLY_WIRED",
        "PRECONDITION_UNDECLARED",
        "RUNTIME_FAILURE",
    }
    gui_allow = contract.get("gui_only_allowlist", [])
    for trace in traces:
        if trace.surface.get("kind") != "gui-control" or trace.classification not in bad_gui:
            continue
        subject = f"{trace.surface.get('source')}:{trace.surface.get('line')}:{trace.surface.get('label')}"
        if _allowlisted(subject, gui_allow):
            continue
        findings.append(
            Finding(
                "GUI_ONLY_UNJUSTIFIED",
                repo_id,
                "executability",
                subject,
                f"GUI control classified {trace.classification}.",
                tuple(e.value for e in trace.evidence[:5]),
                "P0" if trace.classification in {"TARGET_MISSING", "CONTRACT_MISMATCH"} else "P1",
            )
        )

    gui_routes, route_evidence = _gui_routes(repo_root, contract)
    nav_targets = _navigation_targets(repo_root, contract)
    for gui_route in sorted(gui_routes):
        if gui_route in {"/", "*"} or gui_route.startswith("*"):
            continue
        if (
            gui_route in existing_gui
            or gui_route in nav_targets
            or _allowlisted(gui_route, gui_allow)
        ):
            continue
        findings.append(
            Finding(
                "UNCLASSIFIED_GUI_ROUTE",
                repo_id,
                "executability",
                gui_route,
                "GUI route is not mapped by the reviewed capability contract and has no declared "
                "navigation/presentation-only classification.",
                (route_evidence.get(gui_route, "route-file"),),
                "P2",
            )
        )

    public_mutations = {
        _normal_route(value)
        for value in contract.get("auth", {}).get("explicit_public_mutations", [])
    }
    read_only_posts = contract.get("auth", {}).get("read_only_post_routes", [])
    guard_patterns = contract.get("auth", {}).get("guard_patterns", [])
    for mutation_route in index.routes:
        if mutation_route.method not in MUTATING:
            continue
        key = _normal_route(f"{mutation_route.method} {mutation_route.path}")
        if key in public_mutations:
            continue
        if mutation_route.method == "POST" and _declared_read_only_post(key, read_only_posts):
            continue
        if not _guarded(repo_root, mutation_route, guard_patterns):
            findings.append(
                Finding(
                    "AUTH_DRIFT_UNGUARDED_MUTATION",
                    repo_id,
                    "auth",
                    key,
                    "Mutating route has no configured guard pattern in its decorator/handler window "
                    "and is not explicitly public.",
                    (f"{mutation_route.source}:{mutation_route.line}",),
                    "P0",
                )
            )

    provenance_text = _provenance_text(repo_root, contract).lower()
    for field in contract.get("provenance", {}).get("required_fields_when_available", []):
        if not any(variant.lower() in provenance_text for variant in _token_variants(field)):
            findings.append(
                Finding(
                    "PROVENANCE_GAP",
                    repo_id,
                    "provenance",
                    field,
                    "Required provenance field is not represented in the configured GUI provenance "
                    "evidence files.",
                    tuple(contract.get("provenance", {}).get("frontend_evidence_files", [])),
                    "P2",
                )
            )

    for text, rel, line in _risky_claims(repo_root, contract):
        if not _claim_declared(text, contract):
            findings.append(
                Finding(
                    "UNDECLARED_STATE_CLAIM",
                    repo_id,
                    "state",
                    text,
                    "High-strength GUI state language has no declared backend predicate.",
                    (f"{rel}:{line}",),
                    "P1",
                )
            )

    devices = contract.get("devices", {})
    if devices.get("native_ios"):
        evidence_files = devices.get("native_evidence_files", [])
        if not evidence_files or not any((repo_root / rel).is_file() for rel in evidence_files):
            findings.append(
                Finding(
                    "DEVICE_DRIFT_NATIVE_UNEVIDENCED",
                    repo_id,
                    "device",
                    "native_ios",
                    "Contract claims native iOS but no configured native evidence file exists.",
                    severity="P1",
                )
            )

    findings.extend(_authority_findings(repo_id, contract, authority_matrix))

    runtime_evidence = contract.get("runtime_evidence", {})
    for dimension in ("data", "identity", "geometry", "device"):
        entry = runtime_evidence.get(dimension, {}) if isinstance(runtime_evidence, dict) else {}
        if entry.get("state") != "PASS":
            findings.append(
                Finding(
                    "RUNTIME_DIMENSION_OPEN",
                    repo_id,
                    dimension,
                    dimension,
                    "Dimension requires an explicit runtime PASS receipt; static wiring is insufficient.",
                    tuple(entry.get("evidence", [])) if isinstance(entry, dict) else (),
                    "P1",
                )
            )

    dimensions = contract.get("policy", {}).get("dimensions", [])
    by_dimension: dict[str, str] = {}
    for dimension in dimensions:
        dimension_findings = [finding for finding in findings if finding.dimension == dimension]
        if not dimension_findings:
            by_dimension[dimension] = "PASS"
        elif any(finding.severity == "P0" for finding in dimension_findings):
            by_dimension[dimension] = "BLOCKED"
        else:
            by_dimension[dimension] = "OPEN"

    material = [finding for finding in findings if finding.severity in {"P0", "P1", "P2"}]
    state = "BLOCKED" if any(f.severity == "P0" for f in material) else "OPEN" if material else "PASS"
    return {
        "repository": repo_id,
        "repository_full_name": repo["repository"],
        "source_commit": expected_sha,
        "contract_source": contract_source,
        "state": state,
        "dimensions": by_dimension,
        "inventory": {
            "backend_routes": len(index.routes),
            "gui_routes": len(gui_routes),
            "strict_traces": len(traces),
            "reviewed_backend_bindings": len(existing_backend),
            "reviewed_gui_bindings": len(existing_gui),
            "resolved_gui_api_targets": len(resolved_gui_targets),
            "resolver_gaps": len(index.gaps),
        },
        "resolver_gaps": index.gaps,
        "findings": [finding.to_dict() for finding in findings],
        "material_residue": len(material),
    }


def certify_federation(
    workspace_root: Path,
    manifest: dict[str, Any],
    *,
    authority_matrix: dict[str, Any],
    fallback_contract_root: Path | None = None,
) -> dict[str, Any]:
    reports: list[dict[str, Any]] = []
    workspace_gaps: list[str] = []
    for repo in manifest["repositories"]:
        root = workspace_root / repo["workspace_directory"]
        if not root.is_dir():
            workspace_gaps.append(repo["workspace_directory"])
            continue
        local = root / ".federation" / "gui_backend_contract.json"
        fallback = fallback_contract_root / f"{repo['id']}.json" if fallback_contract_root else None
        if local.is_file():
            contract = _load(local)
            source = "repository"
        elif fallback and fallback.is_file():
            contract = _load(fallback)
            source = "control-plane-fallback"
        else:
            reports.append(
                {
                    "repository": repo["id"],
                    "repository_full_name": repo["repository"],
                    "source_commit": repo["commit"],
                    "contract_source": "missing",
                    "state": "BLOCKED",
                    "dimensions": {},
                    "inventory": {},
                    "resolver_gaps": [],
                    "findings": [
                        Finding(
                            "MISSING_GUI_BACKEND_CONTRACT",
                            repo["id"],
                            "authority",
                            ".federation/gui_backend_contract.json",
                            "Repository has no GUI/backend parity contract.",
                            severity="P0",
                        ).to_dict()
                    ],
                    "material_residue": 1,
                }
            )
            continue
        reports.append(
            audit_repository(
                root,
                repo,
                contract,
                contract_source=source,
                authority_matrix=authority_matrix,
            )
        )

    residue = sum(int(report.get("material_residue", 0)) for report in reports) + len(workspace_gaps)
    blocked = bool(workspace_gaps) or any(report.get("state") == "BLOCKED" for report in reports)
    certified = not blocked and residue == 0 and len(reports) == len(manifest["repositories"])
    return {
        "schema_version": "federation.gui-backend-parity-report/1.0",
        "certified": certified,
        "state": "PASS" if certified else "BLOCKED" if blocked else "OPEN",
        "repositories": reports,
        "workspace_gaps": workspace_gaps,
        "summary": {
            "repositories_expected": len(manifest["repositories"]),
            "repositories_audited": len(reports),
            "material_residue": residue,
            "p0": sum(1 for r in reports for f in r.get("findings", []) if f.get("severity") == "P0"),
            "p1": sum(1 for r in reports for f in r.get("findings", []) if f.get("severity") == "P1"),
            "p2": sum(1 for r in reports for f in r.get("findings", []) if f.get("severity") == "P2"),
        },
    }
