# Integration review — 29 November 2026

All 15 requested repositories returned successful GitHub repository metadata;
none was archived or disabled at inspection. Local README, manifest and license
files in `RED-Dependencies` were inspected read-only. GitHub license detection is
not a legal conclusion: several return NOASSERTION/null despite license text.
No external source code has been copied into RED LOOP by this work.

`INTEGRATE` means an external service/protocol boundary; `DEPENDENCY` means an
official packaged library/CLI; `REFERENCE` means design/source study without
import; `REJECT` means exclude as product code/dependency. These are decisions,
not claims that the integration is already implemented. Resource comments are
architectural estimates, not measured RAM/CPU benchmarks.

| Repository | Decision | Architecture / overlap | License observed | Windows / Linux | Dependencies and resource implications | Integration boundary / principal risk |
| --- | --- | --- | --- | --- | --- | --- |
| [Paseo](https://github.com/getpaseo/paseo) | REFERENCE | TS daemon, agent/provider adapters and mobile UI; considerable orchestration overlap | Apache-2.0 plus third-party components in LICENSE; API says NOASSERTION | Provider-dependent; Linux daemon, Windows provider/process behavior requires tests | TS workspace plus app/CLI packages; avoid importing whole UI/runtime | Study lifecycle/event transport; remote pairing and process permissions need independent review |
| [Symphony](https://github.com/openai/symphony) | REFERENCE | Specification plus Elixir orchestrator, isolated workspaces and work tracking | Apache-2.0 | Linux reference runtime; Windows behavior not established | Elixir/OTP and issue tracker; extra runtime not needed for SQLite Node core | Use specification as reference; do not inherit automatic landing/merge policy |
| [Happy](https://github.com/slopus/happy) | REFERENCE | Server, CLI, mobile clients and encrypted remote sessions | MIT | Platform/provider-dependent; clients include iOS/Android | Multiple services and build toolchains; avoid second control plane | Study durable sessions/pairing; verify end-to-end key handling, do not reuse subscription assumptions |
| [Happy Desktop](https://github.com/slopus/happy-desktop) | REFERENCE | Desktop harness and web UI over coding providers | MIT | Desktop Windows/Linux documented in README | Node >=24, pnpm >=10.28.1; desktop footprint unnecessary on headless server | Session UX reference; keep RED LOOP native app and server independent |
| [amux](https://github.com/mixpeek/amux) | REJECT | Rust + SQLite + tmux multi-agent control plane, very high overlap | MIT **plus Commons Clause**, not unrestricted MIT | README targets macOS/Linux; native Windows not demonstrated | Rust and tmux 3.2+; separate daemon and terminal sessions | Exclude source/dependency due restrictive license/product overlap; no remote install-script execution |
| [Vibe Kanban](https://github.com/BloopAI/vibe-kanban) | REFERENCE | Rust executor/worktree crates plus TS UI | Apache-2.0 | Cross-platform paths exist; actual host tests still needed | Rust and JS build chains; larger than required headless core | Study worktree/process supervision; do not expose its MCP control surface automatically |
| [Codex](https://github.com/openai/codex) | DEPENDENCY | Rust CLI; official TS SDK spawns CLI with JSONL events, resume and structured output | Apache-2.0; packaged third-party notices still apply | Windows/Linux supported; sandbox behavior platform-dependent | Official `@openai/codex-sdk` / CLI; model limits external, each active process costs resources | Explicit cwd, environment allowlist, supported sandbox, bounded run, separate auth; no arbitrary inherited owner tokens |
| [Claude Agent SDK](https://github.com/anthropics/claude-agent-sdk-typescript) | DEPENDENCY | Official wrapper around Claude Code; sessions, tools and hooks | Anthropic Commercial Terms / LICENSE.md, **not MIT** | Official runtime support and sandbox availability must be checked on target | `@anthropic-ai/claude-agent-sdk`, coding process and account/API limits | Use packaged interface only; no vendored code; verify permitted account authentication and tool permissions before enabling |
| [DBOS](https://github.com/dbos-inc/dbos-transact-ts) | REFERENCE | Durable TS workflows backed by PostgreSQL | MIT | Node >=20; PostgreSQL required by inspected SDK | `pg`, commander, superjson, YAML; PostgreSQL is extra memory/ops state | Retry/idempotency reference; do not replace required SQLite or blindly retry ambiguous effects |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | DEPENDENCY | Official v2 server/client/core packages; protocol transport and validation | Apache-2.0 transition, some original MIT contributions, docs CC-BY-4.0 | Node >=20, Windows/Linux | Stable v2 inspected local server package 2.4.0, Zod/core dependencies; do not assume old v1 imports | Replace hand-written framing compatibly; authorization resource/audience/scope validation remains RED LOOP responsibility |
| [GitHub MCP Server](https://github.com/github/github-mcp-server) | INTEGRATE | Go server, remote MCP and toolsets | MIT plus platform dependency notices | Go executable Windows/Linux; container optional | Separate binary/remote endpoint; avoid embedding Go server into Node process | Minimal repository/tool permissions; no merge/force-push/admin tools in worker scope; current /v2 module-path/tag caveat in README |
| [Tailscale](https://github.com/tailscale/tailscale) | INTEGRATE | WireGuard-based daemon/CLI, OS networking | BSD-3-Clause for inspected repo; hosted control plane separate terms | Native Windows/Linux; separate mobile apps | Persistent network daemon; no local model memory needs | Private tailnet/admin HTTPS only, ACLs/device trust; no public Funnel or owner API exposure |
| [Cockpit](https://github.com/cockpit-project/cockpit) | INTEGRATE | Linux session/system administration, Python bridge and web packages | README: LGPL-2.1-or-later and GPL-3.0-or-later by component | Linux server; Windows can use browser, no Windows host service assumed | Distro packages/systemd; optional on-demand service rather than duplicated RED UI | Separate private admin session; never pass privileged Cockpit cookies/tokens to coding agents |
| [ntfy](https://github.com/binwiederhier/ntfy) | INTEGRATE | Go HTTP pub/sub, cached messages and push | Dual Apache-2.0 / GPLv2, plus sound/asset notices | Linux host practical; Windows hosting not validated | Separate service/storage; optional push upstream for iOS | Authenticated private topics, generic payloads; never publish project text/secrets to public ntfy.sh |
| [ntfy iOS](https://github.com/binwiederhier/ntfy-ios) | REFERENCE | Swift iOS notification client | MIT | iOS builds need macOS; not a server dependency | Swift/Xcode, APNs/FCM delivery configuration | Self-hosted iOS delivery may involve upstream wake-up relay; background refresh is not dependable. Do not promise private native push without delivery tests |

## Maintenance and implementation selection

All inspected upstreams were available, but activity alone does not prove stable
APIs. Pin exact official package versions when adopting, preserve notices, and
run compatibility tests before updates. Preserve local auth/model discovery;
CLI auth and MCP remote OAuth are different credentials and audiences.

The first implementation uses Node's existing SQLite/runtime and explicit
provider interfaces. Codex/Claude processes are optional, owner-configured
dependencies. No full repository or alternate orchestration server is installed.
Measure peak RSS, child processes, queue throughput and disk growth on Windows
and the mini-PC before setting production concurrency. Start conservatively;
number of registered agents is independent of model concurrency.

## RED ecosystem inventory boundary

Local sibling roots include Redion and RED Fit. They have not been changed.
PR #34 is an isolated RED ID identity-only pilot, not authorization for this
server. RED SDK/SSO/Vault/Backup/Update/Connect/Notify/Automation/Calendar and the
remaining named RED products need a per-repository versioned-contract inventory
before any adapter is declared functional. No services are invented from names.

Primary references: each linked upstream README/LICENSE; official
[Codex SDK](https://developers.openai.com/codex/sdk/),
[Claude SDK](https://code.claude.com/docs/en/agent-sdk/overview),
[MCP authorization](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
