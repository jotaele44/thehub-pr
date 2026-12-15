from __future__ import annotations

import json
from pathlib import Path

from federation_audit.jsx_text import iter_text_segments
from federation_audit.parity import _risky_claims


def _texts(source: str) -> list[str]:
    return [segment.text for segment in iter_text_segments(source)]


def test_string_and_template_literals_are_text():
    source = "const a = 'LIVE';\nconst b = \"Certified\";\nconst c = `Live view: ${cam.name} now`;\n"
    assert _texts(source) == ["LIVE", "Certified", "Live view: ${…} now"]


def test_comments_and_identifiers_are_not_text():
    source = (
        "// The current tab is LIVE\n"
        "/* Certified by the backend */\n"
        "ref.current = live.CURRENT + 1;\n"
        "const n = 'ok';\n"
    )
    assert _texts(source) == ["ok"]


def test_attribute_names_are_not_text_but_attribute_values_are():
    source = '<p role="status" aria-live="polite" title="Current view">Hi</p>'
    assert _texts(source) == ["status", "polite", "Current view", "Hi"]


def test_jsx_text_with_apostrophes_does_not_open_a_string():
    source = (
        "export default function A({ n }) {\n"
        "  return (\n"
        "    <div className=\"x\">\n"
        "      Don't trust it until it's certified\n"
        "      {n > 1 && <b>{n} items</b>}\n"
        "      {/* a comment that says LIVE */}\n"
        "    </div>\n"
        "  );\n"
        "}\n"
    )
    assert _texts(source) == ["x", "Don't trust it until it's certified", "items"]


def test_comparison_is_not_jsx_and_regex_quotes_are_not_strings():
    source = (
        "if (a < b) x = 1;\n"
        "const re = /[\"']live/g;\n"
        "const ratio = total / count / 2;\n"
        "const s = 'confirmed';\n"
    )
    assert _texts(source) == ["confirmed"]


def test_arrow_returning_jsx_and_fragments():
    source = "const A = () => <>Live <i>feed</i></>;\nconst B = (x) => x;\n"
    assert _texts(source) == ["Live", "feed"]


def test_nested_template_inside_jsx_expression():
    source = "<span title={`Live view: ${camera.name}`}>{label}</span>"
    assert _texts(source) == ["Live view: ${…}"]


def test_unterminated_input_does_not_raise():
    for source in ["<div>{", "`abc ${", "'abc", "/* x", "<a href=\"x", "<b>text"]:
        list(iter_text_segments(source))


def test_segment_offsets_point_at_the_source():
    source = "const x = 1;\n<p>\n  Current stage\n</p>\n"
    (segment,) = list(iter_text_segments(source))
    assert segment.kind == "jsx"
    assert source[segment.offset : segment.offset + len(segment.text)] == "Current stage"


def _contract() -> dict:
    return {"discovery": {"frontend_roots": ["frontend/src"]}}


def _write(root: Path, rel: str, text: str) -> None:
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_risky_claims_reads_only_user_visible_text(tmp_path: Path):
    root = tmp_path / "repo"
    _write(
        root,
        "frontend/src/Panel.jsx",
        "// Shows the CURRENT stage of the LIVE job.\n"
        "export function Panel({ job, ref }) {\n"
        "  ref.current = job;\n"
        "  return (\n"
        "    <section className=\"x\" aria-live=\"polite\">\n"
        "      <h2>Current stage: {job.stage}</h2>\n"
        "      <p title=\"not yet certified\">{job.status === 'LIVE' ? 'On air' : 'Off'}</p>\n"
        "    </section>\n"
        "  );\n"
        "}\n",
    )
    _write(root, "frontend/src/data.json.js", json.dumps({"a": 1}))

    claims = _risky_claims(root, _contract())

    assert claims == [
        ("Current stage:", "frontend/src/Panel.jsx", 6),
        ("not yet certified", "frontend/src/Panel.jsx", 7),
        ("LIVE", "frontend/src/Panel.jsx", 7),
    ]


