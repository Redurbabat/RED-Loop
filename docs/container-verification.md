# Container verification on Windows and Linux

RED LOOP runs natively on Windows. This optional worker uses the locally installed
Docker Desktop Linux engine on Windows, or a local Docker Engine on Linux, to
execute an owner-approved Node command and record the actual exit status. Windows
does not need an Ubuntu host installation. The worker tests a read-only copy of the
run's exact authorized source files; it does not mount the worktree, Git data,
database, credentials, Docker socket or arbitrary host directories. It does not
approve tasks, publish commits, merge or release. The default server is unchanged
until the owner explicitly configures a runtime image.

## Host configuration

On Windows, start the existing Docker Desktop installation in Linux-container
mode. The controller connects only to the fixed local named pipe
`\\.\pipe\docker_engine` (default) or explicitly configured
`\\.\pipe\dockerDesktopLinuxEngine`; remote UNC pipes, arbitrary service pipes and
TCP endpoints are refused. Docker Desktop protects its pipe with Windows access
controls. Exact private snapshot paths accept only the corresponding Windows or
Docker Desktop VM mapping; no parent directory or arbitrary drive is shared.

On Linux, use a real local Unix socket owned by root or the service user and not
world-writable. Both platforms require cgroup v2, working CPU/RAM/swap/PID limits,
default seccomp and runc inside the container engine. Docker CLI contexts,
remote TCP daemons, registry logins/pulls and inherited Docker environment/config
are not used. If the configured engine is unavailable, there is no unrestricted
host-shell fallback. The Windows application and its existing queue/chat/MCP
functions remain available without enabling this optional worker.

For a later Linux deployment, prefer a dedicated rootless daemon. Access to a rootful
Docker socket is administrative host authority; keep both the daemon socket and
the RED LOOP owner API private. The fixed worker API deliberately exposes no
generic Docker operation. Rootless host installation/resource acceptance is
separate from the real-container CI test and still needs target-host validation.

Preload and review an official Node image outside the worker, then use its
immutable digest. For example, after explicitly approving the official image:

```sh
docker pull node:22-bookworm-slim
docker image inspect node:22-bookworm-slim --format '{{index .RepoDigests 0}}'
```

In the protected local environment file set `RED_LOOP_VERIFY_IMAGE` to the
returned `node@sha256:...` reference, not a mutable tag. Optionally set
`RED_LOOP_DOCKER_SOCKET` to one of the local Windows pipes above, or the absolute
rootless Unix-socket path on Linux (Linux default `/var/run/docker.sock`). The
selected image must be available locally, Linux and
declare no automatic volumes. This lane expects `/usr/local/bin/node` in the
image. No image is downloaded or installed by an API call. The existing private
repository registry, run worktree and immutable coding-file authority are
required. This is a verification container, not a second RED LOOP server or DB.
On Windows the `docker desktop start` command can start the installed Desktop
app; the RED LOOP API never installs/updates Docker or changes its engine mode.
Windows boot/login operation still requires separate host acceptance.

## Owner API

```http
POST /api/v1/runs/<run UUID>/verifications
Authorization: Bearer <owner token>
Content-Type: application/json

{"confirmed":true,"requestId":"<new UUID>","expectedHead":"<exact SHA>","command":["node","--test","tests/example.test.mjs"]}
```

The run must be in owner review and the project/agent active. HEAD must match
the supplied SHA. The command is an argument array starting with `node`, at
most 64 bounded arguments; no host shell or owner-supplied runtime flags are
interpreted. Repository scripts may use tools already present in the approved
image, entirely inside the container. Dependencies must already be in that
image or selected source; there is no network/package install or writable
project tree. This initial worker supports Node-based verification, not Xcode,
native Windows tools or arbitrary project environments.

Owner `GET /runs/<id>/verifications` lists the run's receipts, and
`GET /verifications/<id>` includes the exact command, image/commit/source hashes,
actual exit status, bounded stdout/stderr, cleanup status and current source
validity. Reader/reporter tokens cannot access this command/log boundary.
`POST /verifications/<id>/action` with `confirmed:true,action:"stop"` cancels
only that recorded operation. Stable request IDs never re-execute a command;
changing the request payload under the same ID fails.

## Enforced runtime and evidence

