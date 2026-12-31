#!/usr/bin/env python3
"""Back up the seven federation repositories as verified local git mirrors.

Each repository becomes ``<target>/<repo>.git``, a bare mirror holding every branch,
tag, note and pull request head. A run updates it, checks it with ``git fsck`` and, where
a repository uses Git LFS, fetches and hashes every LFS object.

The source is only ever read. What sets this apart from ``git remote update`` is that a
deletion or force-push on GitHub cannot erase the backup: the old tip is first kept
under ``refs/federation-archive/<time>/``. Nothing is pruned.

    python3 tools/mirror_federation.py --target /Volumes/Backup/federation
    python3 tools/mirror_federation.py --target ... --verify-only   # no network
    python3 tools/mirror_federation.py --target ... --dry-run       # no writes

The target must already exist, so an unmounted disk is an error rather than a new folder.
``FEDERATION_READ_TOKEN`` is optional while the repositories are public. It reaches git
through the environment only. ``GITHUB_TOKEN`` and ``GH_TOKEN`` are deliberately ignored
because they are often able to write.

Exit status: 0 all repositories are good, 1 at least one failed, 2 configuration problem
or another run holds the lock. Setup, restore and limits: docs/federation/MIRROR_BACKUP.md.
"""

from __future__ import annotations

import argparse
import base64
import fcntl
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Sequence

REPO_ROOT = Path(__file__).resolve().parents[1]
for _path in (REPO_ROOT / "src", REPO_ROOT / "tools"):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from hub.fetch import GIT_URL  # noqa: E402
from require_docs_sync import federation_repos as default_repos  # noqa: E402

TOKEN_ENV = "FEDERATION_READ_TOKEN"
TARGET_ENV = "FEDERATION_MIRROR_DIR"
ARCHIVE_PREFIX = "refs/federation-archive/"
MARKER = "federation.mirrorof"
ARCHIVE_COUNT = "federation.archiverefs"
DEFAULT_TIMEOUT = 3600
STALE_LOCK_SECONDS = 600
LFS_HELPER = (
    '!f() { test "$1" = get && '
    f'printf "username=x-access-token\\npassword=%s\\n" "${TOKEN_ENV}"; }}; f'
)

# refs/pull/*/merge is left out: GitHub regenerates those test merges constantly.
REFSPECS = (
    "+refs/heads/*:refs/heads/*",
    "+refs/tags/*:refs/tags/*",
    "+refs/notes/*:refs/notes/*",
    "+refs/pull/*/head:refs/pull/*/head",
)
_MIRRORED = re.compile(r"refs/(heads/.+|tags/.+|notes/.+|pull/[^/]+/head)")
_REPO = re.compile(r"[\w.-]+/[\w.-]+")
_LFS_LINE = re.compile(r"([0-9a-f]{64}) ")
# Git settings a caller may legitimately need. Everything else named GIT_* is dropped,
# because it can redirect git to another repository, print headers or disable TLS checks.
_KEEP_GIT_ENV = re.compile(r"GIT_(CONFIG(_.*)?|EXEC_PATH|SSL_CA(INFO|PATH)|PROXY_SSL_CAINFO)")

Refs = dict[str, str]


class MirrorError(RuntimeError):
    """One repository could not be mirrored or verified."""


class ConfigError(RuntimeError):
    """The run could not start."""


def _basic(token: str) -> str:
    return base64.b64encode(f"x-access-token:{token}".encode()).decode()


def child_env(token: str | None, for_lfs: bool = False) -> dict[str, str]:
    """The environment git runs in: no prompts, no stored credentials, no stray tokens.

    git-lfs copies every GIT_* variable into its error logs, so it gets the token from a
    credential helper instead of a header. Plain git gets the header, because a helper is
    only asked after an anonymous attempt and would hide a rejected token.
    """
    drop = {TOKEN_ENV, "GITHUB_TOKEN", "GH_TOKEN"}
    env = {
        k: v
        for k, v in os.environ.items()
        if k not in drop and (not k.startswith("GIT_") or _KEEP_GIT_ENV.fullmatch(k))
    }
    env.update(GIT_TERMINAL_PROMPT="0", LC_ALL="C")
    # An empty helper clears the list, so a bad token cannot fall back to a saved login.
    extra = [
        ("credential.helper", ""),
        # Housekeeping must finish before fsck starts, and must never discard an object.
        ("gc.autoDetach", "false"),
        ("maintenance.autoDetach", "false"),
        ("gc.pruneExpire", "never"),
    ]
    if token:
        extra.append(("http.followRedirects", "false"))
        if for_lfs:
            env[TOKEN_ENV] = token
            extra.append(("credential.https://github.com.helper", LFS_HELPER))
        else:
            extra.append(
                ("http.https://github.com/.extraheader", f"Authorization: Basic {_basic(token)}")
            )
    start = int(env.get("GIT_CONFIG_COUNT") or 0)
    for i, (key, value) in enumerate(extra, start):
        env[f"GIT_CONFIG_KEY_{i}"] = key
        env[f"GIT_CONFIG_VALUE_{i}"] = value
    env["GIT_CONFIG_COUNT"] = str(start + len(extra))
    return env


