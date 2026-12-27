# Test evidence — 6–7 November 2026

This report distinguishes executed checks from prepared code. A browser viewport profile is not a physical device test; parsing an Xcode project is not compilation.

## Current release — 0.5.0, in-app ChatGPT view and endless mode (7 November 2026)

What was executed for this change, in a Linux container without Xcode and without an installed WebKit browser:

- **86/86 unit tests passed**, including six new cases for the shared script: endless mode continuing past the numeric limit, pause keeping the counter and Start resuming it, endless still stopping at a requested completion marker, the in-app host defaults with counter-only status reporting, an ignored foreign host object, the origin guard refusing `example.com` and `chatgpt.com.example.com`, and suspension recovery after a ten-minute frozen clock.
- **23/24 executed Chromium browser checks passed** against the real local Worker, including every packaged-extension check with the new panel (endless checkbox, Pause label, revised help text) and two new real-browser checks:
  - the loaded Chromium extension in endless mode sent **three continuations past a numeric limit of 1**, Pause then held the counter through 16 further seconds, and Start resumed the same run;
  - two conversations ran their own loops side by side in one browser with the background option, keeping separate counters and stopping at their own limits (2/2 and 3/3), which is the only way continuations keep running while a phone is locked;
  - the script injected the way the app injects it (`window.__RED_LOOP_HOST__` plus a stubbed `webkit.messageHandlers.redLoop`) came up with the work preset, endless mode and no foreground option, sent one continuation, and reported `{type:'state', running, count, endless}` with **no follow-up text and no answer text in the messages**.
  The one failure is environmental: the natural-visibility check spawns its own headed Chromium, which refuses to start as root in this container (`Running as root without --no-sandbox is not supported`). It is unchanged code and passed in the v0.3.1 run recorded below.
- **Not executed here:** the three WebKit viewport profiles (no WebKit browser installed in this container) and everything iOS. `npm run build`, `npm run check` and the Wrangler dry-run passed; the Xcode project was regenerated with the two new Swift files and the bundled script resource and parses with three targets.
- **The Swift code has not been compiled.** `ChatScript.swift`, `ChatView.swift`, `ChatNotifier.swift` and the **17 new XCTest cases** are prepared code. `ChatScriptTests.swift` (12) covers the HTTPS-only script URL, content validation of error pages and truncated downloads, cloud→cache→bundle precedence, a rejected download never replacing the cache, the bundled copy being the published script, inset clamping, panel-state parsing bounds, and the origin/navigation allowlists. `ChatNotifierTests.swift` (5) covers the stop classifier: only a finished run is announced, user-caused pauses and conversation changes stay silent, completion/question/limit are classified apart, any other stop keeps its reason and counter in the body, and an empty status is never announced. Codemagic **main → ios-preview** must run them.
- **No physical iPhone verification.** The in-app ChatGPT view has never run against the live service. Whether ChatGPT loads and stays signed in inside a `WKWebView`, and whether its bot protection accepts that view, is untested. App Store review of an app that embeds and automates a third-party service is also unassessed.
- The local notification when a run ends on its own is **prepared, not observed**. Whether iOS shows the banner, and whether the authorization prompt appears at the first Start as intended, needs a device or simulator run.
- **The Android app is prepared code and nothing about it has been built or run.** `android/` carries the Gradle project, five Kotlin sources and **29 JVM unit tests**, extended for the saved automatic options, the resume flag and the event log, covering the bridge parser and its bounds, the stop classifier, the script URL/validation/version rules, the host prologue, the user-agent fix, the origin/navigation allowlists, the conversation-title cleanup and the saved-session round trip with its rejection of foreign addresses. This container has Java 21 and Gradle 8.14.3 but **no Android SDK and no Kotlin compiler**, so not one line of Kotlin has been compiled; `npm run check` only parses the manifest and resources, confirms the permissions and service type, and verifies the bundled script matches the canonical one byte for byte. Codemagic's new `android-preview` workflow must run `scripts/android-ci.sh`.
- **First tablet run (user report):** the app builds, installs and works for the chat on screen. Two faults came back: chats nobody looks at stop sending, and runs end by themselves after a while. The first is the unwindowed-layout fault warned about below and is now addressed by parking those views in a transparent overlay window, which needs the "display over other apps" permission and falls back to manual layout without it. The second points at the manufacturer's own background limits; the app now checks notifications, that permission and battery optimisation itself and offers a button for each. **Neither fix has been observed working** — they are the next thing to try on the tablet.
- Specifically unverified on Android: whether ChatGPT loads and stays signed in inside a `WebView`, whether the overlay window gives parked chats a usable layout, and whether a foreground service plus wake lock really keeps runs going with the screen off — on Xiaomi above all, where MIUI's own restrictions decide that regardless of the code.
- No deployment was performed for 0.5.0 from this session; the user runs `npm run deploy` themselves. `/health` on the live Worker reports the previous version until then.

