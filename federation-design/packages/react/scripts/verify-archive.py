#!/usr/bin/env python3
"""Compare the actual npm tarball with the complete verified package tree."""
import argparse
import hashlib
import stat
import tarfile
from pathlib import Path

REQUIRED_ROOT = {"package.json", "api-snapshot.json", "README.md", "CHANGELOG.md"}
REQUIRED_SRC = {
    "src/index.jsx",
    "src/semantics.js",
    "src/shell/index.jsx",
    "src/shell/nav.js",
    "src/shell/AppShell.jsx",
}
REQUIRED_DIST = {
    "dist/federation.css",
    "dist/shadcn-bridge.css",
    "dist/federation.tokens.json",
    "dist/federation.tokens.schema.json",
    "dist/test-harness.contract.json",
    "dist/release-manifest.json",
}


def expected_files(root):
    def regular(path):
        if not stat.S_ISREG(path.lstat().st_mode):
            raise ValueError(f"nonregular package file: {path}")

    expected = REQUIRED_ROOT | REQUIRED_DIST | REQUIRED_SRC
    source = root / "src"
    if not stat.S_ISDIR(source.lstat().st_mode):
        raise ValueError("nonregular package source root")
    for path in source.rglob("*"):
        if stat.S_ISDIR(path.lstat().st_mode):
            continue
        regular(path)
        expected.add(path.relative_to(root).as_posix())
    if not stat.S_ISDIR((root / "dist").lstat().st_mode):
        raise ValueError("nonregular package dist root")
    for path in expected:
        regular(root / path)
    return {"package/" + path: root / path for path in expected}


def digest(stream):
    result = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        result.update(chunk)
    return result.digest()


def verify_archive(root, archive):
    expected = expected_files(root)
    seen = set()
    with tarfile.open(archive, "r:gz") as tar:
        for entry in tar:
            name = entry.name
            if name not in expected or name in seen or entry.type not in (tarfile.REGTYPE, tarfile.AREGTYPE):
                raise ValueError(f"unexpected, duplicate or nonregular archive entry: {name}")
            path = expected[name]
            if entry.size != path.stat().st_size:
                raise ValueError(f"archive size mismatch: {name}")
            stream = tar.extractfile(entry)
            with path.open("rb") as source:
                if stream is None or digest(stream) != digest(source):
                    raise ValueError(f"archive bytes mismatch: {name}")
            seen.add(name)
    if seen != expected.keys():
        raise ValueError(f"archive missing required payloads: {sorted(expected.keys() - seen)}")
    return len(seen)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    try:
        count = verify_archive(Path(__file__).resolve().parents[1], args.archive)
    except (OSError, ValueError, tarfile.TarError) as error:
        parser.exit(1, f"[verify-archive] {error}\n")
    print(f"[verify-archive] {count} regular payloads match verified package bytes")
