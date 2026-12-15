"""Client-helper resolution: wrapper prefixes, client objects and factories."""

from __future__ import annotations

from pathlib import Path

from federation_audit.strict_scan import strict_scan_repository


def _write(root: Path, relative_path: str, content: str) -> None:
    file_path = root / relative_path
    file_path.parent.mkdir(parents=True, exist_ok=True)
    file_path.write_text(content, encoding="utf-8")


def _repo() -> dict:
    return {
        "id": "fixture-pr",
        "repository": "fixture/fixture-pr",
        "commit": "a" * 40,
        "workspace_directory": "fixture-pr",
        "entry_points": [],
    }


def _controls(root: Path) -> dict:
    traces, _ = strict_scan_repository(root, _repo())
    return {
        trace.surface["label"]: trace for trace in traces if trace.surface["kind"] == "gui-control"
    }


def _backend(root: Path) -> None:
    _write(
        root,
        "server/app.py",
        "from fastapi import APIRouter, FastAPI\n"
        "app = FastAPI()\n"
        "runs = APIRouter(prefix='/runs')\n"
        "@runs.get('/template')\n"
        "def template(): return {}\n"
        "@runs.post('/{run_id}/control')\n"
        "def control(run_id: str): return {}\n"
        "gis = APIRouter(prefix='/gis')\n"
        "@gis.post('/query')\n"
        "def query(): return {}\n"
        "@gis.post('/export')\n"
        "def export(): return {}\n"
        "app.include_router(runs, prefix='/api')\n"
        "app.include_router(gis, prefix='/api')\n",
    )
    _write(
        root,
        "frontend/src/api/client.js",
        "const trimSlash = (value) => value.replace(/\\/+$/, '');\n"
        "async function request(path, options = {}) {\n"
        "  const baseUrl = trimSlash(options.baseUrl || '/api');\n"
        "  const response = await fetch(`${baseUrl}${path}`, {\n"
        "    method: options.method || 'GET',\n"
        "  });\n"
        "  return response.json();\n"
        "}\n"
        "export const client = {\n"
        "  request,\n"
        "};\n",
    )


