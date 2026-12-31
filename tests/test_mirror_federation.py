"""Tests for tools/mirror_federation.py against real local git repositories (no network)."""

from __future__ import annotations

import base64
import fcntl
import http.server
import importlib.util
import json
import os
import plistlib
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
_TOOL = REPO_ROOT / "tools" / "mirror_federation.py"
_PLIST = REPO_ROOT / "deploy" / "com.prii.federation-mirror.plist"
TOKEN = "github_pat_SENTINEL0123456789"

if shutil.which("git") is None:  # pragma: no cover
    pytest.skip("git is not installed", allow_module_level=True)


def _load():
    spec = importlib.util.spec_from_file_location("_mirror_federation", _TOOL)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)
    return mod


mf = _load()
REPO = "octo/alpha-pr"


@pytest.fixture(autouse=True)
def _clean_git_env(monkeypatch, tmp_path):
    for name in list(os.environ):
        if name.startswith("GIT_"):
            monkeypatch.delenv(name)
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.delenv(mf.TOKEN_ENV, raising=False)
    monkeypatch.delenv(mf.TARGET_ENV, raising=False)


def git(cwd, *args):
    return subprocess.run(
        ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args],
        cwd=cwd, check=True, capture_output=True, text=True,
    ).stdout.strip()


def commit(work, name, text):
    (work / name).write_text(text)
    git(work, "add", "-A")
    git(work, "commit", "-qm", f"{name}: {text}")
    return git(work, "rev-parse", "HEAD")


class World:
    """A fake host directory of bare remotes plus an existing backup target."""

    def __init__(self, tmp_path):
        self.remotes = tmp_path / "remotes"
        self.target = tmp_path / "backup"
        self.target.mkdir()
        self.tmp = tmp_path

    def make(self, repo=REPO, commits=1):
        remote = self.remotes / f"{repo}.git"
        remote.mkdir(parents=True)
        git(remote, "init", "-q", "--bare", "-b", "main")
        work = self.tmp / ("work-" + repo.split("/")[1])
        work.mkdir()
        git(work, "init", "-q", "-b", "main")
        git(work, "remote", "add", "origin", str(remote))
        for i in range(commits):
            commit(work, "f.txt", f"v{i}")
            git(work, "push", "-q", "origin", "main")
        return remote, work

    def run(self, *args, repos=(REPO,), **kw):
        return mf.main(
            ["--target", str(self.target), *args],
            repos=list(repos),
            url_for=lambda r: (self.remotes / f"{r}.git").as_uri(),
            **kw,
        )

    def mirror(self, repo=REPO):
        return self.target / f"{repo.split('/')[1]}.git"

    def summary(self):
        return json.loads((self.target / "last-run.json").read_text())

    def log_lines(self):
        return [json.loads(x) for x in (self.target / "logs" / "mirror.jsonl").read_text().splitlines()]


@pytest.fixture
def world(tmp_path):
    return World(tmp_path)


def refs(repo_dir, prefix="refs/"):
    out = git(repo_dir, "for-each-ref", "--format=%(refname) %(objectname)", prefix)
    return dict(line.split() for line in out.splitlines())


def archived(world):
    """{original ref without 'refs/': oid} over every archive timestamp."""
    return {
        name.split("/", 3)[3]: oid
        for name, oid in refs(world.mirror(), mf.ARCHIVE_PREFIX).items()
    }


# ── normal operation ─────────────────────────────────────────────────────────


def test_first_run_mirrors_branches_tags_and_pull_heads_but_not_merge_refs(world):
    remote, work = world.make()
    git(work, "tag", "-a", "v1", "-m", "v1")
    git(work, "push", "-q", "origin", "v1")
    pr = commit(work, "pr.txt", "unmerged")
    git(work, "push", "-q", "origin", "HEAD:refs/pull/7/head", "HEAD:refs/pull/7/merge")

    assert world.run() == 0

    got = refs(world.mirror())
    expected = {k: v for k, v in refs(remote).items() if k != "refs/pull/7/merge"}
    assert got == expected
    assert got["refs/pull/7/head"] == pr
    row = world.summary()["repos"][0]
    assert (row["repo"], row["status"], row["refs"]["skipped"]) == (REPO, "ok", 1)
    assert row["refs"]["pull_heads"] == 1


