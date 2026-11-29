# RED LOOP Local – v2 foundation

The master mission's durable agent queue/runner and independent watchdog extend
this manual foundation. See [automation setup, API and boundaries](automation.md).
Automatic execution is separately opt-in and never grants coding or merge
authority to a text-only model response.

Official manager planning, repository registration, actual isolated worktrees
and the official MCP SDK transport are documented in
[manager-workspaces.md](manager-workspaces.md). Remote OAuth is still separate.

An isolated local Node.js 22.16+ service. Existing browser extension, Android/iOS, Cloudflare and cloud-job behavior are unchanged. No automatic message sending, browser scraping, credential extraction, remote control of normal ChatGPT conversations or automatic merging is added.

## Start on Windows or Linux

Use Node.js 22.16 or later. Clone the repository and switch to the local orchestrator branch during preview. Generate a random token (do not commit or paste it into chats):

PowerShell:
```powershell
$env:RED_LOOP_LOCAL_TOKEN = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run local:server
```

Linux/macOS:
```sh
export RED_LOOP_LOCAL_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
npm run local:server
```

Keep the token privately. Open http://127.0.0.1:8790 and enter it. The dashboard keeps the token in memory. Default bind: loopback only. Optional environment variables: RED_LOOP_LOCAL_PORT, RED_LOOP_LOCAL_DB, RED_LOOP_GITHUB_TOKEN (read-only repository access), RED_LOOP_LOCAL_ALLOWED_HOSTS (explicit trusted reverse proxy host, comma separated). For access from another device use an authenticated private HTTPS reverse proxy (e.g. private Tailscale Serve), not public HTTP or Funnel. Configure the exact Host if forwarded; no public exposure is supported. Remote device acceptance remains pending.

SQLite lives in ignored red-loop-local-data/. Keep private backups; stop the server before copying the database directory. Do not share the database (contains private links and tasks). On restart the previous state is preserved, but no external actions resume automatically. An active task can be reviewed or reopened explicitly; no blind retry. For a system service use a private OS account and OS-managed secrets; installation as a native service is not included in this preview.

## Job flow

Register a private chat link (optional), create a job with repository/branch and 1–500 tasks with explicit acceptance criteria. Jobs start paused. Start selects no tasks until the user requests the next task. Priority and dependency order are enforced; duplicate titles, duplicate keys and cycles are rejected. Prepared messages are copied into the chat manually. Report a task, inspect GitHub evidence, then manually approve it. A report alone never counts as completion. A blocked task needs explicit reopen. A stopped/completed job is terminal. Revision checks prevent stale clients overwriting newer state. Limits: 200 chats, 100 jobs, 500 tasks/job and 10,000 recent audit events. This is a single-owner local preview.

GitHub evidence checks the branch commit, check runs and commit status, optionally a PR, and records observed data with exact SHA. It does not certify that a task's acceptance criteria are met or that a PR is safe to merge. Partial API results are marked. Token optional for public repositories.

## API and MCP

