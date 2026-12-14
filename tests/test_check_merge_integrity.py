"""tools/check_merge_integrity.py: what a keep-both-sides merge leaves in data files.

The checker is rendered from federation-templates/baseline/check_merge_integrity.py
into every repository in targets.yaml's merge-integrity audience; this test runs
against the hub's rendered copy, which template-drift keeps byte-identical.
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "check_merge_integrity", REPO / "tools" / "check_merge_integrity.py"
)
assert _spec and _spec.loader
cmi = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cmi)


def _git_repo(tmp_path: Path, files: dict[str, bytes]) -> Path:
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    for name, data in files.items():
        (tmp_path / name).write_bytes(data)
    subprocess.run(["git", "add", *files], cwd=tmp_path, check=True)
    return tmp_path


def test_duplicate_key_names_the_object_by_id():
    # The shape a keep-both merge left on aguayluz-pr main: a second "rationale"
    # inside one capability.
    text = (
        '{"capabilities": [{"id": "a"}, '
        '{"id": "salud-sdwis-water-ingest", "rationale": "new", "rationale": "old"}]}'
    )
    assert cmi.check_json(text) == [
        (1, "duplicate key 'rationale' in $.capabilities[1 id=salud-sdwis-water-ingest]")
    ]


def test_nested_duplicate_key_is_found():
    assert cmi.check_json('{"a": {"b": 1, "b": 2}}') == [(1, "duplicate key 'b' in $.a")]


def test_unparseable_json_reports_its_line():
    # A list entry that lost its trailing comma when both sides were kept.
    findings = cmi.check_json('{\n  "a": 1\n  "b": 2\n}')
    assert len(findings) == 1
    assert findings[0][0] == 3
    assert findings[0][1].startswith("does not parse: Expecting ',' delimiter")


def test_clean_json_passes():
    assert cmi.check_json('{"a": [1, {"b": 2}], "c": {"b": 3}}') == []


def test_jsonl_checks_every_line():
    text = '{"a": 1}\n\n{"a": 1, "a": 2}\n{"a": \n'
    assert cmi.check_jsonl(text) == [
        (3, "line 3: duplicate key 'a' in $"),
        (4, "line 4 does not parse: Expecting value"),
    ]


def test_conflict_markers_and_separator():
    text = "a\n<<<<<<< HEAD\nb\n||||||| base\n=======\nc\n>>>>>>> main\n"
    assert [line for line, _ in cmi.check_markers(text, ".py")] == [2, 4, 5, 7]


def test_markdown_may_underline_a_heading_with_equals():
    assert cmi.check_markers("Title\n=======\n", ".md") == []
    assert cmi.check_markers("Title\n=======\n", ".txt") == [(2, "conflict separator '======='")]


def test_zero_byte_json_is_skipped(tmp_path):
    # The hub keeps a zero-byte captured log whose hash is pinned as evidence;
    # a keep-both merge only adds lines, so it never produces an empty file.
    empty = tmp_path / "capture.json"
    empty.write_bytes(b"")
    assert cmi.check_file(empty) == []
    whitespace = tmp_path / "blank.json"
    whitespace.write_bytes(b"\n")
    assert cmi.check_file(whitespace) != []  # not empty: it still has to parse


def test_binary_and_non_utf8_files_are_skipped(tmp_path):
    binary = tmp_path / "image.json"
    binary.write_bytes(b"\x89PNG\r\n\x1a\n\0\0")
    latin1 = tmp_path / "notes.txt"
    latin1.write_bytes("<<<<<<< caf\xe9\n".encode("latin-1"))
    assert cmi.check_file(binary) == []
    assert cmi.check_file(latin1) == []


def test_cli_fails_on_a_tracked_duplicate_key(tmp_path):
    root = _git_repo(tmp_path, {"ok.json": b'{"a": 1}\n', "bad.json": b'{"a": 1, "a": 2}\n'})
    (root / "untracked.json").write_text("{not json", encoding="utf-8")
    assert cmi.main(["--root", str(root)]) == 1
    (root / "bad.json").write_text('{"a": 1}\n', encoding="utf-8")
    assert cmi.main(["--root", str(root)]) == 0


def test_cli_annotates_under_github_actions(tmp_path, monkeypatch, capsys):
    root = _git_repo(tmp_path, {"bad.json": b'{"a": 1, "a": 2}\n'})
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    assert cmi.main(["--root", str(root)]) == 1
    out = capsys.readouterr().out
    assert "::error file=bad.json,line=1::duplicate key 'a' in $" in out
    assert "MERGE_INTEGRITY_FAIL 1 problem(s) in 1 tracked files" in out


def test_cli_passes_an_empty_tracked_json(tmp_path, capsys):
    root = _git_repo(tmp_path, {"empty.json": b"", "ok.jsonl": b'{"a": 1}\n'})
    assert cmi.main(["--root", str(root)]) == 0
    assert "MERGE_INTEGRITY_PASS 2 tracked files" in capsys.readouterr().out


def test_rendered_copy_matches_the_template():
    template = REPO / "federation-templates" / "baseline" / "check_merge_integrity.py"
    assert (REPO / "tools" / "check_merge_integrity.py").read_bytes() == template.read_bytes()


def test_repository_passes():
    assert cmi.main(["--root", str(REPO)]) == 0
