# Controlled local Git commits

This optional host operation commits verified structured-coding results on the
run's generated `codex/loop-<UUID>` branch. It has no push, PR, merge, signing or
release operation. Creating a commit does not approve the task or claim tests
have run. The original main checkout remains untouched.

Configure both `RED_LOOP_GIT_AUTHOR_NAME` and `RED_LOOP_GIT_AUTHOR_EMAIL` in the
private host configuration, alongside the approved repository registry. There
is no inferred/global Git identity. This lane deliberately creates unsigned
commits without invoking host signing programs or hooks.

Only the owner token can inspect/create/reconcile these operations:

```http
POST /api/v1/runs/<run UUID>/commit
Authorization: Bearer <owner token>
Content-Type: application/json

{"confirmed":true,"requestId":"<new UUID>","expectedHead":"<exact 40-character SHA>","message":"Describe the reviewed source change"}
```

The run must be in owner review, its project active, its workspace verified and
its actual HEAD equal to `expectedHead`. All coding effects must be `applied`.
The latest effect's exact selected files must still have the recorded hashes.
Existing staged changes are rejected without altering them. A saved operation
is immutable: repeating the same request returns the recorded commit; changing
its inputs or repeating an uncertain operation is refused.

Git plumbing uses a temporary private index seeded from the expected parent,
raw UTF-8 blob input and only the selected file entries. Regular tracked-file
modes are retained; selected new files use 100644. No `git add .`, model-supplied
command, checkout/reset, credential helper, filter or signing executable runs.
The shared Git wrapper suppresses hooks, executable filters, fsmonitor, implicit
fetching and inherited Git environment variables. Unrelated unstaged/untracked
work is left outside the commit. Exact filename spelling and case collisions
are checked across Windows and Linux before reading or changing a source path.

SQLite records `preparing` before Git work and saves the exact tree/commit IDs
as `commit_ready` before the branch changes. Commit object/tree/parent and each
selected blob are independently checked. A compare-and-swap `update-ref
--no-deref` updates only the generated branch from the expected parent. The
worktree index is then aligned without changing files, and the operation becomes
`applied`. A failure leaves `uncertain`; no automatic second commit or reference
update is attempted. Unreferenced objects from an interrupted preparation are
not proof of a successful branch change.

`GET /api/v1/runs/<run UUID>/commit` verifies the stored object and reports its
SHA, parent/tree, manifest, current observed HEAD and `atRecordedCommit`.
`tests:[]` means this operation did not execute tests. The manager's report
includes these persisted host observations separately from model reports.

After a failure, owner `POST /api/v1/runs/<run UUID>/commit/reconcile` with
`{"confirmed":true}` adopts a commit only when the actual branch HEAD equals
the saved commit, its object/parent/files verify, and the current index matches
either the original parent tree or the saved tree. Any foreign staged changes
block reconciliation. The operation aligns only the index, preserves source
files and records an audit event. If the reference never moved or differs from
the saved commit, inspect the workspace manually; the API does not invent
success, reset work or replay the ambiguous action.
Acceptance includes an actually exiting child process after `update-ref`, leaving
the `commit_ready` receipt durable for the independently observing parent. The
explicit reconciliation preserves exactly one commit and the original main SHA.

Keep these workspaces private to the service. An unrelated same-user Git
process racing branch/index changes is outside the supported execution policy.
Publishing requires its own explicitly bounded repository/branch policy and
credential boundary; it is not granted by this endpoint.
