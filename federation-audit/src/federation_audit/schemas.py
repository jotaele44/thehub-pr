"""Where the JSON schemas in ``federation-audit/contracts`` are found.

In a source checkout or an editable install they sit beside ``src``; a regular
install copies them to ``<prefix>/share/federation-audit/contracts``.
"""

from __future__ import annotations

import sys
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[2]


def contract_path(name: str) -> Path:
    candidates = (
        PACKAGE_ROOT / "contracts" / name,
        Path(sys.prefix) / "share" / "federation-audit" / "contracts" / name,
    )
    return next((candidate for candidate in candidates if candidate.is_file()), candidates[0])