The host creates a private source snapshot (existing UTF-8/file/path/secret
checks apply), then seals files/directories read-only. The container uses UID/GID
65534, a read-only root, no network, all capabilities dropped, no privilege gain,
private PID/IPC/cgroup boundaries, default seccomp, 512 MiB memory with no extra
swap, one CPU, 64 PIDs and 256 file descriptors. `/tmp` is a bounded 64 MiB
noexec/nosuid/nodev tmpfs. There are no additional mounts or inherited server
credentials. The host inspects the actual container identity/configuration before
starting it and refuses weakened/unverifiable settings. Docker Engine API v1.45
is used over the configured Unix socket; unsupported engines fail closed.

Only one verification runs at a time, with at least 1 GiB available host RAM and
a 30-second default execution budget (bounded constructor maximum five minutes).
Pause/stop and timeout fence late results even if an adapter ignores abort.
Output is bounded to 128 KiB; daemon logs use one 1 MiB local-driver file with
compression explicitly disabled (required for a single-file limit). No model text
can supply a passing result. Exit zero, no OOM and matching current selected
source hashes are required for `passed:true`. Later source edits make
`validForCurrentSource:false`; old passing evidence is never silently applied to
new code. A chosen command's successful exit proves that command on that source
snapshot, not unrelated tests or final project acceptance.

Coding observations include up to three recent matching host test receipts;
manager reports expose persisted exit/hash evidence separately from model reports
and omit command output. Tasks remain in review. Source fingerprints do not change
merely because an identical test was rerun, preventing artificial progress loops.

## Crash and cleanup

SQLite stores intent, unique container name, source/image IDs and deadline before
execution, and container ID before starting. An uncertain create/start/wait is
never replayed. Cleanup inspects exact name, ID when known, image, run/operation
labels, command, mounts and constraints before killing/removing a container.
Only service-generated snapshot directories beneath the private root are removed;
no source/worktree deletion, Docker prune or arbitrary container removal exists.

With the same protected environment, the independent `local/watchdog.mjs`
stops verified expired/paused-project containers and cleans snapshots even when
the request server has crashed. It never starts a command. Failed cleanup stays
uncertain and blocks another verification until independently resolved. Server
shutdown also cancels owned operations. A daemon outage is an explicit incomplete
cleanup, never evidence that a process stopped. Keep watchdog and server under
separate OS supervision as described in the deployment docs.

## Acceptance

Local controlled-runtime tests cover schema/isolation refusal, log framing and
UTF-8/output bounds, exact snapshots and idempotency, nonzero exit/stale source,
ignored cancellation, uncertain cleanup, independent DB observation and HTTP
scope separation. These tests are not proof of real container isolation.

The same acceptance file can run from Windows PowerShell after resolving the
preloaded image: set `$env:RED_LOOP_TEST_DOCKER_IMAGE` to its immutable digest,
then run `node --test tests/integration/docker-verification.mjs`. It checks the
native Windows named-pipe/path controller and the isolated Linux guest separately;
this does not certify native Windows/Xcode tool execution inside a Linux image.

The Linux CI step separately preloads an official image, resolves its digest and
executes `tests/integration/docker-verification.mjs` without skips. It checks
actual nonroot identity, seccomp/capabilities/privilege flags, kernel cgroup limits,
network denial, excluded secrets/Git/DB/socket, real passing/failing exit status,
timeout kill and independent watchdog recovery after an abruptly exiting host
process leaves a real container running. Remote execution evidence must be
observed before claiming this acceptance passed.

Actual Windows Desktop evidence: the isolated passing-command/resource case and
the independent watchdog after abrupt host exit passed in a real Windows run.
The corrected direct-exit/observed-live-timeout case passed in its targeted
follow-up. All three scenarios therefore have Windows-host evidence; see
[test-report.md](test-report.md) for the exact execution scope. Native Windows
build-tool execution and Windows boot/login acceptance remain separate work.
At `562e943`, the complete Linux CI container step also passed 3/3 without skips;
both Windows/Linux unit jobs passed. The Windows laptop's final full Node suite
passed 301/301. Keep Docker Desktop in the configured engine mode while work is
active; a daemon outage/change needs explicit recovery, never a command replay.

Primary references: [Docker Engine API](https://docs.docker.com/reference/api/engine/version/v1.45/),
[Docker container isolation/resources](https://docs.docker.com/engine/containers/run/),
[rootless Docker](https://docs.docker.com/engine/security/rootless/).
Windows transport references: [Docker Desktop Engine API connection](https://docs.docker.com/desktop/troubleshoot-and-support/faqs/general/),
[Node Windows named pipes](https://nodejs.org/docs/latest-v22.x/api/net.html#ipc-support).