All /api/v1/* routes require the local Bearer token; no cross-origin access by default. GET chats/jobs/jobs/:id/status; POST chats, jobs, jobs/:id/action, jobs/:id/next, jobs/:id/github, jobs/:id/tasks/:taskId. Status path is /api/v1/status. Mutations of existing jobs require the latest revision. The server never contacts ChatGPT.

The local stdio adapter (npm run local:mcp) exposes list/get/chat-list by default. Set RED_LOOP_MCP_WRITE=1 only in a trusted local client to enable registration, paused job creation and reporting. Explicit confirmation is required in the client flow; confirmed=true is an assertion, not independent proof of human consent. Manual approval, start/pause/stop and GitHub checks remain in the local UI/API. Use the separate scoped token described below in the client's private environment. No supported remote OAuth/ChatGPT MCP endpoint exists in this preview; the adapter is a separate local integration, not an implementation of the future universal RED MCP. No new dependency on a remote AI model.

## Test

```sh
node --test tests/local-orchestrator.test.mjs
npm test
```

Tests cover persistence, recovery, task ordering and manual approval, stale revisions, duplicates and cycles, blocked work, authenticated HTTP, GitHub stub evidence, and MCP read-only defaults. Real GitHub token access, private proxy, physical iPhone, RED ID, notification delivery, Windows service installation and 24-hour hardware acceptance are separate release gates.

## Optional automatic GitHub monitoring and inbox

Set RED_LOOP_GITHUB_POLL_SECONDS=300 (minimum 300, maximum 86400) and supply a private read-only RED_LOOP_GITHUB_TOKEN. Default off. Each tick checks at most three due ready jobs, shares the three-job concurrency guard with manual checks, stops on provider errors, waits an hour on 403/429, never resumes stopped/paused work, and does not approve tasks. The local dashboard shows persisted review/blocker/completion events and can opt into generic browser notifications while it remains open. No native iPhone push or delivery while the dashboard is closed is provided.

## 24/7 host setup

Linux: use the example user systemd unit in local/deploy/ after editing the working directory and providing a private environment file. Enable lingering only if you deliberately want the account's service to run without a login. Windows: use Task Scheduler with a dedicated non-admin user, a private launcher loading a protected environment file, and the exact Node executable; set restart-on-failure and do not run concurrent instances. The OS configuration and actual 24-hour host test remain manual acceptance gates.

## Duplicate prevention and integration boundaries

Use a stable requestId when retrying job registration. The same normalized payload and request ID return the existing job; a different payload with the same ID is rejected. The MCP write tool requires this ID. Only one job can be ready for the same repository/branch. Paused jobs are not proof that external edits have stopped; users must check external editors before assigning the branch to another job. For independent work use separate branches.

RED ID pilot PR #34 is separate and provides identity:read only. It cannot authorize local workspace modifications. The local service keeps its independent bearer credential. A remote RED MCP bridge requires an explicitly approved app scope, proper remote authorization, a private route and client acceptance testing; do not treat the local stdio adapter as a ChatGPT OAuth endpoint.

## Scoped MCP credentials

The owner token is reserved for the private dashboard and manual approvals. Generate independent random RED_LOOP_READ_TOKEN and RED_LOOP_REPORT_TOKEN values (each at least 32 characters); configure them on the server and only the appropriate value in the MCP client environment. The local MCP adapter uses the read token by default and the reporter token only when RED_LOOP_MCP_WRITE=1. The server enforces these privileges independently of tool descriptions: a reader cannot write; a reporter can register paused jobs/chats and report or block active tasks but cannot start, select, approve, reopen, stop or check GitHub. Never provide the owner token to an AI client. This is a single-owner scoped local interface, not remote OAuth.

## Optional local AI and verified backup

Set RED_LOOP_OLLAMA_MODEL to an already installed local model (for example qwen3:4b). The server contacts only the fixed loopback Ollama endpoint on port 11434, on explicit owner confirmation. It sends the task goal and at most 30 open task titles/states/priorities; never chat links, credentials or repository file contents. Model output is unverified advice, not execution or approval. One request at a time, 90-second timeout, bounded context and response. Default off. Actual model availability and performance require a host test.

For a consistent SQLite snapshot while the server runs: npm run local:backup -- path/to/private-backup.sqlite . The command checks database integrity, refuses an existing destination and publishes only after validation. Store backups in a protected, preferably encrypted directory outside the repository. The file is not encrypted by this command. To restore, stop the server, preserve the original DB and WAL separately, point RED_LOOP_LOCAL_DB to a copy of the verified snapshot and test before resuming. Never overwrite a live SQLite file.

## Quick local setup and emergency pause

Run npm run local:setup once to generate the ignored private local.env with three independent credentials. Then npm run local:configured loads that file and starts the loopback service. Existing configurations are never overwritten. Node process environment values can override env-file defaults; avoid stale exported values. On Windows restrict the file's ACL to the dedicated user; mode 0600 is enforced on POSIX. Do not share the owner token with an AI client.

The dashboard's confirmed Pause All action atomically pauses every ready job, preserving active task records. It does not terminate ChatGPT, editors, other processes or previously submitted external actions. Resume only after checking external activity. No automatic global restart is provided.

Use a locally installed offline Ollama model and disable Ollama cloud features (OLLAMA_NO_CLOUD=1 on the Ollama server, verify your version). RED LOOP only makes a loopback request; it cannot enforce the separate Ollama process's network configuration. Cloud-named models are rejected as an additional precaution, not proof of offline execution.

## Priority 1: Claude Code / Codex chat handoffs

The local stdio MCP adapter now exposes loop_prepare_new_chat, loop_prepare_message, loop_prepare_continue, loop_list_chat_actions and loop_get_chat_action. The reporter credential plus explicit confirmation is required to queue a request. Use a unique stable requestId per intentional action. Normal ChatGPT requests are durable manual handoffs, not actual external chat creation or automatic message delivery. The owner opens the target in the dashboard, copies the message, sends it personally and can acknowledge or cancel. For a new chat supply its resulting private conversation URL when acknowledging. Status user_reported_sent is not an independent delivery receipt. Never interpret a pending handoff as a sent message. No remote browser access or ChatGPT authentication is introduced.

## Direct local chat execution (Priority 1)

Optional RED_LOOP_CHAT_MODEL enables independent RED LOOP conversations backed by the fixed loopback Ollama endpoint; default off. Configure a locally installed model, disable Ollama cloud features, and provide the scoped reporter token only to trusted MCP clients. Tools: loop_create_local_chat, loop_send_local_message, loop_continue_local_chat, loop_list_local_chats, loop_get_local_chat, loop_control_local_chat. Create returns the local session ID; send/continue executes one real model turn and returns its stored response. Stable request IDs prevent repeating a submitted turn. Pausing interrupts local generation; restarting the server marks interrupted requests without automatic replay. Maximum 50 sessions, 20 turns per session, bounded context/output and two concurrent requests. Results are model output, not independently verified task execution. No shell, browser, external ChatGPT control or quota bypass. Local Ollama live acceptance is still required.

## Claude Code and Codex connection (local machine)

Start the local RED LOOP service first. For read/write MCP tools configure the scoped reporter credential in the client process environment (RED_LOOP_REPORT_TOKEN), RED_LOOP_MCP_WRITE=1, and RED_LOOP_LOCAL_PORT=8790 if using the default port. Never expose the owner token or the entire owner configuration file to the agent. For read-only tools use RED_LOOP_READ_TOKEN and omit RED_LOOP_MCP_WRITE. Use OS/private configuration to inject the appropriate token; do not place real tokens in command-line history or version control.

Claude Code: `claude mcp add --transport stdio red-loop -- node /absolute/path/RED-Loop/local/mcp.mjs` (launch the client with the scoped environment), then `claude mcp list` and `/mcp`. See https://code.claude.com/docs/en/mcp .

Codex: local configuration example (replace the path and use your private environment):

```toml
[mcp_servers.red_loop]
command = "node"
args = ["/absolute/path/RED-Loop/local/mcp.mjs"]
env_vars = ["RED_LOOP_REPORT_TOKEN", "RED_LOOP_MCP_WRITE", "RED_LOOP_LOCAL_PORT"]
tool_timeout_sec = 120
```

See https://developers.openai.com/codex/mcp . A local client must be running on the same machine as the service; cloud clients require a separate authenticated remote transport. First run list tools, then create a local chat, send one message, read the result, continue once, and pause. A separate normal ChatGPT request remains pending until manually sent. The CI subprocess test uses the actual stdio adapter and HTTP server with a fake model; actual Claude/Codex registration and live Ollama remain device acceptance gates.

## Official ChatGPT plan provider (experimental, opt-in)

This provider uses the public Sign in with ChatGPT open-source/local-hosted integration documented at https://developers.openai.com/siwc/token-sharing-open-source . It does not access normal ChatGPT conversations or use undocumented endpoints. Availability depends on the account, app registration and plan permissions. Stop RED LOOP before managing the single local OAuth profile. From the computer running RED LOOP, run `npm run local:chatgpt:login`, open the printed authorization URL locally, verify the account and approve plan use. The loopback callback uses PKCE, state, nonce and verified RSA ID-token signatures. Credentials stay in the ignored private local-data directory, not MCP or browser storage. On Windows restrict file ACLs. Run `npm run local:chatgpt:models` to list eligible models. In private local.env set RED_LOOP_CHATGPT_PLAN_MODEL to an allowed slug and leave RED_LOOP_CHAT_MODEL unset. Start RED LOOP. The same managed-chat MCP tools then use this provider. The official endpoint is https://api.openai.com/v1/responses with store=false, stream=true; the local session supplies history, no hosted tools. No API-key fallback, retries or quota bypass. A usage-limit failure pauses the affected session. Account/provider changes cannot resume a session under a different identity. Plan allowance/credits are controlled in ChatGPT Settings > Usage; disable extra credit use if you do not want it. Disconnect RED LOOP in ChatGPT settings to revoke authorization, then remove the local profile with the server stopped. The master mission identifies the existing account connection, model discovery and MCP communication as practically tested. This work preserves that baseline and has not reauthorized/copied credentials or performed new live model calls. The preview supports a single active OAuth profile and one configured chat provider, not a commercial remote-hosted integration or automated browser control.
