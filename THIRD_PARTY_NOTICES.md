# Third-party dependency record

This task copies no upstream application source. Official packages are referenced
through npm and pinned in package-lock.json; retain their bundled license and
NOTICE files when distributing installed packages or a container image.

| Package / upstream | Version selected | License / terms |
| --- | --- | --- |
| @openai/codex-sdk | 0.172.0 | Apache-2.0; OpenAI copyright and bundled notices apply |
| @anthropic-ai/claude-agent-sdk | 0.3.332 | Anthropic Commercial Terms; LICENSE.md and component licenses apply; no claim of MIT licensing |
| @modelcontextprotocol/server | 2.4.0 | Apache-2.0 package; upstream licensing transition retains MIT for applicable original contributions |
| @modelcontextprotocol/client | 2.4.0 | Same upstream licensing transition; preserve package notices |

Transitive dependencies (including any legacy MCP SDK used internally by coding
SDKs) keep their own licenses. Installation is not a grant to reuse account
credentials beyond the provider's supported integration. Actual provider
authentication must use official documented interfaces and owner-authorized
accounts. Existing `vendor/userscripts/` GPL-3.0 material remains a separate
pre-existing snapshot; it is not incorporated into this local service.

See INTEGRATIONS.md for references excluded from runtime or source reuse,
including amux's Commons Clause restriction and Cockpit's component licenses.

Optional container verification uses the separately installed Docker Engine or
Docker Desktop and a separately preloaded official Node image. No Docker runtime,
Desktop binary or image contents are vendored in this repository. Their own
licenses/subscription terms and bundled component notices apply; review them
before distributing a derived image or installer. Runtime API calls cannot pull
images or accept license/subscription terms. The CI/laptop acceptance records
the actual immutable image digest, not a claim that a mutable tag is a release.

### CopilotKit OpenBot
Copyright (c) 2026 CopilotKit, MIT. Source: https://github.com/CopilotKit/OpenBot/tree/5a0149c6f690a244070fd9e18ab48d537a75c9ab/shared/retry-wait.ts. Original and complete license in vendor/openbot/; adapted JavaScript in local/retry-wait.mjs. No proprietary Intelligence component is included.