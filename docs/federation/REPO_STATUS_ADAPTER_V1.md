# Repo-status adapter v1 (design)

**Status: design only.** Nothing here is implemented. This document defines a read-only
adapter that lets the Hub report the engineering state of all seven federation
repositories (branches, open pull requests, CI, ledger scores) next to the data readiness
it already tracks. It defines data only; how any screen shows it is out of scope.

Contract id: `federation-engineering-status-v1`. The block is called `engineering` because
"repo status" already means local launcher state in `desktop/launcher_api.py`.

## Limits

- GitHub stays the canonical host. The adapter only reads.
- It lives in this repository, reads over the network, and needs no sibling checkout. It
  adds nothing to the other six repositories.
- It extends `data/federation_status.json`. There is no second status file.
- It reports what each source says. It never recalculates a score, edits a ledger, or
  turns engineering state into data readiness.

## Provider interface

Five read methods and nothing else, so another host needs only a second implementation:

```python
class RepoStatusProvider(Protocol):
    name: str  # "github"

    def list_repos(self) -> list[RepoRef]: ...
    def repo_summary(self, repo: RepoRef) -> RepoSummary: ...
    def open_pull_requests(self, repo: RepoRef) -> list[PullRequest]: ...
    def ci_status(self, repo: RepoRef, branch: str, sha: str) -> CiStatus: ...
    def fetch_file(self, repo: RepoRef, path: str, ref: str) -> bytes | None: ...
```

| Type (frozen dataclass) | Fields |
|---|---|
| `RepoRef` | `program_id`, `repo` (`owner/name`) |
| `RepoSummary` | `default_branch`, `head_sha`, `head_committed_at`, `branch_count` (or null), `errors` |
| `PullRequest` | `number`, `draft`, `url` |
| `CiStatus` | `head`, `last_push`, `scheduled`, each a `CiGroup` or null; `errors` |
| `CiGroup` | `sha` (null for `scheduled`), `state`, `counts`, `window_start` (`scheduled` only) |

- `fetch_file` returns `None` only for "not found". Any other failure raises
  `RetrievalError` with the operation and HTTP status, never the response body.
- `repo_summary` and `ci_status` make several requests, so they return what they could read,
  with null for the rest and an entry in `errors`. `repo_summary` raises only when the
  default branch or its head cannot be read.
- `list_repos` does not ask the host. It returns the `hub` and `producers` entries of
  `registry/producers.yaml`, as `federation_repos()` in `tools/require_docs_sync.py` does.
- Ledger parsing sits above the provider, on top of `fetch_file`, so no provider needs to
  know what a ledger is.

### GitHub implementation

Standard library `urllib` with an injected transport that accepts only a path and always
sends `GET`. Existing patterns to follow:

- `tools/federation_template_sync_issue.py`: a small `Api` protocol and a `GitHubApi` class
- `scripts/check_live_grid_v2_pins.py`: resolve a branch to a SHA, then read by that SHA
- `src/hub/mcp_runtime/auth.py`: `EnvCredentialProvider`

Do not copy `request_json` from `scripts/federation_completion_gate.py`: it puts response
bodies in its errors.

| Data | Request |
|---|---|
| Default branch | `GET /repos/{repo}` |
| Head | `GET /repos/{repo}/branches/{default}` |
| Branch count | `GET /repos/{repo}/branches`, all pages |
| Open pull requests | `GET /repos/{repo}/pulls?state=open`, all pages |
| CI at head | `GET /repos/{repo}/actions/runs?head_sha={sha}`, all pages, then drop `schedule` events |
| CI at last push | `GET /repos/{repo}/actions/runs?branch={default}&event=push`, newest 100 |
| Scheduled CI | `GET /repos/{repo}/actions/runs?branch={default}&event=schedule`, back 8 days |
| Active workflows | `GET /repos/{repo}/actions/workflows`, all pages |
| Commit statuses | `GET /repos/{repo}/commits/{sha}/status`, all pages |
| Ledger | `GET /repos/{repo}/contents/{path}?ref={sha}` |