def test_wrapper_prefix_resolves_through_client_object_to_route(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/Runs.jsx",
        'import { client } from "./api/client";\n'
        "export default function Runs({ runId }) {\n"
        '  const call = (path, options = {}) => client.request("/runs" + path, { ...options });\n'
        '  const download = async () => { await call("/template"); };\n'
        '  const stop = async () => { await call("/" + runId + "/control", { method: "POST" }); };\n'
        "  return <>\n"
        "    <button onClick={download}>Template</button>\n"
        "    <button onClick={stop}>Stop</button>\n"
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    assert controls["Template"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Template"].observations["resolved_target"] == "GET /api/runs/template"
    # The wrapper's caller supplies the method; a dynamic segment still matches.
    assert controls["Stop"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Stop"].observations["resolved_target"] == "POST /api/runs/{run_id}/control"


def _airspace_client(root: Path) -> None:
    _write(
        root,
        "frontend/src/lib/airspace.js",
        "export function createAirspaceClient(apiBase, fetchImpl = (url, init) => fetch(url, init)) {\n"
        "  const post = (path, body) => fetchImpl(`${apiBase}/gis${path}`, {\n"
        "    method: 'POST',\n"
        "    body: JSON.stringify(body),\n"
        "  })\n"
        "  return {\n"
        "    async queryArea(polygon) {\n"
        "      return (await post('/query', { polygon })).json()\n"
        "    },\n"
        "    async exportArea(polygon, format) {\n"
        "      return (await post('/export', { polygon, format })).blob()\n"
        "    },\n"
        "  }\n"
        "}\n",
    )


def test_factory_client_method_resolves_through_destructured_hook_parameter(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _backend(root)
    _airspace_client(root)
    _write(
        root,
        "frontend/src/Panel.jsx",
        "export function useAnalysis({ mapRef, airspace }) {\n"
        "  const run = () => {\n"
        "    airspace.queryArea(mapRef.current)\n"
        "  }\n"
        "  const exportQuery = (format) => {\n"
        "    airspace.exportArea(mapRef.current, format)\n"
        "  }\n"
        "  return { run, exportQuery }\n"
        "}\n"
        "function Readout({ onExport }) {\n"
        "  return <button onClick={() => onExport('csv')}>Export CSV</button>\n"
        "}\n"
        "export function Panel(state) {\n"
        "  const { run, exportQuery } = state\n"
        "  return <>\n"
        "    <button onClick={run}>Run</button>\n"
        "    <Readout onExport={exportQuery} />\n"
        "  </>\n"
        "}\n",
    )
    _write(
        root,
        "frontend/src/Shell.jsx",
        'import { useMemo, useRef } from "react";\n'
        'import { createAirspaceClient } from "./lib/airspace";\n'
        'import { Panel, useAnalysis } from "./Panel";\n'
        "export default function Shell({ apiBaseUrl }) {\n"
        "  const mapRef = useRef(null);\n"
        "  const airspaceClient = useMemo(() => createAirspaceClient(apiBaseUrl), []);\n"
        "  const analysis = useAnalysis({ mapRef, airspace: airspaceClient });\n"
        "  return <Panel {...analysis} />;\n"
        "}\n",
    )

    controls = _controls(root)

    assert controls["Run"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Run"].observations["resolved_target"] == "POST /api/gis/query"
    assert controls["Export CSV"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Export CSV"].observations["resolved_target"] == "POST /api/gis/export"


def test_helper_resolution_never_invents_a_route_or_a_method_mismatch(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/Missing.jsx",
        'import { client } from "./api/client";\n'
        "export default function Missing() {\n"
        '  const call = (path, options = {}) => client.request("/runs" + path, { ...options });\n'
        '  const absent = async () => { await call("/absent"); };\n'
        '  const wrongMethod = async () => { await call("/template", { method: "DELETE" }); };\n'
        "  return <>\n"
        "    <button onClick={absent}>Absent</button>\n"
        "    <button onClick={wrongMethod}>Wrong method</button>\n"
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    for label in ("Absent", "Wrong method"):
        assert controls[label].classification != "EXECUTABLE_BY_CONTRACT"
        assert controls[label].classification != "CONTRACT_MISMATCH"
        assert "resolved_target" not in controls[label].observations


def test_link_with_click_handler_resolves_to_its_static_route(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _write(
        root,
        "frontend/src/lib/guard.js",
        "let permit = false;\n"
        "export function permitHomeEntry() {\n"
        "  permit = true;\n"
        "}\n"
        "export function cancelEntry(event) {\n"
        "  event.preventDefault();\n"
        "}\n",
    )
    _write(
        root,
        "frontend/src/App.jsx",
        'import { Link, Route } from "react-router-dom";\n'
        'import { cancelEntry, permitHomeEntry } from "./lib/guard";\n'
        "export default function App() {\n"
        "  return <>\n"
        '    <Route path="/" element={<div />} />\n'
        '    <Link to="/" onClick={permitHomeEntry}>Home</Link>\n'
        '    <Link to="/" onClick={cancelEntry}>Cancelled</Link>\n'
        '    <Link to="/nowhere" onClick={permitHomeEntry}>Nowhere</Link>\n'
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    assert controls["Home"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Home"].observations["resolved_target"] == "/"
    assert "target_missing" not in controls["Home"].observations
    assert controls["Cancelled"].classification != "EXECUTABLE_BY_CONTRACT"
    assert controls["Nowhere"].classification != "EXECUTABLE_BY_CONTRACT"


def test_unfollowed_caller_options_leave_the_method_unknown(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/Opaque.jsx",
        'import { client } from "./api/client";\n'
        "export default function Opaque({ init }) {\n"
        '  const send = async () => { await client.request("/runs/template", { ...init }); };\n'
        "  return <button onClick={send}>Send</button>;\n"
        "}\n",
    )

    controls = _controls(root)

    # `init` may carry any method, so GET /api/runs/template is not assumed.
    assert "resolved_target" not in controls["Send"].observations


def test_forwarded_fetch_options_assume_get_only_when_provably_absent(tmp_path: Path):
    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/api/runs.js",
        "async function request(path, init) {\n"
        "  const response = await fetch(`${apiBase}${path}`, init);\n"
        "  return response.json();\n"
        "}\n"
        "export const runsClient = { request };\n",
    )
    _write(
        root,
        "frontend/src/Forwarded.jsx",
        'import { runsClient } from "./api/runs";\n'
        "export default function Forwarded({ init, verb }) {\n"
        '  const plain = async () => { await runsClient.request("/runs/template"); };\n'
        '  const opaque = async () => { await runsClient.request("/runs/template", init); };\n'
        '  const dynamic = async () => { await runsClient.request("/runs/template", { method: verb }); };\n'
        "  const overridden = async () => {\n"
        '    await runsClient.request("/runs/template", { method: "GET", ...init });\n'
        "  };\n"
        "  const pinned = async () => {\n"
        '    await runsClient.request("/runs/template", { ...init, method: "GET" });\n'
        "  };\n"
        "  return <>\n"
        "    <button onClick={plain}>Plain</button>\n"
        "    <button onClick={opaque}>Opaque</button>\n"
        "    <button onClick={dynamic}>Dynamic</button>\n"
        "    <button onClick={overridden}>Overridden</button>\n"
        "    <button onClick={pinned}>Pinned</button>\n"
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    # No options argument at all: fetch(url, undefined) is a GET.
    assert controls["Plain"].classification == "EXECUTABLE_BY_CONTRACT"
    assert controls["Plain"].observations["resolved_target"] == "GET /api/runs/template"
    # The caller's options can carry any method, so no route is claimed:
    # an identifier passed straight through, a method held in a variable, and
    # a spread that comes after (and so may replace) a literal method.
    for label in ("Opaque", "Dynamic", "Overridden"):
        assert "resolved_target" not in controls[label].observations, label
    # A literal method after the spread is the one fetch uses.
    assert controls["Pinned"].observations["resolved_target"] == "GET /api/runs/template"


def test_comments_in_fetch_options_neither_hide_nor_invent_a_method(tmp_path: Path):
    # Comments are not code. One in front of a key or a spread must not hide
    # it (a hidden POST, or a hidden opaque spread, would read as GET), and
    # punctuation inside one must not split or nest the object literal.
    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/api/runs.js",
        "async function request(path, init) {\n"
        "  const response = await fetch(`${apiBase}${path}`, init);\n"
        "  return response.json();\n"
        "}\n"
        "export const runsClient = { request };\n",
    )
    _write(
        root,
        "frontend/src/Commented.jsx",
        'import { runsClient } from "./api/runs";\n'
        "export default function Commented({ init }) {\n"
        "  const block = async () => {\n"
        '    await runsClient.request("/runs/r1/control", { /* request verb */ method: "POST" });\n'
        "  };\n"
        "  const line = async () => {\n"
        '    await runsClient.request("/runs/r1/control", {\n'
        "      // the verb\n"
        '      method: "POST",\n'
        "    });\n"
        "  };\n"
        "  const spread = async () => {\n"
        '    await runsClient.request("/runs/template", { /* caller options */ ...init });\n'
        "  };\n"
        "  const punctuated = async () => {\n"
        '    await runsClient.request("/runs/template", { method: "GET" /* not: {POST, PUT */ });\n'
        "  };\n"
        "  return <>\n"
        "    <button onClick={block}>Block</button>\n"
        "    <button onClick={line}>Line</button>\n"
        "    <button onClick={spread}>Spread</button>\n"
        "    <button onClick={punctuated}>Punctuated</button>\n"
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    for label in ("Block", "Line"):
        target = controls[label].observations.get("resolved_target")
        assert target == "POST /api/runs/{run_id}/control", (label, target)
    assert "resolved_target" not in controls["Spread"].observations
    assert controls["Punctuated"].observations["resolved_target"] == "GET /api/runs/template"


def test_a_comment_that_depends_on_how_a_less_than_sign_is_read_leaves_the_method_unknown(
    tmp_path: Path,
):
    # Options text can join fragments from several files, so its dialect is not
    # known. A "<" read as JSX (JavaScript), type parameters (.tsx) or a type
    # assertion (.ts) can each hide the comment in front of ``method``. Read the
    # wrong way, the hidden POST below is taken as GET and matches the GET route
    # on /runs/template; since no reading can be preferred, nothing is assumed.
    from federation_audit.client_helpers import _method

    root = tmp_path / "fixture-pr"
    _backend(root)
    _write(
        root,
        "frontend/src/api/runs.js",
        "async function request(path, init) {\n"
        "  const response = await fetch(`${apiBase}${path}`, init);\n"
        "  return response.json();\n"
        "}\n"
        "export const runsClient = { request };\n",
    )
    _write(
        root,
        "frontend/src/Generic.tsx",
        'import { runsClient } from "./api/runs";\n'
        "export default function Generic({ b }) {\n"
        "  const generic = async () => {\n"
        '    await runsClient.request("/runs/template", {\n'
        '      headers: (<T,>(x: T) => x)({}), /* override */ method: "POST",\n'
        "    });\n"
        "  };\n"
        "  const bounded = async () => {\n"
        '    await runsClient.request("/runs/template", {\n'
        "      headers: (<T extends object>(x: T) => x)({}),\n"
        "      // the verb\n"
        '      method: "POST",\n'
        "    });\n"
        "  };\n"
        "  const element = async () => {\n"
        '    await runsClient.request("/runs/template", {\n'
        '      body: <Badge extends={b}>x</Badge>, /* override */ method: "POST",\n'
        "    });\n"
        "  };\n"
        "  return <>\n"
        "    <button onClick={generic}>Generic</button>\n"
        "    <button onClick={bounded}>Bounded</button>\n"
        "    <button onClick={element}>Element</button>\n"
        "  </>;\n"
        "}\n",
    )

    controls = _controls(root)

    for label in ("Generic", "Bounded", "Element"):
        assert "resolved_target" not in controls[label].observations, label
    assert _method("{ headers: (<T,>(x: T) => x)({}), /* override */ method: 'POST' }") is None
    assert _method("{ body: <Badge extends={b}>x</Badge>, /* override */ method: 'POST' }") is None
    assert _method("{ el: <HTMLElement>node, /* override */ method: 'POST' }") is None
    # Without a "<", every reading finds the same comments and they are removed.
    assert _method("{ /* verb */ method: 'POST' }") == "POST"
    assert _method("{ headers: { a: 1 < 2 }, /* verb */ method: 'PUT' }") == "PUT"


def test_string_literal_patterns_stay_linear_on_backslash_runs():
    # A backslash used to be matchable both as an escape and as an ordinary
    # character, so a run of "\a" pairs had exponentially many parses (CodeQL
    # py/redos). 5000 pairs would never finish under the old patterns.
    import time

    from federation_audit import client_helpers

    hostile = '"' + "\\a" * 5000
    start = time.perf_counter()
    client_helpers._PAREN_LITERAL.search("(" + hostile)
    client_helpers._CONCAT.search(hostile + ' + "x"')
    assert time.perf_counter() - start < 1.0

    # An escaped quote does not close the literal, as in JavaScript.
    assert client_helpers._PAREN_LITERAL.search('("a\\"b")').group(1) == '"a\\"b"'
    assert client_helpers._PAREN_LITERAL.search('("\\")') is None
