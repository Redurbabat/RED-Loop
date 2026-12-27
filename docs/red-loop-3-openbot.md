# RED Loop 3.0 – independent OpenBot-inspired workspace

Upstream reference: https://github.com/CopilotKit/OpenBot at 5a0149c6f690a244070fd9e18ab48d537a75c9ab, cloned separately on REDHome. Root template MIT (retain copyright and permission notice when copying). OpenBot backend images and CopilotKit Intelligence separately governed; user's license reported, exact scope not inspected. No upstream code, image, key or credential imported into this commit.

## First increment: mobile control
Open /mobile on the existing RED Loop local server after deploying this branch. Responsive phone/desktop UI uses existing jobs and agents. Reader token shows minimal summary; owner token enables start, pause, stop, task titles and global pause. Server revision and authorization checks remain authoritative. Tokens stay in volatile page memory, cleared on disconnect/pagehide. Refresh every 15 seconds while visible. Job 'ready' means eligible, not proof an agent is executing. No model calls added.

Use a private Tailscale HTTPS route, with the exact allowed host configured if needed. Never use Funnel or public port forwarding. Deployment must be coordinated with existing services and backups. Do not expose owner token to agents. Physical iPhone/Android acceptance pending. No service replaced by this branch.

## Parity backlog
- P0: pinned OpenBot feature/license inventory; audit reusable MIT UI and AG-UI components; preserve durable scheduler, scoped permissions, evidence and official model adapters.
- P0: mobile control, live events and private authenticated device route. Native iOS and Android parity after browser acceptance.
- P1: agent workspaces, memory, learning, skills, permissioned MCP, isolated computer/browser execution, approvals, audit and recovery.
- P1: Atlas film tools and technical review; human publication approval. Optional licensed OpenBot transitional adapter.
- P2: notifications, artifact viewer, native packaging, offline and restart acceptance. No mandatory CopilotKit dependency at final independent release.

Tests: node --test tests/local-mobile-v3.test.mjs tests/local-mobile-summary.test.mjs.

## REDHome verification
Three mobile tests passed. Combined regression: 57 passed, one existing stdio MCP child-process timeout; the same timeout reproduced on the unchanged v2 baseline 30eabf4. No production deployment or physical phone test.

## Mobile gateway deployment
A separate loopback-only gateway on 8795 forwards only mobile status, reader summary, owner job/agent views, and revision-checked start/pause/stop/pause-all to the existing backend on 8791. No second runner or database. Existing owner/read tokens remain required and are not stored by the gateway. Other API routes are rejected. Tailscale Serve HTTPS 8445 is tailnet-only; existing routes were preserved. Actual HTTPS checks: mobile 200, anonymous API 401, reader summary 200, owner jobs 200. Four mobile tests passed. Production job mutations were not performed; test fixtures only. Physical phone and reboot acceptance pending. Disable just this route using tailscale serve --https=8445 off; the gateway process was started separately and is not a verified boot service.

## RED Memory v1 and first OpenBot port
Owner-curated project memories support decisions, facts, lessons and preferences with source labels, persistent SQLite storage, literal search, confirmed removal and idempotent creation. Owner-only API; not yet connected to agent context or mobile UI. Memory content is private, not encrypted by this module; backups may retain deleted records. Tested with isolated databases, not production.
First MIT component: CopilotKit/OpenBot shared/retry-wait.ts at 5a0149c6f690a244070fd9e18ab48d537a75c9ab. Original source and MIT license retained in vendor/openbot; JavaScript adaptation local/retry-wait.mjs. Gateway uses equal jitter for at most one failed read retry, never replays mutations or retries HTTP errors. New code not yet deployed to running service. 35 selected regression tests passed on REDHome.