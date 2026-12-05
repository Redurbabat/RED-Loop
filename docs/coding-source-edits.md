# Controlled source-edit coding workers

The first coding lane uses the official Codex/Claude adapters with **no model
tools**. A separate coder receives only an owner-selected source snapshot and
returns a bounded structured edit proposal. Host code applies validated text
edits in that run's verified Git worktree. This performs real file changes;
it does not execute repository code, terminal commands, tests, push, create PRs,
approve work or declare acceptance. A separate owner-only
[local commit operation](coding-git-commits.md) can commit the verified changes.

## Enable and authorize

First configure the private repository registry and create the run/worktree as
described in [manager/workspace setup](manager-workspaces.md). Configure an
explicit account-eligible model using `RED_LOOP_CODEX_CODING_MODEL` and/or
`RED_LOOP_CLAUDE_CODING_MODEL`. Claude also requires an explicit positive
`RED_LOOP_CLAUDE_CODING_BUDGET_USD` (maximum 100). These are separate from the
manager model/budget. No paid API fallback or credentials are introduced.

Register the agent and configure its job policy with the exact provider
`codex:<model>` or `claude:<model>`. This lane currently supports the `manual`
manager execution policy; owner authority still controls staffing and review.
An unstarted queued run is not claimed by the coding runner until the owner
authorizes its exact files:

```http
POST /api/v1/runs/<run UUID>/coding
Authorization: Bearer <owner token>
Content-Type: application/json

{"confirmed":true,"provider":"codex:<model>","readablePaths":["src/example.mjs","tests/example.test.mjs"],"editablePaths":["src/example.mjs"]}
```

Paths are worktree-relative, case-unambiguous and exact (no globs or recursive
directory permissions). At most 50 readable and 50 editable paths; edits must
be a subset of readable paths. An explicitly selected missing file can be
created along with ordinary parent directories. Hidden paths, dependency trees,
credential-related paths, private-key/database/archive extensions, Windows
devices/streams and traversal are refused. This initial interface deliberately
does not support deletion, binary editing or arbitrary filename syntax.
Authority is immutable once saved; assign a new reviewed run to change scope.
Reader/reporter tokens cannot inspect or modify this coding authority.

`GET /api/v1/runs/<run UUID>/coding` returns policy, original hashes, effect
manifests and actual SDK session IDs/usage when present; it does not return
source contents. Status advertises `structured_source_edits` and `terminal:false`.
The application auto-starts configured workers, sharing the existing SQLite
concurrency, leases, provider holds, RAM gate and owner pause/stop fences.

## File and recovery boundaries

Each file is bounded to 128 KiB, a snapshot/batch to 512 KiB, and each answer
to at most 20 edits (the SDK's response bound may be smaller). Input must be
valid UTF-8 without NUL. Regular single-link files only; symlinks, junctions,
hardlinks and replaced roots/parents are rejected. A conservative credential
pattern backstop rejects recognizable private keys/tokens. It is **not** a
complete secret detector: owners must select only approved source material.

The model has no direct worktree filesystem access. It runs in a separate
empty planning directory with the same restricted SDK configuration as the
manager. The host rechecks the complete selected source snapshot and Git commit
after the response, validates each exact starting hash and rejects extra paths,
tools or malformed edits before writing. Per-file replacement uses an exclusive
temporary file, fsync, repeat hash/path checks and atomic rename. Existing
executable bits are retained; no setuid/setgid permissions are inherited.

Before the first write, SQLite durably records an `applying` effect with old/new
hashes, generation, logical session and actual SDK session ID. A completed batch
is marked `applied`; a retry of the same turn returns its saved result. A crash
or partial failure preserves `applying`/`uncertain` and blocks automatic replay.
There is no automatic rollback or deletion of partially applied user work.
Owner reconciliation of the run and a new reviewed assignment are required.
The code checks authorization again before every replacement. It runs a bounded
batch synchronously so an HTTP pause cannot interleave halfway through the batch.
An independent writer racing parent-directory replacement is outside these
application checks; worktrees must remain private to the service and must not
host an unrestricted agent process.

Host observations record actual selected-file hashes, changed paths, current
branch/commit and a stable progress fingerprint. `tests:[]` explicitly means no
test was executed. Results always enter owner review. External SDK IDs are
stored per logical turn; this lane does not yet resume SDK sessions, automatically
continue coding after review, or verify account identities across products.
Until identity is verified, SDK limit holds conservatively cover the entire
provider across model names; changing a model cannot evade the hold.
Manager planning/review and coding claims also share the conservative SDK
provider concurrency gate. A busy reviewer fails before starting its model
request; temporary contention does not create a fictitious account-limit hold.

Future terminal/test workers still require a supported, accepted OS/container
sandbox with separate command approval. Application path checks do not provide
an operating-system process sandbox. Live account/model and sandbox acceptance
remain pending; automated tests use controlled SDK responses and real temporary
Git worktrees, files, SQLite and authenticated loopback HTTP.