def test_claim_words_inside_code_tokens_are_not_claims(tmp_path: Path):
    root = tmp_path / "repo"
    _write(
        root,
        "frontend/src/Live.jsx",
        "import { model } from '@/live/aircraftModel';\n"
        "const KEY = 'skywatcher.live.settings.v1';\n"
        "const url = `/console/live/trace/${hex}`;\n"
        "const mode = 'live';\n"
        "export function Live() {\n"
        "  return (\n"
        "    <form>\n"
        "      <input id=\"live-units\" autoComplete=\"current-password\" />\n"
        "      <span className={cn('h-4 w-4 fill-current', `flex ${x} text-current`)}>x</span>\n"
        "      <p>Live refresh interval (s)</p>\n"
        "      <p>{'The batch is not certified.'}</p>\n"
        "      <b>LIVE</b><i>Hub-confirmed</i><em>(current)</em><s>non-live</s>\n"
        "      <p>{`${n} historical/current rows`}</p><p>{'WFS path not live-certified'}</p>\n"
        "      <p>{'Open /live for the map'}</p><p>{label('Live')}</p>\n"
        "    </form>\n"
        "  );\n"
        "}\n",
    )

    claims = _risky_claims(root, _contract())

    assert claims == [
        ("Live refresh interval (s)", "frontend/src/Live.jsx", 10),
        ("The batch is not certified.", "frontend/src/Live.jsx", 11),
        ("LIVE", "frontend/src/Live.jsx", 12),
        ("Hub-confirmed", "frontend/src/Live.jsx", 12),
        ("(current)", "frontend/src/Live.jsx", 12),
        ("non-live", "frontend/src/Live.jsx", 12),
        ("${\u2026} historical/current rows", "frontend/src/Live.jsx", 13),
        ("WFS path not live-certified", "frontend/src/Live.jsx", 13),
        ("Live", "frontend/src/Live.jsx", 14),
    ]


def test_controls_inside_comments_are_not_controls():
    from federation_audit.scanner import iter_jsx_controls

    source = (
        "/**\n"
        " * Attribution HTML, e.g. `<a href=x>© OpenStreetMap</a>`.\n"
        " */\n"
        "// A <button>'s content model is phrasing content only.\n"
        "export function Card() {\n"
        "  return <div>\n"
        "    <p>See https://example.com for the source</p> <a href=\"/about\">About</a>\n"
        "    {/* <button onClick={old}>Old</button> */}\n"
        "    <button onClick={go}>Go</button>\n"
        "  </div>;\n"
        "}\n"
    )

    assert [(control.tag, control.body) for control in iter_jsx_controls(source)] == [
        ("a", "About"),
        ("button", "Go"),
    ]


def test_typescript_type_parameters_are_not_jsx():
    # A .tsx generic arrow writes its type parameters as <T,> or <T extends X>.
    # Read as a JSX tag, the "<" would swallow the rest of the file as JSX text,
    # turning the comment below into copy and hiding the string after it.
    generics = (
        "<T,>",
        "<T extends object>",
        "<const T,>",
        "<T extends { id: string }>",
        "<T = unknown>",
        "<const T extends readonly unknown[]>",
    )
    for generic in generics:
        source = (
            f"const identity = {generic}(x: T) => x;\n"
            "// LIVE feed note\n"
            'const a = "Certified";\n'
            "const B = () => <b>Live</b>;\n"
        )
        texts = [segment.text for segment in iter_text_segments(source, dialect="tsx")]
        assert texts == ["Certified", "Live"], generic


def test_tsx_type_parameters_follow_the_typescript_rule():
    from federation_audit.jsx_text import _TYPE_PARAMETERS

    # TypeScript's .tsx parser reads "<" as type parameters only when a name is
    # followed by "," or "=", or by "extends" with no "=", ">" or "/" after it.
    parameters = [
        "<T,>",
        "<T ,>",
        "<T = unknown>",
        "<T extends object>",
        "<T extends { id: string }>",
        "<const T,>",
        "<const T extends readonly unknown[]>",
        "<T\n  extends U>",
    ]
    tags = [
        "<Badge extends={base}>",
        "<Badge extends>",
        "<Badge extends >",
        "<Badge extends/>",
        "<Badge extends />",
        "<Textends>",
        "<T extendsX>",
        "<Badge className={x}>",
        "<div>",
    ]
    assert [text for text in parameters if not _TYPE_PARAMETERS.match(text)] == []
    assert [text for text in tags if _TYPE_PARAMETERS.match(text)] == []