def test_second_run_updates_without_archiving_fast_forwards(world):
    _, work = world.make()
    assert world.run() == 0
    new = commit(work, "f.txt", "newer")
    git(work, "push", "-q", "origin", "main")
    assert world.run() == 0
    assert refs(world.mirror(), "refs/heads")["refs/heads/main"] == new
    assert archived(world) == {}
    assert len(world.log_lines()) == 2


def test_head_follows_the_remote_default_branch(world):
    remote, work = world.make()
    git(work, "push", "-q", "origin", "main:trunk")
    git(remote, "symbolic-ref", "HEAD", "refs/heads/trunk")
    assert world.run() == 0
    assert git(world.mirror(), "symbolic-ref", "HEAD") == "refs/heads/trunk"


def test_mirror_cannot_push(world):
    world.make()
    world.run()
    result = subprocess.run(
        ["git", "push", "origin", "main"], cwd=world.mirror(), capture_output=True
    )
    assert result.returncode != 0


# ── nothing already backed up is lost ────────────────────────────────────────


def test_deleted_branch_is_archived(world):
    _, work = world.make()
    git(work, "checkout", "-q", "-b", "doomed")
    oid = commit(work, "d.txt", "keep me")
    git(work, "push", "-q", "origin", "doomed")
    world.run()
    git(work, "push", "-q", "origin", ":doomed")
    assert world.run() == 0
    assert "refs/heads/doomed" not in refs(world.mirror())
    assert archived(world) == {"heads/doomed": oid}
    assert world.summary()["repos"][0]["refs"]["archived_deleted"] == 1


def test_force_pushed_branch_and_moved_tag_keep_the_old_objects(world):
    _, work = world.make()
    old = commit(work, "f.txt", "original")
    git(work, "tag", "rel")
    git(work, "push", "-q", "origin", "main", "rel")
    world.run()
    git(work, "reset", "-q", "--hard", "HEAD~1")
    new = commit(work, "f.txt", "rewritten")
    git(work, "tag", "-f", "rel")
    git(work, "push", "-qf", "origin", "main", "rel")
    assert world.run() == 0
    assert refs(world.mirror(), "refs/heads")["refs/heads/main"] == new
    assert archived(world) == {"heads/main": old, "tags/rel": old}
    git(world.mirror(), "gc", "-q", "--prune=now")
    git(world.mirror(), "cat-file", "-e", old)


def test_fast_forwarded_tag_is_archived_because_tags_should_not_move(world):
    _, work = world.make()
    git(work, "tag", "rel")
    old = git(work, "rev-parse", "HEAD")
    git(work, "push", "-q", "origin", "rel")
    world.run()
    commit(work, "f.txt", "next")
    git(work, "tag", "-f", "rel")
    git(work, "push", "-qf", "origin", "main", "rel")
    assert world.run() == 0
    assert archived(world) == {"tags/rel": old}


def test_branch_replaced_by_a_nested_name(world):
    _, work = world.make()
    git(work, "push", "-q", "origin", "main:topic")
    world.run()
    git(work, "push", "-q", "origin", ":topic")
    git(work, "push", "-q", "origin", "main:topic/part")
    assert world.run() == 0
    assert "refs/heads/topic/part" in refs(world.mirror())
    assert "heads/topic" in archived(world)


def test_archive_survives_a_global_prune_setting(world):
    _, work = world.make()
    git(work, "push", "-q", "origin", "main:gone")
    world.run()
    git(work, "push", "-q", "origin", ":gone")
    git(world.tmp, "config", "--global", "fetch.prune", "true")
    git(world.tmp, "config", "--global", "fetch.pruneTags", "true")
    assert world.run() == 0
    assert world.run() == 0
    assert "heads/gone" in archived(world)


def test_force_push_between_listing_and_fetching_is_archived(world, monkeypatch):
    _, work = world.make()
    old = commit(work, "f.txt", "original")
    git(work, "push", "-q", "origin", "main")
    world.run()
    listing = mf.remote_refs

    def list_then_rewrite(*args):
        found = listing(*args)
        git(work, "reset", "-q", "--hard", "HEAD~1")
        commit(work, "f.txt", "rewritten")
        git(work, "push", "-qf", "origin", "main")
        return found

    monkeypatch.setattr(mf, "remote_refs", list_then_rewrite)
    assert world.run() == 0
    assert archived(world) == {"heads/main": old}