## Previous cloud release — 0.4.0 (7 November 2026)

- Actual Cloudflare deployment: `32d10441-eb4d-4480-b600-71c83a522666` at [RED Loop](https://red-loop.redurbabat7.workers.dev/), with SQLite `JOBS` and Workers AI `AI` bindings.
- **80/80 unit tests passed**, including 23 cloud engine/API/provider/research tests and nine web-console tests.
- **52/52 browser checks passed** with the real local Worker, across Chromium and iPhone/iPad/Mac WebKit profiles. Twenty of these exercise the new private cloud console. Provider data in browser checks is intercepted local fixture data; no real conversations are used.
- Build, syntax/config/project checks and Wrangler deployment dry-run passed. Xcode project regenerated with all native Cloud files and three targets.
- **14/14 real private API checks passed**: unauthenticated access denied, configured Workers AI, idempotent create and conflict rejection, a genuine model step completed via server alarm, requested text artifact persisted/downloaded, private download enforced, Pause/Resume/Stop persisted. No app or browser performed the task scheduling. The live test used two explicitly bounded non-sensitive jobs, one completed and one stopped.
- Private access token generated outside Git and uploaded via Wrangler secret input. It is absent from public packages and this report. The web client keeps it in RAM; the native client uses Keychain.
- Native 0.4.0 has **nine new XCTest cases prepared**, plus four existing demo cases. **The current Cloud SwiftUI client and its tests have not been compiled/executed on macOS.** Earlier successful native builds below concern the earlier baseline only. The user will start Codemagic manually using **main → ios-preview**.
- `ios-preview` now packages `build/ios/unsigned/REDLoop-unsigned.ipa` after tests/archive; this is an unsigned artifact requiring signing. No 0.4.0 IPA or TestFlight installation is claimed before that build/signing step.
- Cloud tools produce text/code artifacts and read allowed public documentation. They cannot run a shell, modify the laptop or control existing ChatGPT conversations. Limits and unavailable capabilities are explicit.

The user explicitly requested moving the tested implementation to `main` on 7 November 2026. This supersedes the original no-merge handoff requirement; earlier branch statements below describe historical evidence.

## Earlier browser integration evidence

**Prior follow-up — v0.3.1:** **48 unit tests and 17 focused browser checks passed across full/focused runs**. The packaged extension sent from a genuinely hidden, unfocused native Chromium page: the send handler recorded `document.hidden === true` and `document.hasFocus() === false`, then completion stopped further sends. This uses an isolated temporary browser/profile and `connectOverCDP({noDefaults:true})`; no user browser/account or visibility emulation is involved. A foreground test separately verifies stopping on real focus loss. Its initial extra requirement that the unfocused page also be hidden was removed; the corrected test passed. Version 0.3.1 also prevents premature stops from another chat's errors, ordinary retry advice or nonfinal completion markers. Current deployment: `e21cc58e-7207-4c57-81fc-74cd09ef36e0`.

**Real Edge work-preset run — v0.3.0:** two benign text steps were automatically requested and acknowledged, then the final marker stopped the loop at **2/3 — Auftrag abgeschlossen**. The test tab and screenshot stay local. This proves live task continuation/completion; natural hidden-tab acceptance is the separate v0.3.1 fixture result above. No overnight endurance or current iOS compilation is claimed. See [background-work.md](background-work.md) and [windows-live-test.md](windows-live-test.md).

**Prior follow-up — v0.2.4:** configurable automatic follow-up text passed 35 unit tests, 14 focused browser checks and a real installed-extension/live ChatGPT test in Windows Edge. A custom message containing multiple lines and an empty paragraph was sent twice automatically, received two answers and stopped at **2/2 — Limit erreicht**. Version 0.2.4 fixed live paragraph spacing while preserving exact prepared-draft edit protection. See [windows-live-test.md](windows-live-test.md); screenshots remain local.

**Prior follow-up — v0.2.2:** the Windows live test exposed current-UI and cached-pane compatibility gaps. That correction passed 29 unit tests and a real installed-extension/live ChatGPT test in Windows Edge (controlled run: 0/1 → 1/1, answer received, automatic stop at the limit). See [windows-live-test.md](windows-live-test.md); screenshots remain local to the user. The 35-browser-check and native archive evidence below describes the 0.2.0 baseline. Current shared Safari JavaScript and native privacy wording have not been rebuilt on iOS.

## Baseline delivery and verification

- Interactive test URL: **https://red-loop.redurbabat7.workers.dev/**
- Health endpoint: **https://red-loop.redurbabat7.workers.dev/health**
- Windows extension ZIP: **https://red-loop.redurbabat7.workers.dev/red-loop-browser-extension.zip** (HTTP 200; root manifest, popup, icon, installation guide and canonical content script checked).
- Wrangler deployment succeeded. Version: `e0d7948b-700d-4908-b0a6-67528f72c19c`.
- Health checked after deployment: HTTP 200, version `0.2.0`, mode `local-demo`, `storesConversations: false`.
- Pull request: **https://github.com/Redurbabat/RED-Loop/pull/2** (against `main`, not merged).
- Feature branch: `codex/red-loop-testable-preview`. Remote `main` baseline: `cfe63fcefaf00adcedfa74224028f41e12717885`.

| Evidence level | Actual result |
|---|---|
| JavaScript syntax | PASS — `npm run check`, all owned JS/MJS sources and tests |
| Config/project structure | PASS — JSON/YAML and 3-target pbxproj parsed; plist/privacy/scheme XML parsed; extension source parity verified |
| Web build | PASS — `npm run build` |
| Worker build | PASS — `npm run dry-run` with Wrangler 4.158.0 and Assets binding; binding/runtime types generated |
| Unit tests | PASS — baseline 16/16; current browser follow-up 48/48 via `npm test`, including background gating, final completion markers, active-chat error isolation, custom paragraphs and asynchronous composer safety |
| Chromium browser tests | PASS — 8/8 against the deployed URL: bounded controls, scenarios, navigation/history, accessibility in light/system-dark/explicit-dark, Reduced Motion, 320px layout, keyboard, health, real contenteditable insertion and draft preservation on intercepted fixtures |
| WebKit viewport tests | PASS — 24/24 checks across iPhone, iPad and MacBook profiles using Playwright WebKit 27.2 on Windows. This is not physical Safari validation. |
| Packaged Windows extension | PASS — 3/3 checks: downloadable ZIP, actual Chromium extension loading/injection, explicit activation, bounded sends, duplicate prevention, stop/reset, draft preservation and automatic light/dark appearance |
| Cloudflare deployment | PASS — actual Wrangler upload and trigger deployment; live HTTP health verified |
| iOS simulator build/XCTest | PASS — final native source `92a947f`, Codemagic/Xcode 26.6, four model test cases; final build finished successfully |
| Unsigned iOS device archive | PASS — final native source, including embedded Safari extension; not installable without signing |
| Signed device archive / IPA / TestFlight | **NICHT GETESTET / NOT PRODUCED** — no signing identities or profiles configured |
| Physical iPhone, iPad, Mac Safari | **NICHT GETESTET** |
| Live ChatGPT conversation | PASS in Windows Edge with installed v0.3.0: two benign work-preset steps acknowledged and stopped at 2/3 on the completion marker. v0.2.4 separately passed a custom multiline two-send/2/2 run. Hidden/unfocused acceptance uses the isolated v0.3.1 native Chromium fixture, not the live Edge run. |
| VoiceOver and physical iOS website permissions | **NICHT GETESTET** |

## iOS external services

The new RED-Loop Codemagic application is configured at:

https://codemagic.io/app/6aeddc59edd02d4de06b9379/settings

Initial simulator/XCTest/unsigned archive build **finished successfully** on Codemagic with Xcode 26.6:

https://codemagic.io/app/6aeddc59edd02d4de06b9379/build/6aeddcf6e348ff611c865e9b

This first build targets `dac3634`; the log reports `ARCHIVE SUCCEEDED`, after the script's successful `xcodebuild test` stage. It emitted simulator app, XCTest result bundle, logs and an unsigned device archive.

Final native source verification, including navigation/rotation fixes and shared extension styling, **finished successfully** at `92a947f` in 3m 51s:

https://codemagic.io/app/6aeddc59edd02d4de06b9379/build/6aede10324e1ec237556d2e1

The baseline final run reports `ARCHIVE SUCCEEDED`; simulator tests completed before the archive under `set -euo pipefail`. At that handoff, subsequent commits changed documentation/browser assertions only. The later Windows follow-ups change the shared Safari JavaScript resource, manifest and native privacy wording; their iOS packaging is **NICHT GETESTET**. Native model logic and build configuration remain unchanged.

Final browser evidence comprises 35 distinct checks. One full run passed all 35. Following the extension appearance change, a second full run passed 34 and exposed an overly strict timing assumption in the stop test: an iPhone-profile step could complete before the automated Stop click. The assertion now records the count at Stop and verifies it remains unchanged; the corrected test passed on all four profiles. It uses limit 50 during this stop check so a slow click cannot race with normal completion. No failing assertion is left unresolved.

The equivalent GitHub Actions run [42228193993](https://github.com/Redurbabat/RED-Loop/actions/runs/42228193993) did **not start either job**. Its check annotations state: “The job was not started because an Actions budget is preventing further use.” No simulator or Linux browser success is inferred from this run. Billing settings were not changed.

Codemagic signing settings were inspected read-only: **no iOS certificates**, **no provisioning profiles**, and **Apple Developer Portal integration disabled**. Apple membership itself is unknown. Enable that integration or securely import the distribution certificate/private key and both app/extension profiles, then add `APPLE_TEAM_ID` in `red_loop_signing`. Exact activation steps are in [deployment.md](deployment.md).

## Preview evidence

Screenshots under `docs/previews/` are captured from the actual web dashboard by Playwright. Names identify browser engine/profile and appearance. They are web viewport previews, not screenshots of the native SwiftUI host or real Apple hardware.

## Remaining acceptance work

- Provide signing through Codemagic secure settings for an installable iPhone/TestFlight build.
- Execute physical Safari/iPhone checks, including extension activation, Website Access, VoiceOver, rotation, focus/visibility stops and a non-sensitive live conversation with limit 1.
- The user authorized main publication on 7 November 2026; current native 0.4.0 still needs the user-started Codemagic build/signing and physical-device acceptance.
# Master mission baseline — 29 November 2026

At PR #35 baseline `55db0c0`, actual GitHub named steps passed for web/browser,
Windows, iOS simulator/archive, local Windows/Linux and Android (links in
[CI diagnostics](ci-troubleshooting.md)). On the Windows development laptop,
all 228 Node tests passed, including 29 local server tests using loopback HTTP
and an actual stdio child process with a controlled provider. No live model
request or credential migration was performed for these tests.

P0 changes: build succeeded; static check succeeded after repairing Python 3
discovery for Windows; Wrangler 4.158.0 deployment dry run succeeded with
JOBS/AI/ASSETS bindings. No production deployment occurred. Cloudflare preview
still requires observed remote build evidence for the resulting commit.

Restricted sandbox execution first blocked HTTP tests and Python processes;
authorized execution distinguished those restrictions from the actual inactive
Windows `python3` Store alias. No tests were skipped or weakened.

P1 queue foundation: all 253 Node tests pass on Windows, including 25 new
automation tests and 29 preserved local orchestrator tests. The two existing
local dashboard Playwright Chromium scenarios passed (actual browser, 28.9s).
Static checks passed with the new local modules and workflow YAML. New tests
exercise a real abruptly exiting child process, two SQLite connections, durable
account-wide limits across model names, queued-pause identity, independent
watchdog recovery, bounded host-verified continuation, context archive, timeout
despite ignored abort and reader/reporter execution denial. These use controlled
executors; no live account quota or physical-device result is claimed.

Manager/SDK/worktree slice: all **273 Node tests passed** on Windows (74 local
tests). This includes the five actual Git-worktree tests, twelve manager/Git/
capacity tests, two official SDK client/server subprocess tests, 26 automation
tests and the 29 preserved local tests. Static checks and both existing local
dashboard Chromium tests passed. `npm audit --omit=dev` reported zero known
vulnerabilities in the installed production dependency graph.

Actual Git tests verify distinct worktrees/branches, unchanged main/source files,
no duplicate creation, explicit partial-creation reconciliation, base-SHA and
authorization checks, and refusal of conditional Git includes. A separate test
configures an executable filter/fsmonitor fixture and proves repository inspection
does not execute it. Manager SDK responses are controlled fixtures; no live
Codex/Claude planning/model, coding tool execution or physical host result is
claimed. The next remote CI run must validate this slice's exact commit.

Previous foundation `bc77b9d1931efa56739dae566fc8de81cc290054` passed
[full web/Windows/iOS CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46268707283),
[local Windows/Linux](https://github.com/Redurbabat/RED-Loop/actions/runs/46268707164),
[Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46268707125) and
the Cloudflare Preview check. These results are separate from new-slice CI.

The final Codex manager profile additionally denies root reads outside its empty
planning directory. The twelve affected manager tests passed after this hardening.
The actual pinned Codex CLI 0.172.0 accepted the generated profile in a
configuration-only `features list` probe (exit 0); no model request was made.
This validates parsing, not live sandbox/model acceptance.

### Windows runner path-identity regression

The first remote run for `55ee023` passed Linux local tests and Cloudflare
Preview, but [Windows local CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46274399364)
failed five repository/worktree checks. The actual failure was the repository
root comparison. A local probe reproduced that `realpathSync` retains `C:` vs
`c:` spelling while both paths have the same volume/file identifier.

The follow-up compares stable device/inode directory identity, checks the saved
root identity and rejects symlinks, unavailable identities or distinct physical
directories. It does not lowercase entire paths or disable scope checks. A new
regression tests drive aliases and separate directories. The suite now has 274
Node tests (75 local); the following remote run must verify the Windows fix.
All eighteen affected manager/worktree tests passed locally after the fix.

The exact correction `5708600` subsequently passed actual remote
[Windows/Linux local CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46274912819),
[web/browser, Windows and iOS simulator/archive](https://github.com/Redurbabat/RED-Loop/actions/runs/46274912856),
[Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46274912820) and
Cloudflare Preview. These are observed completed checks, not inferred outcomes.

### Effective Codex manager configuration

Five additional tests cover root denial and legacy-mode refusal, blocking before
SDK thread/model start, read-only RPC framing and rejection of server action
requests, bounded timeout/cancellation with sanitized errors, and an actual
official CLI `config/read` round trip. The latter uses a fresh temporary
`CODEX_HOME` without credentials; it neither calls a model nor modifies personal
CLI configuration. All eighteen policy/manager tests passed locally.
The complete Windows Node suite then passed **279/279**, including **80 local**
tests; static checks passed as well. No test was skipped.
The config API returns `glob_scan_max_depth:null` metadata alongside filesystem
rules; the validator permits this known null field, while extra grants,
credentials, inherited profiles and enabled tools still fail closed.

The Windows host's actual native sandbox probe refused to execute because its
runtime provisioning service is unavailable. No fallback/service installation
was attempted. Configuration parsing and RPC acceptance are not proof of live
model execution or a working OS sandbox on this host.

At `31f309f`, Windows/Linux local CI, iOS simulator/archive, Android, Cloudflare
Preview and GitGuardian passed. The web job passed all unit/integration tests,
but its browser stage reported 252 passed, 14 pre-existing skips and one failure:
the canvas keyboard test compared `scrollY` 42 with 43 after asynchronous PNG
capture. The engine already cancels both ArrowRight and Home native defaults.
The follow-up waits for fonts and observes `defaultPrevented` on the actual
browser-generated key events, preserving image-change, focus and paused-state
assertions. This directly verifies native scroll suppression without conflating
it with unrelated responsive scroll anchoring; it adds the same explicit check
for Home. Remote follow-up evidence remains required.

### Controlled coding source edits

The Windows full Node suite passed **288/288** (89 local), with no skips. Nine
new cases use actual Git worktrees, source files, durable SQLite and loopback
HTTP with controlled SDK replies. They cover waiting for immutable exact-file
authority, changes isolated from main, actual SDK ID records, replay prevention,
late pause/cancellation fences, preservation of concurrent owner edits, malformed
and unauthorized outputs, recognizable credentials, partial-write uncertainty,
path traversal/Windows devices/streams, directory junctions and hardlinks,
provider-wide limits and owner/reader/reporter separation.

After the final shared SDK-manager/coder capacity and hold changes, all 39
affected manager/automation cases plus the expanded coding capacity regression
passed separately. Four actual Chromium browser checks passed, including both
preserved local dashboard cases, the corrected real-key canvas assertion and
bookmark persistence. No repository test was executed by the coding engine;
its host observation correctly records an empty test list. No live SDK model,
Git commit/push/PR by a worker, or unrestricted shell result is claimed.

Docker CLI is installed on the Windows laptop, but its Linux-engine pipe is
unavailable (`docker version` cannot connect). This is an observed unavailable
runtime, not successful container isolation. Docker was not started/installed
or used as an unsafe fallback.

Exact coding slice `03946af` subsequently passed observed remote
[Windows/Linux local CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46277882551),
[full web/browser, Windows and iOS simulator/archive](https://github.com/Redurbabat/RED-Loop/actions/runs/46277882619),
[Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46277882546),
Cloudflare Preview and GitGuardian. The real-key canvas follow-up passed in
that complete browser run; no retry or disabled assertion was needed.

### Controlled local Git commits

Four new acceptance cases passed using actual temporary Git repositories and
worktrees, durable SQLite and authenticated HTTP. They verify exact committed
contents/paths/parent, unrelated unstaged/untracked files excluded, unchanged
main, disabled executable filters/signing programs, idempotent retry, stale HEAD
and changed-source rejection, preservation of pre-existing staged work, actual
interruption after reference change and explicit verified reconciliation, and
owner-only access without task approval. An additional source-path regression
passed for exact filename case on Windows, preventing portable case-colliding
Git entries. The final complete Windows Node suite passed **292/292** (93 local)
with zero skips, and final static checks passed. Remote follow-up for the new
commit slice remains pending.

A follow-up adds an **actual abrupt subprocess exit** immediately after Git's
reference update. The parent reopens the persisted `commit_ready` receipt,
verifies that the branch points to the saved commit, refuses replay and explicitly
reconciles the index. This test passed on Windows (56.7 seconds), with main still
at the original SHA and exactly one new commit. It adds one case: 293 total /
94 local. The prior complete 292-test suite and this additional case were run;
a complete 293-test local rerun is not claimed.

Exact follow-up `aff0b05` then passed the complete remote
[Windows/Linux local CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46279566990),
[web/browser, Windows and iOS simulator/archive](https://github.com/Redurbabat/RED-Loop/actions/runs/46279567020),
[Android](https://github.com/Redurbabat/RED-Loop/actions/runs/46279566979),
Cloudflare Preview and GitGuardian. This includes the additional actual Git
process-exit test on both host platforms.

### Linux source-snapshot verification

Seven controlled-runtime cases pass locally, and all 46 affected manager,
automation and verification regressions pass. Static checks pass with the new
Docker Engine API, verification/recovery modules and Linux CI step. These prove
the domain/authority/error boundaries, not that a real container was isolated.
The complete local Node suite is running. The new separate Linux CI acceptance
will execute real containers and an independent watchdog after host-process exit;
its outcome remains unobserved until the corresponding remote run completes.

The complete Windows suite then passed **300/300** (101 local), without skips.
At `cfc4239`, actual Linux container acceptance failed after creation and before
execution; Windows CI was cancelled by matrix fail-fast. The new matrix keeps
both platforms independent. This failure was not bypassed or represented as a
passing sandbox test.

The owner then clarified mandatory Windows support. The controller now supports
fixed local Docker Desktop named pipes, exact private Windows/VM path mappings,
and records host versus guest platform separately. Eight domain/path tests pass.
Existing Docker Desktop was started via its official CLI on this Windows laptop,
and an actual named-pipe API probe returned a Linux engine with cgroup v2,
CPU/RAM/swap/PID enforcement and default seccomp. A reviewed official Node image
was preloaded and pinned to the same digest used by CI.

The actual Windows test reproduced the container start error precisely:
`compression cannot be enabled when max file count is 1`. The per-container local
log driver now explicitly disables compression while retaining its single 1 MiB
file limit; actual inspection also verifies those settings. No global Docker
configuration or isolation limit was weakened. The full real Windows acceptance
then passed the isolation/resource and independent crash-recovery cases directly
from Windows (41.9s and 33.1s). The nonzero-exit fixture initially expected its
child's exit 9 from the `node --test` parent, which correctly exits 1 on child
failure. The corrected case runs that fixed script directly and observes actual
container exit 9, then observes a second process live before its five-second
timeout and verifies removal. That complete failing-command/timeout case passed
on Windows (47.9s). Thus all three real scenarios have passing Windows evidence
across the full and targeted follow-up runs; a single new complete 3-case rerun
is not claimed. Kernel seccomp/capability/privilege/cgroup and network assertions
were executed inside the actual Desktop guest. The current complete Node suite
(now 301 cases / 102 local) is running; Linux CI follow-up remains pending.

The final complete Windows Node suite subsequently passed **301/301** (102 local,
zero skips, 237.9s). Final static checks and all 47 affected regressions passed.
Exact Windows runtime correction `562e943` passed
[both Windows/Linux local CI](https://github.com/Redurbabat/RED-Loop/actions/runs/46297789749).
The completed Linux job's actual container step reports **3/3 passed**, zero
skips, 14.1s, including an observed-live timeout kill and a separate watchdog
after abrupt host exit. These supplement the directly executed Windows Desktop
evidence; they do not substitute for it. Web/browser, iOS and other checks for
the same SHA are recorded separately when their terminal results are observed.
