"""Read-only git queries shared by the contract and runtime-receipt checks.

A contract's ``source_commit`` and a runtime receipt's ``subject_commit`` are
both accepted for a later commit only when nothing they vouch for changed in
between. Both checks ask git the same questions, so the helpers live here,
where ``parity`` and ``parity_ancestry`` can both import them.
"""

from __future__ import annotations

import posixpath
import re
import subprocess
from collections.abc import Iterable
from pathlib import Path
from typing import Any


def git(root: Path, *args: str) -> str | None:
    """Return git's stripped output, or None when git fails or is missing."""
    try:
        return subprocess.check_output(
            ["git", "-C", str(root), *args],
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return None


def is_ancestor(root: Path, ancestor: str, descendant: str) -> bool:
    try:
        subprocess.run(
            ["git", "-C", str(root), "merge-base", "--is-ancestor", ancestor, descendant],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return True
    except (OSError, subprocess.CalledProcessError):
        return False


def watched_paths(contract: dict[str, Any]) -> list[str]:
    """The audited source paths a contract's ``discovery`` block declares."""
    discovery = contract.get("discovery", {})
    raw = [
        *discovery.get("backend_roots", []),
        *discovery.get("frontend_roots", []),
        *discovery.get("route_files", []),
        *discovery.get("navigation_files", []),
        *discovery.get("existing_gui_capability_manifests", []),
    ]
    return normalise_paths(raw)


_DRIVE = re.compile(r"^[A-Za-z]:")


def canonical_path(value: Any) -> str | None:
    """A repository-relative path in the form ``git diff --name-only`` prints.

    ``./frontend/``, ``frontend//src`` and ``frontend\\src`` become ``frontend`` and
    ``frontend/src``; the repository itself is ``.``. Returns None for an empty
    value, an absolute path, or one that leaves the repository.
    """
    text = str(value).strip().replace("\\", "/")
    if not text or text.startswith("/") or _DRIVE.match(text):
        return None
    path = posixpath.normpath(text)
    if path == ".." or path.startswith("../"):
        return None
    return path


def normalise_paths(raw: Iterable[Any]) -> list[str]:
    """Canonical repository-relative paths; values that name no such path are dropped."""
    return sorted({path for path in map(canonical_path, raw) if path is not None})


def covered(name: str, watched: list[str]) -> bool:
    return any(raw == "." or name == raw or name.startswith(raw + "/") for raw in watched)


def changed_paths(root: Path, source: str, head: str, watched: list[str]) -> list[str]:
    """Watched paths that differ between two commits.

    Returns ``["<unable-to-diff>"]`` when git cannot answer, so a caller that
    treats any result as a change fails closed.
    """
    changed = git(root, "diff", "--name-only", f"{source}..{head}")
    if changed is None:
        return ["<unable-to-diff>"]
    return sorted(name for name in changed.splitlines() if covered(name, watched))