def test_old_tip_survives_a_run_that_dies_right_after_a_racing_fetch(world, monkeypatch):
    _, work = world.make()
    old = commit(work, "f.txt", "original")
    git(work, "push", "-q", "origin", "main")
    world.run()
    listing, real_run = mf.remote_refs, mf.Git.run

    def list_then_rewrite(*args):
        found = listing(*args)
        git(work, "reset", "-q", "--hard", "HEAD~1")
        commit(work, "f.txt", "rewritten")
        git(work, "push", "-qf", "origin", "main")
        return found

    class Killed(BaseException):
        pass

    dead = []

    def die_after_fetch(self, args, *a, **kw):
        if dead:  # nothing runs after SIGKILL, including cleanup
            raise Killed
        result = real_run(self, args, *a, **kw)
        if args[0] == "fetch":
            dead.append(True)
            raise Killed
        return result

    with monkeypatch.context() as patch:
        patch.setattr(mf, "remote_refs", list_then_rewrite)
        patch.setattr(mf.Git, "run", die_after_fetch)
        with pytest.raises(Killed):
            world.run()
    assert not (world.target / "last-run.json").exists()  # no stale "ok"
    assert world.run() == 0
    assert archived(world)["heads/main"] == old


def test_failed_fetch_leaves_no_needless_archive_refs(world, monkeypatch):
    _, work = world.make()
    git(work, "push", "-q", "origin", "main:other")
    world.run()
    monkeypatch.setattr(mf, "REFSPECS", ("not a refspec",))
    assert world.run() == 1
    assert archived(world) == {}


def test_empty_mirror_is_not_reported_as_good(world, monkeypatch):
    world.make()
    with monkeypatch.context() as patch:
        patch.setattr(mf, "REFSPECS", ("not a refspec",))
        assert world.run() == 1
    assert world.run("--verify-only") == 1
    assert "no branches" in world.summary()["repos"][0]["error"]


@pytest.mark.parametrize("args", [(), ("--verify-only",)])
def test_lost_archive_refs_are_noticed(world, args):
    _, work = world.make()
    git(work, "push", "-q", "origin", "main:gone")
    world.run()
    git(work, "push", "-q", "origin", ":gone")
    world.run()
    assert world.summary()["repos"][0]["refs"]["archive_total"] == 1
    for name in refs(world.mirror(), mf.ARCHIVE_PREFIX):
        git(world.mirror(), "update-ref", "-d", name)
    assert world.run(*args) == 1
    assert "archive" in world.summary()["repos"][0]["error"]


def test_a_ref_that_was_not_stored_fails_the_run(world, monkeypatch):
    """What a case-insensitive disk does to two branches named Topic and topic."""
    world.make()
    listing = mf.remote_refs

    def with_twin(*args):
        found, head, skipped = listing(*args)
        return {**found, "refs/heads/MAIN": found["refs/heads/main"]}, head, skipped

    monkeypatch.setattr(mf, "remote_refs", with_twin)
    assert world.run() == 1
    assert "refs/heads/MAIN" in world.summary()["repos"][0]["error"]


def test_remote_with_no_branches_changes_nothing(world):
    remote, _ = world.make()
    world.run()
    before = refs(world.mirror())
    git(remote, "update-ref", "-d", "refs/heads/main")
    assert world.run() == 1
    assert refs(world.mirror()) == before
    assert "no branches" in world.summary()["repos"][0]["error"]


def test_unrelated_directory_is_not_touched(world):
    world.make()
    world.mirror().mkdir()
    (world.mirror() / "mine.txt").write_text("x")
    assert world.run() == 1
    assert [p.name for p in world.mirror().iterdir()] == ["mine.txt"]


# ── failures are reported ────────────────────────────────────────────────────


def _corrupt_one_blob(mirror):
    git(mirror, "repack", "-adq")
    for pack in (mirror / "objects" / "pack").glob("*.pack"):
        moved = mirror / "x.pack"
        pack.rename(moved)
        for sibling in (mirror / "objects" / "pack").glob("*"):
            sibling.unlink()
        with moved.open("rb") as handle:
            subprocess.run(["git", "unpack-objects", "-q"], cwd=mirror, stdin=handle, check=True)
        moved.unlink()
    blob = git(mirror, "rev-parse", "refs/heads/main:f.txt")
    path = mirror / "objects" / blob[:2] / blob[2:]
    path.chmod(0o644)
    path.write_bytes(b"garbage")


@pytest.mark.parametrize("args", [(), ("--verify-only",)])
def test_fsck_catches_a_corrupt_object(world, args):
    world.make()
    world.run()
    _corrupt_one_blob(world.mirror())
    assert world.run(*args) == 1
    assert "fsck" in world.summary()["repos"][0]["error"]