Head, CI-at-head and ledger reads all use the one resolved SHA, so a row cannot mix two
commits. A full refresh took 96 requests on 23 December 2026, against a limit of 5,000 an
hour.

### Token

`FEDERATION_READ_TOKEN`: a fine-grained token limited to the seven repositories, with read
access to **Metadata, Contents, Pull requests, Commit statuses and Actions**.

- If it is missing, the refresh stops. It never falls back to `GITHUB_TOKEN`, which may be
  able to write, or to anonymous access, which allows only 60 requests an hour.
- It is sent only to the configured API host, and never forwarded across a redirect.
- It never appears in output, errors or object representations.

## CI rules

GitHub does not let fine-grained tokens use the Checks API, so CI comes from Actions
workflow runs plus commit statuses. Checks posted by other GitHub Apps through the Checks
API are therefore invisible, and the reader must not claim otherwise.

1. **Three separate groups.** `head` is the current commit. `last_push` is the newest
   commit on the default branch that has a push-triggered run, counting only its push runs.
   `scheduled` is periodic jobs. A run whose `event` is `schedule` counts only in
   `scheduled`, never in `head`, even if it ran on the head commit.
   - aguayluz-pr and centinelas-pr commit data to `main` through the day with `[skip ci]`,
     so their head shows almost no CI. In the example below, aguayluz-pr has 1 result at
     head and 10 at its last push.
   - A failed nightly audit does not mean the code is broken, so it must not turn `head`
     red.
2. **Count each workflow once per event**, using its latest run and attempt. A poller in
   skywatcher-pr runs about 100 times a day and must count once in `scheduled`.
3. **Leave out Dependabot update jobs** (run `path` under `dynamic/dependabot/`). They are
   not checks on the commit. Other `dynamic` runs, such as CodeQL default setup, count.
4. **Commit statuses count toward `head`.** GitHub reports a combined state of `pending`
   when there are no statuses at all. Treat zero statuses as no data.
5. **Map results** as follows. The group's `state` is the first of `failure`, `pending`,
   `inconclusive`, `success` with a non-zero count, or `none` if all are zero.

| Bucket | GitHub values |
|---|---|
| `success` | `success`, `neutral`, `skipped` |
| `failure` | `failure`, `timed_out`, `startup_failure`; status `error` |
| `pending` | any run not yet `completed`; status `pending` |
| `inconclusive` | `cancelled`, `action_required`, `stale`, and any value not listed here |

6. **Look back at least 8 days for `scheduled`**, so weekly jobs are included. Page until
   the oldest run is older than that, or there are no more. `window_start` is the oldest run
   read. Three repositories have a job so frequent that the newest 100 runs cover only a
   day, which hid four or five weekly security and maintenance jobs in two of them.
   - GitHub returns at most 1,000 filtered runs, and centinelas-pr already needs about 900.
     If 8 days cannot be covered, report `inconclusive` instead of `success` or `none`.
   - Jobs that run less than weekly may still be missing.
   - Count only workflows listed as `active`. Otherwise the last failure of a deleted
     workflow would show for months.
7. **Required checks are not evaluated here.** They gate pull requests, not commits already
   on `main`. `governance/merge_blocking_status.json` records which are required.

## Ledger rules

Each repository keeps `docs/unfinished_implementation_ledger.v1.json`, and some have a
later version. There are more shapes than the two schema versions first described:

| Repository | Newest file | `schema_version` | What differs |
|---|---|---|---|
| thehub-pr, moneysweep-pr, spiderweb-pr | v1 | `1.0.0` | Baseline shape |
| skywatcher-pr | v1 | `1.0.0` | Adds `score_status: superseded_not_rescored` |
| aguayluz-pr | v1 | `1.2.0` | Adds `current_main_sha` and `score_adjudication` |
| centinelas-pr | v2 | `1.0.0` | Null score; no `weights`, `dimensions` or item `owner` |
| ovnis-pr | v2 | `2.0.0` | Adds `audited_main_commit`; some items have no `owner` |

