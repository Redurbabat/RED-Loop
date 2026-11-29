# RED LOOP Local – v2 foundation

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

The local stdio adapter (npm run local:mcp) exposes list/get/chat-list by default. Set RED_LOOP_MCP_WRITE=1 only in a trusted local client to enable registration, paused job creation and reporting. Explicit confirmation is required in the client flow; confirmed=true is an assertion, not independent proof of human consent. Manual approval, start/pause/stop and GitHub checks remain in the local UI/API. Use the same local server token in the client's private environment. No supported remote OAuth/ChatGPT MCP endpoint exists in this preview; the adapter is a separate local integration, not an implementation of the future universal RED MCP. No new dependency on a remote AI model.

## Test

```sh
node --test tests/local-orchestrator.test.mjs
npm test
```

Tests cover persistence, recovery, task ordering and manual approval, stale revisions, duplicates and cycles, blocked work, authenticated HTTP, GitHub stub evidence, and MCP read-only defaults. Real GitHub token access, private proxy, physical iPhone, RED ID, notification delivery, Windows service installation and 24-hour hardware acceptance are separate release gates.