def test_one_failing_repo_does_not_stop_the_others(world):
    world.make()
    assert world.run(repos=("octo/missing-pr", REPO)) == 1
    rows = {r["repo"]: r["status"] for r in world.summary()["repos"]}
    assert rows == {"octo/missing-pr": "failed", REPO: "ok"}


def test_verify_only_uses_no_network_and_needs_a_mirror(world):
    remote, _ = world.make()
    assert world.run("--verify-only") == 1
    assert not world.mirror().exists()
    world.run()
    shutil.rmtree(remote)
    assert world.run("--verify-only") == 0


def test_dry_run_writes_nothing(world, capsys):
    world.make()
    assert world.run("--dry-run") == 0
    assert list(world.target.iterdir()) == []
    assert "1 new" in capsys.readouterr().out


def test_unwritable_log_is_an_error_and_leaves_no_stale_ok(world, monkeypatch, capsys):
    world.make()
    assert world.run() == 0

    def full(*_):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(mf, "_record", full)
    assert world.run() == 1
    assert "No space left" in capsys.readouterr().err
    assert not (world.target / "last-run.json").exists()


def test_sigterm_stops_git_before_releasing_the_lock(world):
    """`launchctl bootout` sends SIGTERM; an orphaned fetch would go on rewriting refs."""
    world.make("jotaele44/thehub-pr")
    shim_dir, pid_file = world.tmp / "bin", world.tmp / "fetch.pid"
    shim_dir.mkdir()
    shim = shim_dir / "git"
    shim.write_text(
        "#!/bin/sh\n"
        f'case "$1" in fetch) echo $$ > "{pid_file}.tmp"; mv "{pid_file}.tmp" "{pid_file}"; exec sleep 60;; esac\n'
        f'exec "{shutil.which("git")}" "$@"\n'
    )
    shim.chmod(0o755)
    (world.tmp / "home" / ".gitconfig").write_text(
        f'[url "{world.remotes.as_uri()}/"]\n\tinsteadOf = https://github.com/\n'
    )
    tool = subprocess.Popen(
        [sys.executable, str(_TOOL), "--target", str(world.target), "--repo", "thehub-pr"],
        env={**os.environ, "PATH": f"{shim_dir}{os.pathsep}{os.environ['PATH']}"},
        stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    deadline = time.monotonic() + 30
    while not pid_file.exists():
        assert tool.poll() is None and time.monotonic() < deadline, tool.communicate()
        time.sleep(0.05)
    tool.send_signal(signal.SIGTERM)
    tool.communicate(timeout=30)
    assert tool.returncode == 143
    with pytest.raises(ProcessLookupError):
        os.kill(int(pid_file.read_text()), 0)


def test_git_is_asked_to_stop_before_it_is_killed(tmp_path):
    """Killed outright, git would leave a lock file that blocks every later run."""
    script = "!trap 'touch cleaned; exit 1' TERM; sleep 30 & wait"
    with pytest.raises(mf.MirrorError, match="timed out"):
        mf.Git(token=None, timeout=1).run(["-c", f"alias.nap={script}", "nap"], cwd=tmp_path)
    assert (tmp_path / "cleaned").exists()


def test_lock_files_left_by_a_crash_do_not_block_later_runs(world):
    _, work = world.make()
    git(work, "push", "-q", "origin", "main:other")
    world.run()
    names = ("packed-refs.lock", "config.lock", "HEAD.lock", "refs/heads/main.lock")
    locks = [world.mirror() / name for name in names]
    commit(work, "f.txt", "newer")
    git(work, "push", "-q", "origin", "main", ":other")
    for lock in locks:
        lock.parent.mkdir(parents=True, exist_ok=True)
        lock.touch()
    assert world.run() == 1  # recent, so possibly in use
    for lock in locks:
        os.utime(lock, (1, 1))
    assert world.run() == 0
    assert "heads/other" in archived(world)


def test_hung_git_is_killed(tmp_path):
    with pytest.raises(mf.MirrorError, match="timed out"):
        mf.Git(token=None, timeout=1).run(["-c", "alias.nap=!sleep 30", "nap"], cwd=tmp_path)


# ── configuration ────────────────────────────────────────────────────────────


def test_target_is_required():
    assert mf.main([], repos=[REPO]) == 2


def test_target_from_environment(world, monkeypatch):
    world.make()
    monkeypatch.setenv(mf.TARGET_ENV, str(world.target))
    assert mf.main([], repos=[REPO], url_for=lambda r: (world.remotes / f"{r}.git").as_uri()) == 0


def test_missing_target_is_an_error_not_created(tmp_path):
    assert mf.main(["--target", str(tmp_path / "unmounted")], repos=[REPO]) == 2
    assert not (tmp_path / "unmounted").exists()


def test_target_inside_a_checkout_is_refused(tmp_path):
    git(tmp_path, "init", "-q")
    inside = tmp_path / "a" / "b"
    inside.mkdir(parents=True)
    assert mf.main(["--target", str(inside)], repos=[REPO]) == 2


def test_unknown_repo_filter_is_refused(world):
    assert world.run("--repo", "nope") == 2


def test_overlapping_run_is_refused(world):
    world.make()
    with (world.target / ".mirror.lock").open("w") as held:
        fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
        assert world.run() == 2
    assert not world.mirror().exists()


def test_default_repos_are_the_seven_in_the_completion_gate():
    gate = json.loads((REPO_ROOT / "federation" / "completion-gate.json").read_text())
    assert sorted(mf.default_repos()) == sorted(gate["repositories"])
    assert len(mf.default_repos()) == 7


# ── token handling ───────────────────────────────────────────────────────────


def test_token_reaches_git_by_environment_only(world, monkeypatch, capsys):
    """A shim stands in for git, records argv, and echoes the header as an error."""
    world.make()
    shim_dir = world.tmp / "bin"
    shim_dir.mkdir()
    record = world.tmp / "argv.txt"
    real = shutil.which("git")
    shim = shim_dir / "git"
    shim.write_text(
        "#!/bin/sh\n"
        f'echo "$@" >> "{record}"\n'
        'case "$*" in *ls-remote*) '
        f'"{real}" config --get-all http.https://github.com/.extraheader >&2; '
        f'echo "raw {TOKEN}" >&2; exit 128;; esac\n'
        f'exec "{real}" "$@"\n'
    )
    shim.chmod(0o755)
    monkeypatch.setenv("PATH", f"{shim_dir}{os.pathsep}{os.environ['PATH']}")
    monkeypatch.setenv(mf.TOKEN_ENV, TOKEN)
    assert world.run() == 1
    encoded = base64.b64encode(f"x-access-token:{TOKEN}".encode()).decode()
    captured = capsys.readouterr()
    on_disk = b"".join(p.read_bytes() for p in world.target.rglob("*") if p.is_file())
    everything = record.read_text() + captured.out + captured.err + on_disk.decode("latin-1")
    assert TOKEN not in everything
    assert encoded not in everything
    # The header did reach git: it came back on stderr and was redacted.
    assert "basic ***" in world.summary()["repos"][0]["error"].lower()
    assert world.summary()["auth"] == "token"


def test_child_environment_drops_other_tokens_and_unsafe_git_settings(monkeypatch):
    for name in ("GITHUB_TOKEN", "GH_TOKEN", "GIT_DIR", "GIT_TRACE_CURL", "GIT_SSL_NO_VERIFY"):
        monkeypatch.setenv(name, "x")
    monkeypatch.setenv("GIT_CONFIG_COUNT", "1")
    monkeypatch.setenv("GIT_CONFIG_KEY_0", "http.proxy")
    monkeypatch.setenv("GIT_CONFIG_VALUE_0", "http://proxy.invalid")
    env = mf.child_env(TOKEN)
    for name in ("GITHUB_TOKEN", "GH_TOKEN", "GIT_DIR", "GIT_TRACE_CURL", "GIT_SSL_NO_VERIFY"):
        assert name not in env
    assert mf.TOKEN_ENV not in env
    assert env["GIT_CONFIG_KEY_0"] == "http.proxy"
    keys = [env[f"GIT_CONFIG_KEY_{i}"] for i in range(int(env["GIT_CONFIG_COUNT"]))]
    assert "http.https://github.com/.extraheader" in keys
    assert env["GIT_TERMINAL_PROMPT"] == "0"


def test_git_too_old_to_take_settings_from_the_environment_is_refused(world, monkeypatch, capsys):
    """Before 2.31 git ignores GIT_CONFIG_COUNT, so it would use a saved login instead."""
    world.make()
    monkeypatch.setattr(mf, "child_env", lambda *_a, **_k: dict(os.environ))
    assert world.run() == 2
    assert "2.31" in capsys.readouterr().err


def test_malformed_token_is_a_configuration_error(world, monkeypatch, capsys):
    monkeypatch.setenv(mf.TOKEN_ENV, "abc\ndef")
    assert world.run() == 2
    assert "abc" not in capsys.readouterr().err


# ── Git LFS ──────────────────────────────────────────────────────────────────


def _pointer(oid, size):
    return f"version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize {size}\n"


def test_lfs_repo_without_git_lfs_fails(world, monkeypatch):
    _, work = world.make()
    (work / "sub").mkdir()
    (work / "sub" / ".gitattributes").write_text("*.bin filter=lfs diff=lfs merge=lfs -text\n")
    commit(work, "p.txt", _pointer("a" * 64, 3))
    git(work, "push", "-q", "origin", "main")
    monkeypatch.setattr(mf, "lfs_available", lambda _git: False)
    assert world.run() == 1
    assert "git-lfs" in world.summary()["repos"][0]["error"]


@pytest.mark.skipif(shutil.which("git-lfs") is None, reason="git-lfs is not installed")
def test_lfs_objects_on_any_ref_and_in_history_are_fetched_and_hashed(world):
    _, work = world.make()
    git(work, "lfs", "install", "--local")
    git(work, "checkout", "-q", "-b", "media")
    git(work, "lfs", "track", "*.bin")
    commit(work, "a.bin", "first")
    commit(work, "a.bin", "second")
    git(work, "push", "-q", "origin", "media")
    assert world.run() == 0
    row = world.summary()["repos"][0]
    assert row["lfs"] == {"used": True, "objects": 2}

    stored = [p for p in (world.mirror() / "lfs" / "objects").rglob("*") if p.is_file()]
    assert len(stored) == 2
    stored[0].chmod(0o644)
    stored[0].write_text("tampered")
    assert world.run("--verify-only") == 1
    assert "LFS" in world.summary()["repos"][0]["error"]


@pytest.mark.skipif(shutil.which("git-lfs") is None, reason="git-lfs is not installed")
def test_lfs_error_log_does_not_hold_the_token(world, monkeypatch):
    """On a server error git-lfs dumps every GIT_* variable into lfs/logs."""
    seen = []

    class Failing(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            seen.append(self.path)
            self.send_response(500)
            self.end_headers()

        def log_message(self, *_):
            pass

    server = http.server.HTTPServer(("127.0.0.1", 0), Failing)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        _, work = world.make()
        (work / ".gitattributes").write_text("*.bin filter=lfs diff=lfs merge=lfs -text\n")
        commit(work, "a.bin", _pointer("a" * 64, 3))
        git(work, "push", "-q", "origin", "main")
        (world.tmp / "home" / ".gitconfig").write_text(
            f"[lfs]\n\turl = http://127.0.0.1:{server.server_port}/lfs\n"
        )
        monkeypatch.setenv("NO_PROXY", "127.0.0.1")
        monkeypatch.setenv("no_proxy", "127.0.0.1")
        monkeypatch.setenv(mf.TOKEN_ENV, TOKEN)
        assert world.run() == 1
    finally:
        server.shutdown()
        server.server_close()
    assert seen
    assert list((world.mirror() / "lfs" / "logs").iterdir())
    encoded = base64.b64encode(f"x-access-token:{TOKEN}".encode())
    for path in world.target.rglob("*"):
        if path.is_file():
            assert TOKEN.encode() not in path.read_bytes(), path
            assert encoded not in path.read_bytes(), path


def test_lfs_gets_the_token_from_a_credential_helper():
    env = mf.child_env(TOKEN, for_lfs=True)
    assert not any(TOKEN in v or mf._basic(TOKEN) in v for k, v in env.items() if "GIT_" in k)
    answer = subprocess.run(
        ["git", "credential", "fill"], env=env, check=True, capture_output=True, text=True,
        input="protocol=https\nhost=github.com\n\n",
    ).stdout
    assert f"password={TOKEN}" in answer


# ── the example schedule ─────────────────────────────────────────────────────


def test_launchd_example_parses_runs_the_tool_and_holds_no_secret():
    raw = _PLIST.read_text()
    job = plistlib.loads(raw.encode())
    command = " ".join(job["ProgramArguments"])
    assert "tools/mirror_federation.py" in command
    assert mf.TARGET_ENV in job["EnvironmentVariables"]
    assert mf.TOKEN_ENV not in job["EnvironmentVariables"]
    assert "ghp_" not in raw and "github_pat_" not in raw
    assert "StartCalendarInterval" in job
