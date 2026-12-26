"""Negative and healthy actual tar payload checks (disposable fixture only)."""
import importlib.util
import io
from pathlib import Path
import tarfile
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "verify-archive.py"
SPEC = importlib.util.spec_from_file_location("verify_archive", SCRIPT)
CHECK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CHECK)


class TestReleaseArchive(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "react"
        (self.root / "src").mkdir(parents=True)
        (self.root / "dist").mkdir()
        self.files = CHECK.REQUIRED_ROOT | CHECK.REQUIRED_DIST | CHECK.REQUIRED_SRC | {"src/asset.json"}
        for path in self.files:
            (self.root / path).parent.mkdir(parents=True, exist_ok=True)
            (self.root / path).write_text(path)
        self.archive = Path(self.temp.name) / "package.tgz"

    def pack(self, *, omit=None, replace=None, extra=None, duplicate=None, symlink=None):
        with tarfile.open(self.archive, "w:gz") as tar:
            for path in sorted(self.files | ({extra} if extra else set())):
                if path == omit:
                    continue
                name = "package/" + path
                if path == symlink:
                    entry = tarfile.TarInfo(name)
                    entry.type = tarfile.SYMTYPE
                    entry.linkname = "index.jsx"
                    tar.addfile(entry)
                    continue
                data = b"tampered" if path == replace or path == extra else (self.root / path).read_bytes()
                entry = tarfile.TarInfo(name)
                entry.size = len(data)
                tar.addfile(entry, io.BytesIO(data))
                if path == duplicate:
                    tar.addfile(entry, io.BytesIO(data))

    def test_complete_archive(self):
        self.pack()
        self.assertEqual(CHECK.verify_archive(self.root, self.archive), len(self.files))

    def test_missing_dist_and_source(self):
        for omitted in ("dist/release-manifest.json", "src/asset.json"):
            with self.subTest(omitted=omitted):
                self.pack(omit=omitted)
                with self.assertRaisesRegex(ValueError, "missing required"):
                    CHECK.verify_archive(self.root, self.archive)

    def test_tampered_payload(self):
        self.pack(replace="src/index.jsx")
        with self.assertRaisesRegex(ValueError, "archive .* mismatch"):
            CHECK.verify_archive(self.root, self.archive)

    def test_same_length_tamper(self):
        self.pack()
        (self.root / "src/index.jsx").write_text("x" * len("src/index.jsx"))
        with self.assertRaisesRegex(ValueError, "archive bytes mismatch"):
            CHECK.verify_archive(self.root, self.archive)

    def test_extra_duplicate_and_symlink(self):
        for options in ({"extra": "src/extra.txt"}, {"duplicate": "src/index.jsx"}, {"symlink": "src/index.jsx"}):
            with self.subTest(options=options):
                self.pack(**options)
                with self.assertRaisesRegex(ValueError, "unexpected, duplicate or nonregular"):
                    CHECK.verify_archive(self.root, self.archive)

    def test_source_tree_symlink(self):
        self.pack()
        src = self.root / "src/asset.json"
        src.unlink()
        src.symlink_to("index.jsx")
        with self.assertRaisesRegex(ValueError, "nonregular package file"):
            CHECK.verify_archive(self.root, self.archive)