def _stop(proc: subprocess.Popen[str]) -> None:
    """End git and its helpers. Ask first, so that git removes its lock files."""
    try:
        os.killpg(proc.pid, signal.SIGTERM)
        proc.communicate(timeout=5)
    except (ProcessLookupError, PermissionError, subprocess.TimeoutExpired):
        pass  # already finished, or ignoring the request: either way it is killed below
    finally:
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):  # it has already finished
            pass
        proc.communicate()


class Git:
    """Runs git with a clean environment, a timeout and redacted errors."""

    def __init__(self, token: str | None, timeout: int = DEFAULT_TIMEOUT) -> None:
        self._env = child_env(token)
        self._lfs_env = child_env(token, for_lfs=True)
        self._secrets = [_basic(token), token] if token else []
        self._timeout = timeout

    def redact(self, text: str) -> str:
        for secret in self._secrets:
            text = text.replace(secret, "***")
        return text

    def run(self, args: Sequence[str], cwd: Path | None = None, stdin: str | None = None,
            ok: Sequence[int] = (0,), for_lfs: bool = False) -> subprocess.CompletedProcess[str]:
        # Its own session, so a timeout also stops the transport helpers git started.
        proc = subprocess.Popen(
            ["git", *args], cwd=cwd, env=self._lfs_env if for_lfs else self._env, start_new_session=True, text=True,
            encoding="utf-8", errors="surrogateescape",
            stdin=subprocess.DEVNULL if stdin is None else subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
        try:
            out, err = proc.communicate(stdin, timeout=self._timeout)
        except BaseException as exc:
            _stop(proc)
            if isinstance(exc, subprocess.TimeoutExpired):
                raise MirrorError(f"git {args[0]} timed out after {self._timeout}s") from None
            raise
        if proc.returncode not in ok:
            detail = (err.strip() or out.strip())[-2000:]
            raise MirrorError(self.redact(f"git {args[0]} failed ({proc.returncode}): {detail}"))
        return subprocess.CompletedProcess(args, proc.returncode, out, err)


# ── reading refs ─────────────────────────────────────────────────────────────


def _lines(text: str) -> list[str]:
    # Not splitlines(): it also splits on Unicode separators, which ref names may contain.
    return [line for line in text.split("\n") if line]


def remote_refs(git: Git, url: str) -> tuple[Refs, str | None, int]:
    """(refs to mirror, default branch ref, number of refs left out)."""
    refs: Refs = {}
    head: str | None = None
    skipped = 0
    for line in _lines(git.run(["ls-remote", "--symref", url]).stdout):
        value, _, name = line.partition("\t")
        if value.startswith("ref: "):
            if name == "HEAD":
                head = value[len("ref: "):]
        elif name == "HEAD" or name.endswith("^{}"):
            continue
        elif _MIRRORED.fullmatch(name):
            refs[name] = value
        else:
            skipped += 1
    return refs, head, skipped


def local_refs(git: Git, mirror: Path) -> Refs:
    out = git.run(["for-each-ref", "--format=%(objectname) %(refname)"], cwd=mirror).stdout
    pairs = (line.split(" ", 1) for line in _lines(out))
    return {name: oid for oid, name in pairs if _MIRRORED.fullmatch(name)}


def archive_total(git: Git, mirror: Path) -> int:
    return len(_lines(git.run(["for-each-ref", "--format=x", ARCHIVE_PREFIX], cwd=mirror).stdout))


def missing_objects(git: Git, mirror: Path, oids: set[str]) -> list[str]:
    if not oids:
        return []
    listing = "".join(f"{oid}\n" for oid in sorted(oids))
    out = git.run(["cat-file", "--batch-check"], cwd=mirror, stdin=listing).stdout
    return [line.split()[0] for line in out.splitlines() if line.endswith(" missing")]


# ── updating ─────────────────────────────────────────────────────────────────


def is_mirror_of(git: Git, mirror: Path, repo: str) -> bool:
    # --file reads this directory only; plain `git config` would search parent folders.
    config = mirror / "config"
    if not config.is_file():
        return False
    found = git.run(["config", "--file", str(config), "--get", MARKER], ok=(0, 1)).stdout.strip()
    return found == repo


def clear_stale_locks(mirror: Path) -> None:
    """Remove git lock files left by a crash or power cut; they would block every later run.

    The caller holds the target's lock, so no other run is using the mirror. The age limit
    covers a git process that outlived a killed run. No ref name can end in ".lock".
    """
    oldest = time.time() - STALE_LOCK_SECONDS
    for lock in [*mirror.glob("*.lock"), *(mirror / "refs").rglob("*.lock")]:
        if lock.is_file() and lock.stat().st_mtime < oldest:
            lock.unlink()


def ensure_mirror(git: Git, mirror: Path, repo: str, url: str) -> None:
    if mirror.exists() and any(mirror.iterdir()) and not is_mirror_of(git, mirror, repo):
        raise MirrorError(f"{mirror} exists and is not a mirror of {repo}; left untouched")
    # Mark first: a run killed in between then leaves a folder the next run accepts.
    mirror.mkdir(exist_ok=True)
    clear_stale_locks(mirror)
    git.run(["config", "--file", str(mirror / "config"), MARKER, repo])
    git.run(["init", "--quiet", "--bare", "--template=", str(mirror)])
    git.run(["config", "remote.origin.url", url], cwd=mirror)
    git.run(["config", "remote.origin.pushurl", "disabled://mirrors-are-read-only"], cwd=mirror)


def _update_refs(git: Git, mirror: Path, commands: list[str]) -> None:
    if commands:
        git.run(["update-ref", "--stdin"], cwd=mirror, stdin="".join(f"{c}\n" for c in commands))


def update(git: Git, mirror: Path, remote: Refs, stamp: str) -> dict[str, int]:
    """Bring the mirror to ``remote``, keeping every tip that would become unreachable."""
    before = local_refs(git, mirror)
    space = f"{ARCHIVE_PREFIX}{stamp}/"

    def slot(name: str) -> str:
        return space + name[len("refs/"):]

    # Archive every tip before the fetch, not only those known to have changed: a branch can
    # be rewritten between listing and fetching, and the run can die at any point.
    gone = [n for n in before if n not in remote]
    _update_refs(
        git, mirror,
        [f"create {slot(n)} {oid}" for n, oid in before.items()]
        + [f"delete {n} {before[n]}" for n in gone],
    )
    rewritten = 0
    try:
        git.run(
            ["fetch", "--quiet", "--no-prune", "--no-tags", "--no-write-fetch-head", "--force",
             "--refmap=", "origin", *REFSPECS],
            cwd=mirror,
        )
    finally:
        # Then drop the entries that turned out not to be needed.
        after = local_refs(git, mirror)
        redundant = [n for n in before if _still_held(git, mirror, n, before[n], after.get(n))]
        rewritten = len(before) - len(gone) - len(redundant)
        _update_refs(git, mirror, [f"delete {slot(n)} {before[n]}" for n in redundant])
    return {"archived_deleted": len(gone), "archived_rewritten": rewritten}


def _still_held(git: Git, mirror: Path, name: str, old: str, new: str | None) -> bool:
    """Whether the live ref still contains ``old``, so that it needs no archive entry."""
    if new is None or new == old:
        return new == old
    # A branch that only moved forward contains its old tip. Tags are not meant to move,
    # so any change to one is kept.
    if name.startswith("refs/tags/"):
        return False
    step = git.run(["merge-base", "--is-ancestor", old, new], cwd=mirror, ok=(0, 1))
    return step.returncode == 0


# ── verifying ────────────────────────────────────────────────────────────────


def lfs_available(git: Git) -> bool:
    try:
        git.run(["lfs", "version"], for_lfs=True)
    except MirrorError:
        return False
    return True


def uses_lfs(git: Git, mirror: Path) -> bool:
    """Whether any .gitattributes in the whole history routes files through LFS."""
    # Not `rev-list --objects -- <path>`: it filters the top folder only, so it would miss
    # a .gitattributes in a subfolder. Raw lines are ":mode mode old new status<TAB>path".
    listing = git.run(
        ["log", "--all", "--full-history", "-m", "--root", "--format=", "--raw", "--no-abbrev",
         "--no-renames", "--diff-filter=d", "--", ":(glob)**/.gitattributes"], cwd=mirror
    ).stdout
    blobs = {line.split()[3] for line in listing.splitlines() if line.startswith(":")}
    return any(
        "filter=lfs" in git.run(["cat-file", "blob", oid], cwd=mirror).stdout for oid in blobs
    )


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def check_lfs(git: Git, mirror: Path, fetch: bool) -> dict[str, Any]:
    if not uses_lfs(git, mirror):
        return {"used": False, "objects": 0}
    if not lfs_available(git):
        raise MirrorError("this repository uses Git LFS but git-lfs is not installed")
    if fetch:
        git.run(["-c", "lfs.fetchinclude=", "-c", "lfs.fetchexclude=",
                 "lfs", "fetch", "--all", "origin"], cwd=mirror, for_lfs=True)
    listing = git.run(["lfs", "ls-files", "--all", "--long"], cwd=mirror, for_lfs=True).stdout
    oids = {m.group(1) for line in listing.splitlines() if (m := _LFS_LINE.match(line))}
    bad = []
    for oid in sorted(oids):
        stored = mirror / "lfs" / "objects" / oid[:2] / oid[2:4] / oid
        if not stored.is_file() or _sha256(stored) != oid:
            bad.append(oid)
    if bad:
        raise MirrorError(f"{len(bad)} of {len(oids)} LFS objects missing or corrupt, first {bad[0]}")
    return {"used": True, "objects": len(oids)}


def fsck(git: Git, mirror: Path) -> None:
    git.run(["fsck", "--full", "--no-dangling", "--no-progress"], cwd=mirror)


# ── one repository, then all of them ─────────────────────────────────────────


def mirror_repo(git: Git, repo: str, url: str, target: Path, stamp: str,
                verify_only: bool) -> dict[str, Any]:
    mirror = target / f"{repo.split('/')[1]}.git"
    skipped = 0
    archived = {"archived_deleted": 0, "archived_rewritten": 0}
    if verify_only:
        if not is_mirror_of(git, mirror, repo):
            raise MirrorError(f"no mirror of {repo} at {mirror}")
    else:
        remote, head, skipped = remote_refs(git, url)
        if not any(n.startswith("refs/heads/") for n in remote):
            raise MirrorError("the remote reports no branches; mirror left unchanged")
        ensure_mirror(git, mirror, repo, url)
        archived = update(git, mirror, remote, stamp)
        if head:
            git.run(["symbolic-ref", "HEAD", head], cwd=mirror)
        # Also catches names that differ only by case on a case-insensitive disk.
        absent = sorted(set(remote) - set(local_refs(git, mirror)))
        if absent:
            raise MirrorError(f"{len(absent)} refs were not stored, first {absent[0]}")
        lost = missing_objects(git, mirror, set(remote.values()))
        if lost:
            raise MirrorError(
                f"{len(lost)} advertised objects were not fetched, first {lost[0]}; "
                "the remote may have changed during the run, so run again"
            )
    held = local_refs(git, mirror)
    if not any(n.startswith("refs/heads/") for n in held):
        raise MirrorError("the mirror holds no branches")
    # The archive only grows, so fewer entries than last time means refs were lost. fsck
    # would not notice, because the commits themselves are still there.
    total = archive_total(git, mirror)
    recorded = git.run(["config", "--get", ARCHIVE_COUNT], cwd=mirror, ok=(0, 1)).stdout.strip()
    if total < int(recorded or 0):
        raise MirrorError(f"the archive has {total} refs but had {recorded}; some were lost")
    fsck(git, mirror)
    lfs = check_lfs(git, mirror, fetch=not verify_only)
    if not verify_only:
        git.run(["config", ARCHIVE_COUNT, str(total)], cwd=mirror)
    counts = {
        "branches": sum(n.startswith("refs/heads/") for n in held),
        "tags": sum(n.startswith("refs/tags/") for n in held),
        "pull_heads": sum(n.startswith("refs/pull/") for n in held),
        "skipped": skipped,
        **archived,
        "archive_total": total,
    }
    return {"refs": counts, "lfs": lfs}


def preview(git: Git, repo: str, url: str, target: Path) -> str:
    mirror = target / f"{repo.split('/')[1]}.git"
    remote, _, skipped = remote_refs(git, url)
    local = local_refs(git, mirror) if is_mirror_of(git, mirror, repo) else {}
    new = sum(n not in local for n in remote)
    moved = sum(n in local and local[n] != oid for n, oid in remote.items())
    gone = sum(n not in remote for n in local)
    return f"{repo}: {new} new, {moved} moved, {gone} deleted upstream, {skipped} not mirrored"


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _record(target: Path, summary: dict[str, Any]) -> None:
    logs = target / "logs"
    logs.mkdir(exist_ok=True)
    with (logs / "mirror.jsonl").open("a", encoding="utf-8") as handle:
        for row in summary["repos"]:
            handle.write(json.dumps({"run": summary["started_at"], "mode": summary["mode"], **row},
                                    sort_keys=True) + "\n")
    temporary = target / ".last-run.json.tmp"
    temporary.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    temporary.replace(target / "last-run.json")


def _resolve_target(value: str | None) -> Path:
    if not value:
        raise ConfigError(f"give --target or set {TARGET_ENV}")
    target = Path(value).expanduser().resolve()
    if not target.is_dir():
        raise ConfigError(f"{target} is not an existing directory; create it or mount the disk")
    for folder in (target, *target.parents):
        if (folder / ".git").exists():
            raise ConfigError(f"{target} is inside the git checkout {folder}")
    return target


def _select(repos: list[str], wanted: list[str] | None) -> list[str]:
    for repo in repos:
        if not _REPO.fullmatch(repo):
            raise ConfigError(f"registry entry {repo!r} is not owner/name")
    if not wanted:
        return repos
    known = {name: repo for repo in repos for name in (repo, repo.split("/")[1])}
    unknown = [w for w in wanted if w not in known]
    if unknown:
        raise ConfigError(f"not a federation repository: {', '.join(unknown)}")
    return list(dict.fromkeys(known[w] for w in wanted))


def _token() -> str | None:
    token = os.environ.get(TOKEN_ENV) or None
    if token and not re.fullmatch(r"[\x21-\x7e]+", token):
        raise ConfigError(f"{TOKEN_ENV} contains whitespace or non-ASCII characters")
    return token


def _check_git(git: Git) -> None:
    """Git before 2.31 ignores settings passed by environment, including the token."""
    try:
        applied = git.run(["config", "--get", "gc.pruneExpire"], ok=(0, 1)).stdout.strip()
    except OSError as exc:
        raise ConfigError(f"cannot run git: {exc}") from None
    if applied != "never":
        raise ConfigError("git 2.31 or later is required")


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--target", help=f"existing backup directory (default: ${TARGET_ENV})")
    parser.add_argument("--repo", action="append",
                        help="only this repository, as name or owner/name; repeatable")
    parser.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT,
                        help="seconds allowed for each git command (default: %(default)s)")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="report what would change; write nothing")
    mode.add_argument("--verify-only", action="store_true", help="check existing mirrors; no network")
    return parser