def test_an_attribute_named_extends_does_not_hide_jsx_text():
    source = (
        "const badge = <Badge extends={base}>LIVE</Badge>;\n"
        "const tag = <Textends>CURRENT</Textends>;\n"
    )
    for dialect in ("tsx", "js"):
        texts = [segment.text for segment in iter_text_segments(source, dialect=dialect)]
        assert texts == ["LIVE", "CURRENT"], dialect
    # JavaScript has no type parameters: a boolean attribute named "extends"
    # followed by another attribute is still JSX there (TypeScript would not
    # compile it), so the TypeScript rule never applies to a .js or .jsx file.
    jsx = 'const b = <Badge extends className="pill">LIVE</Badge>;\n'
    assert _texts(jsx) == ["pill", "LIVE"]


def test_typescript_files_never_open_jsx():
    from federation_audit.jsx_text import comment_spans, source_dialect

    # In a .ts file "<Type>value" is a type assertion and "<T>(x)" a generic
    # arrow: neither is JSX, so the comment and the string after them survive.
    source = (
        "const el = <HTMLElement>document.body;\n"
        "const g = <T>(x: T): T => x;\n"
        "// LIVE note\n"
        'const a = "Certified";\n'
    )
    texts = [segment.text for segment in iter_text_segments(source, dialect="ts")]
    assert texts == ["Certified"]
    spans = comment_spans(source, dialect="ts")
    assert [source[start:end] for start, end in spans] == ["// LIVE note"]
    assert [source_dialect(name) for name in ("a.ts", "b.d.ts", "c.MTS", "d.cts")] == ["ts"] * 4
    assert [source_dialect(name) for name in ("a.tsx", "b.TSX")] == ["tsx"] * 2
    assert [source_dialect(name) for name in ("a.jsx", "b.js", "c.vue", "d.mjs")] == ["js"] * 4


def test_controls_after_type_parameters_or_assertions_still_honour_comments():
    from federation_audit.scanner import iter_jsx_controls

    tsx = (
        "export const pick = <T,>(items: T[]) => items[0];\n"
        "// <button onClick={old}>Old</button>\n"
        "export const Go = () => <button onClick={go}>Go</button>;\n"
    )
    assert [(c.tag, c.body) for c in iter_jsx_controls(tsx, dialect="tsx")] == [("button", "Go")]

    ts = (
        "const el = <HTMLElement>document.body;\n"
        "/** Example: <button onClick={save}>Save</button> */\n"
        "export const label = 'Save';\n"
    )
    assert list(iter_jsx_controls(ts, dialect="ts")) == []


def test_risky_claims_reads_typescript_sources_without_jsx(tmp_path: Path):
    src = tmp_path / "frontend" / "src"
    src.mkdir(parents=True)
    (src / "cast.ts").write_text(
        "const el = <HTMLElement>document.body;\n"
        "// LIVE is only a comment here\n"
        "export const BADGE = 'LIVE';\n",
        encoding="utf-8",
    )
    (src / "pick.tsx").write_text(
        "export const pick = <T,>(items: T[]) => items[0];\n"
        "// CURRENT is only a comment here\n"
        "export const Badge = () => <Pill extends={base}>LIVE</Pill>;\n",
        encoding="utf-8",
    )
    contract = {"discovery": {"frontend_roots": ["frontend/src"]}}
    assert sorted(_risky_claims(tmp_path, contract)) == [
        ("LIVE", "frontend/src/cast.ts", 3),
        ("LIVE", "frontend/src/pick.tsx", 3),
    ]
