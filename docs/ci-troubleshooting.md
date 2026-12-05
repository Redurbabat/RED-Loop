# GitHub Actions: diagnosis and recovery

Status as of **29 November 2026**: GitHub Actions recovered; Cloudflare Preview configuration correction verified at `d4e10ec`. Historical tracking issue: [#9](https://github.com/Redurbabat/RED-Loop/issues/9).

## Current evidence

P0 commit `d4e10ec42d954e32abf0cbb38cddabdf4025c43a` passed
[full validation](https://github.com/Redurbabat/RED-Loop/actions/runs/46267299584),
[local Windows/Linux](https://github.com/Redurbabat/RED-Loop/actions/runs/46267299501),
[Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46267299488) and
[Workers Preview](https://dash.cloudflare.com/56cd8e4d7cd66574a2d4c05a8a642afe/workers/services/view/red-loop/production/previews/feat-local-orchestrator-v2/builds/0e78afe3-421b-4250-9470-bc2a6c5f9e38).
This verifies the actual preview configuration fix; production was not deployed.

Baseline `55db0c0e4f7131853ba18bbc6c6adfbf5347d3cc` has passing [full validation](https://github.com/Redurbabat/RED-Loop/actions/runs/46265640471) with successful named steps for web/browser, Windows and iOS simulator/archive. [Local server Windows/Linux](https://github.com/Redurbabat/RED-Loop/actions/runs/46265640525) and [Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46265640433) also passed. The old missing-runner diagnosis below is historical, not an active source failure.

The actual [Cloudflare preview build](https://dash.cloudflare.com/56cd8e4d7cd66574a2d4c05a8a642afe/workers/services/view/red-loop/production/builds/89371bac-69af-4bfa-a45b-1e1b937874ea) was inspected in the signed-in dashboard. `npx wrangler preview` exits because `wrangler.toml` has no `previews` block. Build command is unset, so a clean checkout also needs an asset build. The correction adds `[build] command = "npm run build"`, preview `JOBS` and `AI` bindings. The existing migration stays top-level; there is no `script_name` pointing at production. No production deployment was requested or performed.

[Cloudflare Preview configuration](https://developers.cloudflare.com/workers/previews/configuration/) and [resource isolation](https://developers.cloudflare.com/workers/previews/resources/) document this placement. Preview URLs are public; no owner credentials or production secrets are added. Cloud job operations still require a separately configured preview token. A dry run validates packaging, not remote deployment or live authentication. Additional account-side errors remain possible and require the next build's actual logs.

Local Windows baseline: `node --test tests/local-orchestrator.test.mjs` passed 29/29. The restricted execution sandbox initially blocked five loopback/subprocess tests; the same unchanged tests passed with authorized local network access. Do not change assertions to accommodate sandbox denial.

## Historical evidence (8 November 2026)

RED Loop's `RED Loop validation` workflow has repeatedly reported `failure` for **both** its GitHub-hosted `web` (Ubuntu) and `ios` (macOS) jobs. In the connected GitHub API, the returned job records contained **no step details** and **no logs URL**; downloading job logs returned `404 BlobNotFound`. A retry of the failed jobs was accepted and immediately failed in the same way.

- [Workflow run 42433729624](https://github.com/Redurbabat/RED-Loop/actions/runs/42433729624): original web/iOS failures, followed by a rerun with newly allocated failing jobs 128588917936 and 128588918100. No exposed logs or steps in either attempt.
- [Workflow run 42425356191](https://github.com/Redurbabat/RED-Loop/actions/runs/42425356191): earlier identical failure pattern.
- Historical Pull Requests 4, 5, 7 and 8 have not supplied reliable step-level CI evidence from GitHub Actions.

**Unknown:** Whether this is an account billing/usage limit, Actions settings, runner capacity, workflow-validation problem or another GitHub-side failure. No individual source/test failure can be inferred from absent logs. Do not claim the release is validated.

## Maintainer triage (requires repository/account access)

1. Open the workflow run in GitHub **Actions**. Inspect any validation banner or job allocation message at the top of the run page and the job graph. This may include information not exposed through the connector.
2. Check **Settings → Actions → General** for disabled workflows or policies blocking GitHub-hosted runners, and verify that the repository is allowed to use `actions/checkout`, `actions/setup-node`, and `actions/upload-artifact`.
3. Review the account or organization **Billing & licensing** / GitHub Actions usage and budget alerts. GitHub documents Actions failures from exhausted budgets or storage. Do not change spending limits without owner approval.
4. If jobs start but diagnostics remain insufficient, use **Re-run jobs → Enable debug logging** in the GitHub UI. Check runner allocation and `Set up job` output. A CI tool cannot fix a runner that is never assigned.
5. Once runners work, verify **both** web and iOS jobs with named step outcomes and logs. Confirm that a subsequent push-to-main run also executes.

References: [Troubleshooting workflows](https://docs.github.com/en/actions/how-tos/troubleshoot-workflows), [Using workflow logs](https://docs.github.com/en/actions/how-tos/monitor-workflows/use-workflow-run-logs).

## Local fallback, not a substitute for CI

With Node.js 22+ and package dependencies:

```sh
npm ci
npm run build
npm run check
npm test
npm run dry-run
npx playwright install --with-deps chromium webkit
npm run test:browser
```

For iOS, use macOS with Xcode and an available simulator:

```sh
bash scripts/ios-ci.sh
```

The workflow now exposes each web phase separately, emits a job summary when the runner executes, preserves test artifacts and triggers on pull requests, manual dispatch and pushes to `main`. If runners never start, no step-level summary can be generated; the maintainer must first resolve the upstream Actions issue.

Do not confuse a successful Node unit test run with a physical device check, a GitHub merge with successful CI, or a Wrangler `--dry-run` with a Cloudflare deployment. Deployment and native signing remain separate.

## Minimal independent runner probe

File: [`.github/workflows/runner-probe.yml`](../.github/workflows/runner-probe.yml). Triggered when that workflow file changes in a pull request, or manually through **Actions → Runner allocation probe → Run workflow** on the default branch. It runs a single Ubuntu job with two simple shell steps: **no checkout, no npm dependencies, no Xcode, no third-party actions, and no secrets**. The first step prints `RED_LOOP_RUNNER_PROBE_STARTED`.

Interpretation:
- **Probe never reaches its first step (no steps or logs)**: the issue cannot be attributed to the RED Loop build/test commands, because the probe does not execute them. Investigate workflow validation, repository/account Actions permissions, billing and runner allocation in the GitHub UI.
- **Probe passes, full workflow fails**: runner allocation works at least for Ubuntu; inspect the named stages of the full web job. This does not validate the macOS runner.
- **Probe step runs but fails**: read that job's exact shell/runner error before making any workflow changes.

This probe deliberately does **not** validate application behavior, iOS compilation or deployment. Do not close [issue #9](https://github.com/Redurbabat/RED-Loop/issues/9) based solely on a successful probe.

### Independent probe result — 8 November 2026

The standalone [runner probe run **42435762093**](https://github.com/Redurbabat/RED-Loop/actions/runs/42435762093) **failed**. Job `128594130349` (`Ubuntu runner allocation (no checkout)`) reported `status=completed`, `conclusion=failure`, but **`steps=null` and `logs_url=null`**. Its job-log request returned **HTTP 404 `BlobNotFound`**.

The same pull request also triggered [normal validation run **42435762053**](https://github.com/Redurbabat/RED-Loop/actions/runs/42435762053); **both web and iOS jobs failed with null step/log metadata**.

**Interpretation:** Since the minimal probe contains no checkout, npm, native compile, third-party actions, secrets or project code, these activities cannot explain why *that independent job* failed before visible steps. This is stronger evidence for investigating GitHub Actions account/repository policy, workflow processing or runner provisioning, **not proof of a specific billing or runner failure**. Maintainer access to the GitHub UI/organization billing is required to identify and repair the cause. Full RED Loop CI remains blocked; no deployment is verified.