def main(argv: list[str] | None = None, *, repos: list[str] | None = None,
         url_for: Callable[[str], str] = lambda repo: GIT_URL.format(repo=repo)) -> int:
    args = _parser().parse_args(argv)
    try:
        target = _resolve_target(args.target or os.environ.get(TARGET_ENV))
        chosen = _select(repos if repos is not None else default_repos(), args.repo)
        token = _token()
        git = Git(token, args.timeout)
        _check_git(git)
    except ConfigError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    if args.dry_run:
        failed = False
        for repo in chosen:
            try:
                print(preview(git, repo, url_for(repo), target))
            except (MirrorError, OSError) as exc:
                failed = True
                print(f"{repo}: FAILED: {git.redact(str(exc))}", file=sys.stderr)
        return int(failed)

    with (target / ".mirror.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print(f"error: another run holds the lock on {target}", file=sys.stderr)
            return 2
        # A run that dies must not leave the previous run's "ok" behind.
        (target / "last-run.json").unlink(missing_ok=True)
        started = _now()
        stamp = started.strftime("%Y%m%dT%H%M%S%fZ")
        rows = []
        for repo in chosen:
            begun = _now()
            row: dict[str, Any] = {"repo": repo, "status": "ok"}
            try:
                row |= mirror_repo(git, repo, url_for(repo), target, stamp, args.verify_only)
            except (MirrorError, OSError) as exc:
                row |= {"status": "failed", "error": git.redact(str(exc))}
            row["seconds"] = round((_now() - begun).total_seconds(), 1)
            rows.append(row)
            print(f"{repo}: {row['status']} {row.get('error') or json.dumps(row['refs'])}", flush=True)
        summary = {
            "schema_version": "federation-mirror-run-v1",
            "started_at": started.isoformat(),
            "finished_at": _now().isoformat(),
            "mode": "verify" if args.verify_only else "mirror",
            "auth": "token" if token else "anonymous",
            "ok": all(r["status"] == "ok" for r in rows),
            "repos": rows,
        }
        try:
            _record(target, summary)
        except OSError as exc:
            print(f"error: could not write the run log: {exc}", file=sys.stderr)
            return 1
    return int(any(r["status"] != "ok" for r in rows))


if __name__ == "__main__":
    # Exit through the cleanup in Git.run, so no git process outlives the lock.
    for _signal in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(_signal, lambda number, _frame: sys.exit(128 + number))
    sys.exit(main())