1. Read v1, v2 and so on until "not found", and use the last one.
2. Read by key, not by `schema_version`: centinelas-pr's v2 still says `1.0.0`. Require
   only `audit_date`, `normalized_score` (which may be null) and `items[].state`. If one is
   missing, record an error for that ledger.
3. Copy `normalized_score` unchanged.
4. `score_status` is `not_measured` if the score is null, otherwise the ledger's own
   `score_status`, otherwise `as_published`.
5. A null score stays null. The newest earlier score goes in `historical` with its date,
   and must never be presented as current.
6. `audited_sha` is `current_main_sha` or `audited_main_commit`, otherwise null.
7. Item states are free text with no shared vocabulary. Count the raw values; do not map
   them to "open" and "done".

Always show a score with its `audit_date`. Most were set in August 2026.

## Joining the existing snapshot

`data/federation_status.json` gains one top-level key, `engineering`. Everything already
there keeps its meaning.

- `producers` stays at six rows, because the Hub is not a producer. `engineering.repos` has
  seven.
- A reader joins `engineering.repos[].program_id` to `producers[].program_id`. The Hub's
  row is the one whose `program_id` equals the top-level `hub`.
- The two halves have separate clocks. The top-level `generated_at` dates readiness;
  `engineering.generated_at` and each row's `observed_at` date engineering. Refreshing one
  must not change the other's.
- This is an additive change. `server/backend/seed_federation.py`, the only server reader,
  ignores keys it does not know.

### Example

Three of the seven rows, produced on 23 December 2026 by applying these rules to live data:

```json
{
  "engineering": {
    "schema_version": "federation-engineering-status-v1",
    "provider": "github",
    "generated_at": "2026-12-23T15:54:50+00:00",
    "repos": [
      {
        "program_id": "thehub-pr",
        "repo": "jotaele44/thehub-pr",
        "status": "ok",
        "observed_at": "2026-12-23T15:54:29+00:00",
        "default_branch": "main",
        "head_sha": "31bfa2c57b850a63b58ac0eba94c647af8e84fc4",
        "head_committed_at": "2026-12-23T04:40:26Z",
        "branch_count": 108,
        "pull_requests": {"open": 4, "draft": 3, "numbers": [572, 573, 580, 581]},
        "ci": {
          "head": {
            "sha": "31bfa2c57b850a63b58ac0eba94c647af8e84fc4",
            "state": "success",
            "counts": {"success": 14, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "last_push": {
            "sha": "31bfa2c57b850a63b58ac0eba94c647af8e84fc4",
            "state": "success",
            "counts": {"success": 14, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "scheduled": {
            "window_start": "2026-12-03T09:29:21Z",
            "state": "failure",
            "counts": {"success": 8, "failure": 2, "pending": 0, "inconclusive": 0}
          }
        },
        "ledger": {
          "path": "docs/unfinished_implementation_ledger.v1.json",
          "schema_version": "1.0.0",
          "audit_date": "2026-08-04",
          "audited_sha": null,
          "score": 69.55,
          "score_status": "as_published",
          "historical": null,
          "item_count": 5,
          "items_by_state": {"main_gap": 1, "open_pr": 2, "operator_run": 1, "superseded_prs": 1}
        },
        "errors": []
      },
      {
        "program_id": "centinelas-pr",
        "repo": "jotaele44/centinelas-pr",
        "status": "ok",
        "observed_at": "2026-12-23T15:54:43+00:00",
        "default_branch": "main",
        "head_sha": "daad213651eca2b30ce18e635ecc9b0be08bed1e",
        "head_committed_at": "2026-12-23T15:41:03Z",
        "branch_count": 36,
        "pull_requests": {"open": 6, "draft": 2, "numbers": [178, 245, 263, 264, 265, 267]},
        "ci": {
          "head": {
            "sha": "daad213651eca2b30ce18e635ecc9b0be08bed1e",
            "state": "success",
            "counts": {"success": 3, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "last_push": {
            "sha": "a9b8310f91eb4bef48bfd1c3da95e16ef2692d13",
            "state": "success",
            "counts": {"success": 10, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "scheduled": {
            "window_start": "2026-12-14T16:55:28Z",
            "state": "failure",
            "counts": {"success": 5, "failure": 2, "pending": 0, "inconclusive": 0}
          }
        },
        "ledger": {
          "path": "docs/unfinished_implementation_ledger.v2.json",
          "schema_version": "1.0.0",
          "audit_date": "2026-11-16",
          "audited_sha": null,
          "score": null,
          "score_status": "not_measured",
          "historical": {"score": 75.35, "audit_date": "2026-08-19"},
          "item_count": 9,
          "items_by_state": {
            "closed": 2,
            "closed_superseded": 1,
            "complete": 1,
            "complete_locally_hub_receipt_open": 1,
            "in_progress": 2,
            "local_foundation_complete_cross_repo_certification_open": 1,
            "partial": 1
          }
        },
        "errors": []
      },
      {
        "program_id": "aguayluz-pr",
        "repo": "jotaele44/aguayluz-pr",
        "status": "ok",
        "observed_at": "2026-12-23T15:54:50+00:00",
        "default_branch": "main",
        "head_sha": "99854157c62246cc6e1d53b6f3e0dbd2da9c2a79",
        "head_committed_at": "2026-12-23T15:48:35Z",
        "branch_count": 93,
        "pull_requests": {"open": 7, "draft": 2, "numbers": [529, 533, 535, 536, 538, 539, 540]},
        "ci": {
          "head": {
            "sha": "99854157c62246cc6e1d53b6f3e0dbd2da9c2a79",
            "state": "success",
            "counts": {"success": 1, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "last_push": {
            "sha": "4f8ec6d59270f0db071830500f154e80a4dfc2fd",
            "state": "success",
            "counts": {"success": 10, "failure": 0, "pending": 0, "inconclusive": 0}
          },
          "scheduled": {
            "window_start": "2026-12-15T10:46:59Z",
            "state": "success",
            "counts": {"success": 7, "failure": 0, "pending": 0, "inconclusive": 0}
          }
        },
        "ledger": {
          "path": "docs/unfinished_implementation_ledger.v1.json",
          "schema_version": "1.2.0",
          "audit_date": "2026-08-04",
          "audited_sha": "cda1aa1b42f5bd13ab61db9d78a302cd6e953c23",
          "score": 81.55,
          "score_status": "as_published",
          "historical": null,
          "item_count": 8,
          "items_by_state": {
            "closed_merged": 1,
            "external_data": 1,
            "governance_blocked": 1,
            "main_design_authority": 1,
            "merged_context_only": 1,
            "open_pr": 1,
            "operator_run": 1,
            "stacked_open_pr": 1
          }
        },
        "errors": []
      }
    ]
  }
}
```

### Fields

| Field | Meaning |
|---|---|
| `status` | `ok`; `partial` if some reads failed; `unavailable` if the head could not be read |
| `observed_at` | When this row was read |
| `head_sha`, `head_committed_at` | Current commit on the default branch |
| `branch_count` | All branches, including the default |
| `pull_requests` | Open count, draft count and numbers |
| `ci.*.counts` | One count per workflow and event, plus one per commit status at head |
| `ledger` | Null if it could not be read |
| `errors` | `{operation, http_status}` entries; never a message from the host |

A value that could not be read is null, never zero or an empty list. "No open pull
requests" and "could not read pull requests" must not look the same.

**Committed file.** Counts, states, SHAs, dates and pull request numbers only. Pull request
titles, branch names, author names and workflow names are never committed. A link can be
built from `repo` and a number.

**Runtime only.** A live response may add each pull request's `url`. Anything more is a
change to this contract.

## Failures

- One repository's failure never hides another's. Every refresh writes seven rows.
- **`partial`:** the head was read but something else failed. The row gets a new
  `observed_at`, null for each value that failed, and its `errors`.
