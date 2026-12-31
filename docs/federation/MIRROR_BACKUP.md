# Federation mirror backup

`tools/mirror_federation.py` keeps a verified local copy of all seven federation
repositories, so losing GitHub access, or a bad push there, does not lose work. GitHub
stays the canonical host and is only ever read.

The repository list comes from `registry/producers.yaml`. A new producer is backed up as
soon as it is registered.

## Set up on a Mac

You need git 2.31 or later, Python 3.10 or later, and this repository's virtual
environment. Install `git-lfs` too (`brew install git-lfs`): no repository uses LFS today,
but a repository that starts to will fail its backup until it is installed.

```sh
mkdir -p ~/Backups/federation
.venv/bin/python tools/mirror_federation.py --target ~/Backups/federation --dry-run
.venv/bin/python tools/mirror_federation.py --target ~/Backups/federation
```

The target must already exist and must be outside any git checkout. A missing folder is an
error, so an unplugged disk is reported instead of being replaced by an empty folder.

Allow about 600 MB. The first run took 6 to 7 minutes in testing, most of it spent on
verification.

### Token (optional)

The repositories are public, so no token is needed. If one becomes private, create a
fine-grained token limited to the seven repositories with **Contents: read** (GitHub adds
Metadata: read), and store it in the login Keychain. This command asks for the value, so
it stays out of your shell history:

```sh
security add-generic-password -U -a "$USER" -s federation-read-token -w
```

The scheduled job reads it from there. For a manual run, set `FEDERATION_READ_TOKEN`.
`GITHUB_TOKEN` and `GH_TOKEN` are ignored on purpose, because they can often write. The
token is passed to git through its environment and is removed from error messages. A
rejected token fails the run rather than falling back to anonymous access.

### Schedule

`deploy/com.prii.federation-mirror.plist` runs the backup daily at 03:17. Replace each
`/Users/YOU` path in it, then:

```sh
cp deploy/com.prii.federation-mirror.plist ~/Library/LaunchAgents/
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.prii.federation-mirror.plist
launchctl kickstart gui/$(id -u)/com.prii.federation-mirror
```

- A sleeping Mac runs the job when it wakes. One that is shut down or logged out skips it.
- macOS may block background jobs from external disks, Desktop and Documents. If the log
  shows "Operation not permitted", allow access under System Settings, Privacy & Security.
- To remove it: `launchctl bootout gui/$(id -u)/com.prii.federation-mirror`.

## What a run does

For each repository, in `<target>/<repo>.git`:

1. Lists the remote refs. If there are no branches, it stops and changes nothing.
2. Records every current tip under `refs/federation-archive/<UTC time>/`.
3. Fetches branches, tags, notes and pull request heads, then drops the archive entries that
   were not needed. What remains is the old tip of every deleted or rewritten branch and
   every changed tag. An interrupted run may leave extra entries, which are harmless.
4. Checks that every listed ref and object arrived, then runs `git fsck --full`.
5. If any `.gitattributes` in the history uses LFS, fetches all LFS objects and checks each
   one's SHA-256.

A failure in one repository does not stop the others. The archive only grows, and a run
fails if it finds fewer archive entries than last time. The mirror cannot push.

| Option | Effect |
|---|---|
| `--repo NAME` | Only this repository; repeatable |
| `--dry-run` | Show what would change; write nothing |
| `--verify-only` | Recheck existing mirrors without the network |
| `--timeout SECONDS` | Limit for each git command (default 3600) |

`FEDERATION_MIRROR_DIR` can replace `--target`.

## Check that it worked

`<target>/last-run.json` holds the latest result, and `<target>/logs/mirror.jsonl` holds
one line per repository per run. Look at `ok`, and at `finished_at` to confirm it is
recent: **nothing alerts you if the job stops running.** `auth` shows whether a token was
used. If the file is missing, the last run is still going or did not finish.

| Exit code | Meaning |
|---|---|
| 0 | Every repository was mirrored and verified |
| 1 | At least one failed; see its `error` |
| 2 | Configuration problem, or another run holds the lock |

### If a mirror is damaged

Do not delete it: it may hold commits that GitHub no longer has. Move it aside, run the
backup again to make a fresh mirror, then copy the old refs across. Use full paths:

```sh
cd ~/Backups/federation
mv ovnis-pr.git ovnis-pr-damaged.git
# run the backup, then:
git -C ovnis-pr.git fetch "$PWD/ovnis-pr-damaged.git" \
  'refs/federation-archive/*:refs/federation-archive/*' \
  'refs/heads/*:refs/federation-archive/recovered/heads/*' \
  'refs/tags/*:refs/federation-archive/recovered/tags/*' \
  'refs/pull/*:refs/federation-archive/recovered/pull/*'
```

If one corrupt ref stops the copy, fetch the others one at a time. Keep the damaged mirror
until everything you need is across.

## Restore

Work from the mirror directly:

```sh
git clone ~/Backups/federation/ovnis-pr.git ovnis-pr
```

Push it to a new, empty repository. Name branches and tags explicitly: GitHub rejects
`refs/pull/*`, so `--mirror` fails.

```sh
cd ~/Backups/federation/ovnis-pr.git
git push <new-url> 'refs/heads/*:refs/heads/*' 'refs/tags/*:refs/tags/*'
git lfs push --all <new-url>    # only if the repository uses LFS
```

Recover a deleted or force-pushed branch:

```sh
git for-each-ref refs/federation-archive
git push <url> refs/federation-archive/<time>/heads/<branch>:refs/heads/<branch>
```

## What is not backed up

- **Release assets**, about 822 MB when measured in December 2026: moneysweep-pr 702 MB,
  spiderweb-pr 79 MB, aguayluz-pr 41 MB. Tags are mirrored; attached files are not.
- Issues, pull request discussion and reviews, wikis, Actions logs and artifacts.
- Rulesets, repository settings and secrets.
- GitHub's temporary `refs/pull/*/merge` refs.

One local copy also does not protect against losing the Mac and its disk together.

## Later: object storage

Only local targets are supported. To add an off-site copy, upload one
`git bundle create <repo>.bundle --all` file per repository, plus its `lfs/objects/` folder if
it has one, after a run that exits 0. Do not sync the live folder during a run. A bundle made
with `--all` includes the archive refs, so versioned object storage preserves everything
here.
