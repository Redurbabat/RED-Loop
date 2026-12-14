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