- **`unavailable`:** the head could not be read. The row keeps all its previous values and
  its old `observed_at`, so old data stays visibly old. With no previous row, values are
  null.
- **Rate limit:** stop, and do not wait and retry. The current repository follows the rules
  above. Every repository not yet tried becomes `unavailable` with a rate-limit error. The
  file is still written.
- A 404 is ambiguous: the file may be absent, or the token may lack access. If the
  repository itself was readable, a missing ledger v2 is normal. If the repository returns
  404, record an error and do not report it as deleted.

## What implementation must change

`scripts/build_federation_status.py` has three behaviours that would damage a joined file:

1. It rebuilds the file from scratch, so `make federation-status` would delete
   `engineering`. It must carry that key forward unchanged.
2. When checkouts are missing it replaces good rows with `missing_checkout`, prints a
   warning and exits 0. It must refuse to overwrite measured rows.
3. `spatial_manifest_path` is absent from `_PATH_FIELDS`, so the committed file contains
   absolute `/Users/...` paths. Add it.

Suggested layout and command:

```text
src/hub/engineering_status/provider.py   interface and types
src/hub/engineering_status/github.py     GitHub implementation
src/hub/engineering_status/ledger.py     ledger reader
src/hub/engineering_status/build.py      rows and the join
hub engineering-status --out data        refreshes only the `engineering` key
```

The same change also needs:

- an `internal` entry for the new code in `.federation/gui-capabilities.json`, like
  `grid-v2-live-pin-drift-monitor`, and whatever `scripts/check_gui_parity.py` then asks for
- a JSON Schema for the block. Avoid a `federation_` filename prefix: that prefix is for
  data streams, which `ARCHITECTURE.md` lists one by one
- the token name in the deployment docs

### Tests

All use a fake transport; none use the network.

- Each of the seven ledger shapes above, plus a ledger missing a required key.
- Each CI rule, especially zero statuses, a rerun, an unknown conclusion, a failed
  scheduled run on the head commit itself, a deleted workflow, and a window that cannot
  reach 8 days.
- Paging past 100 branches, and past 100 pull requests.
- A sentinel token is absent from output, errors and representations, and is not sent to
  another host after a redirect.
- The transport cannot send anything but `GET`.
- One failing repository leaves six good rows, and its previous values survive. A failure on
  one page of branches gives `partial`, and a rate limit part way through marks the rest.
- A readiness rebuild preserves `engineering`, and an engineering refresh leaves every
  other key byte-for-byte equal.
- Committed output contains no title, branch, author or workflow name.
- A second, in-memory provider passes the same contract tests. This is what proves the host
  can be swapped.

### Adding another host

Implement the five methods, map that host's CI results to the four buckets, and set `name`,
which becomes `engineering.provider`. Rows, ledgers and the join do not change.

## Fit with existing decisions

- **GUI standard and ADR 0014:** no conflict. This adds no page, component or token.
- **ADR 0007 (isolated setup, PR #157):** no conflict. No checkout is needed.
- **ADR 0001 and ADR 0013:** a tension to decide on. Reading ledgers means reading producer
  files that no contract covers. The Hub did this once for source registries (ADR 0012),
  then replaced it with a producer stream (ADR 0013). A stream does not fit here: it would
  add work to six repositories, which this design rules out. Until that changes, the ledger
  read keeps ADR 0012's bounds: read-only, Hub-derived, failures visible, and one place to
  edit. Branch, pull request and CI data come from the host, not from producer files, so
  they do not raise the question.

## Open decisions

1. **Refresh.** On a schedule that commits to `main`, or live at runtime with an occasional
   committed copy? A deployed Hub would then need the token.
2. **Ledger reads.** Record the exception in a new ADR, or is this document enough?
3. **CI per pull request.** `ci_status` accepts any SHA, but one refresh would cost about
   two more requests for each open pull request (62 on 23 December 2026). Left out of v1.
   `scripts/federation_completion_gate.py` already judges individual pull requests daily.
