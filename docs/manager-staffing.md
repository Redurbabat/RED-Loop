# Bounded manager staffing

An applied manager plan already records each task's role. The owner can authorize staffing of exact pending task IDs in one transaction: register one persistent agent per role and create bounded timer rules using the existing Always-on engine. No provider calls occur during staffing. The job remains in its previous state; starting a paused job remains a separate owner action. The existing dependency, review, grant, expiry and provider limits continue to apply.

## HTTP

GET /api/v1/manager-plans/:id/staffing returns the team and current agent/rule states (read-only reader/reporter allowed).
POST /api/v1/manager-plans/:id/staffing is owner-only and takes confirmed=true, requestId, revision, provider, taskIds (1–50 exact task UUIDs), optional intervalSeconds (default 1200, 300–86400) and expiresInHours (default 24, 1–720). First apply the reviewed plan and configure the exact manual-mode execution policy; Always-on must be enabled. Existing active/paused overlapping authorizations are rejected. One staffing team per applied plan; repeated request IDs are idempotent, and follow-up individual rules use the existing owner UI.

The scheduler dispatches bounded review tasks, not source edits or code execution. No arbitrary new tasks, automatic approval, automatic GitHub publication, or account-wide cost-cap claim. Native dashboard team management and a real provider test remain follow-up work.
