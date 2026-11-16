# Workflow worker operations

The runtime worker executes the 16 explicitly registered handlers in
`backend/services/workflow_scheduler.py`. It cannot accept arbitrary tasks,
edit code or spawn development agents. **A due-job pass can send messages,
read documents, publish content and erase accounts.** `--once` is not a dry run.
Use a synthetic database and mocked transports for verification.

## Commands and prerequisites

From `backend/`, export the application's database/integration environment and
apply migrations through the backend deployment first. The worker never migrates,
creates tables or seeds accounts. Persisted integration configuration is loaded
at startup; a loading failure exits rather than continuing with missing controls.
The OCR service additionally reads its persisted enable switch on each request.

```sh
# One due-job pass; the default role is general.
.venv/bin/python -m scripts.workflow_worker --once --role general
# Ten finite passes, sleeping only between closed DB sessions.
.venv/bin/python -m scripts.workflow_worker --max-cycles 10 --sleep-seconds 60 --role general
# Continuous production operation requires BOTH independent processes.
.venv/bin/python -m scripts.workflow_worker --loop --role general --heartbeat-file /tmp/workflow-worker.heartbeat
.venv/bin/python -m scripts.workflow_worker --loop --role documents --heartbeat-file /tmp/document-worker.heartbeat
# An explicit one-pass document read is also a real dispatch:
.venv/bin/python -m scripts.workflow_worker --once --role documents
```

One explicit mode is required. Finite runs allow 1–100 passes and a finite
1–7200 second sleep (default 60). Continuous mode runs until SIGTERM/SIGINT;
`--poll-seconds` accepts 1–300 seconds, default 15. `--heartbeat-file` applies
to continuous mode. `general` excludes document intake; `documents` includes only
document intake. Deploy both roles; otherwise queued reads do not progress.
See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for Compose/Helm/Dokploy setup.

Each pass selects at most 25 due, enabled, allowlisted jobs. General workers give
outbox/push delivery priority and recheck it between other jobs. Polling does not
bypass persisted `next_run_at`. The cadences below are defaults in
`JOB_INTERVAL_OVERRIDES`; inspect the persisted schedule for the actual interval.

## Registered handlers and side effects

| Job | Default cadence | Actual work and possible external activity |
| --- | --- | --- |
| `integration_health` | 2 hours | Configuration and supported read-only provider probes. Postal's send endpoint is not probed. Inspect individual checks and overall health; a completed run does not make every provider healthy. |
| `reminder_reconcile` | 45 seconds | Delivers due outbox messages through configured email/SMS/WhatsApp adapters; observes preferences/quiet hours except safety deliveries. Missing adapters block delivery. |
| `document_intake_reconcile` | 30 seconds | Claims queued reads, transmits consent-authorized document bytes to the configured private OCR service, saves suggested intake metadata and indexes content as permitted. Disabled/unavailable reader blocks reading. Runs only in the documents role. |
| `knowledge_freshness` | 2 hours | SQL counts of reviewed knowledge sources and expiry; does not rewrite sources. |
| `care_followup` | 2 hours | Creates bounded staff follow-up tasks for overdue care orders; does not fulfill them. |
| `slack_selftest` | 1 hour | Calls Slack `auth.test` and may post an aggregate activity digest; skipped when disabled. |
| `campus_departures` | 2 hours | Completes due campus-departure changes in the database. |
| `account_erasure` | 2 hours | Processes due deletion requests and destroys expired sealed archives; destructive when requests are due. |
| `payment_expiry` | 5 minutes | Expires unpaid orders/lab bookings and releases reserved stock/slots in the database; changed states are left for review. |
| `content_autopilot` | 15 minutes | Fetches configured official feeds and can publish news/blog content when the corresponding lanes are enabled. |
| `refill_reminders` | 15 minutes | Queues reminders from students' recorded medicine counts; later delivery uses the outbox/push jobs. |
| `stock_alerts` | 2 hours | Queues requested back-in-stock notifications; later delivery uses configured channels. |
| `push_dispatch` | 45 seconds | Fans out due announcements and sends device/browser pushes through Expo/Web Push when configured. |
| `push_receipts` | 15 minutes | Polls Expo receipts and retires invalid/unused devices. |
| `wallet_passes` | 5 minutes | Updates/removes wallet passes through configured Apple/Google services; may sign pass data and notify devices. |
| `automation_hook` | 2 minutes | Sends allowlisted identifier-free ops events to the configured automation webhook; disabled unless its switch, URL and secret are set. |

`enqueue()` persists a notification intent immediately; delivery happens later.
Crisis signals currently reach the staff pull queue (`GET /api/ops/crisis-events`),
not an automatic page. Staff must monitor that queue; the presence of a worker
does not establish crisis delivery coverage.

## Claims, outcomes and shutdown

Periodic and manual runs share a database lease. The super-admin/CSRF-protected
`POST /api/ops/jobs/{key}/run` bypasses due/enabled checks, never the lease;
unknown keys return 404 and a busy job returns 409. Leases expire after a crash.
General jobs use a 900-second lease. The document-job lease is at least that long
and covers its configured batch size × (read timeout + processing margin), plus
one poll interval. OCR's `processed_at` claim fences retired reads, including final
failure/metadata writes. These controls do not provide exactly-once external I/O.

Outbox sends commit `SENDING` before calling a provider, then commit the outcome.
A crashed send becomes `FAILED` with `delivery_interrupted_outcome_unknown` when
its claim expires. Verify the external outcome before deliberately requeuing it.
Normal retries wait 60 then 300 seconds; safety retries wait 15 then 60 seconds;
the third failed attempt is terminal. Quiet-hours deferrals wait for the window.

SIGTERM/SIGINT stop starting new jobs/documents after the current operation.
Set deployment grace to cover the configured document timeout plus processing
margin, and general work to at least the deployment's 120 seconds. A forced kill
can leave an external outcome unknown. Claim expiry/fencing permits recovery;
it cannot recall an already-sent message/document or undo a remote side effect.

The watchdog refreshes the heartbeat while pass/document progress stays within
its bounded budget, and exits on a stall so the restart policy can recover.
Do not use the backend HTTP healthcheck for workers. Monitor both heartbeat files,
restart counts, queue age and run failures. An idle healthy process may have no
new completed job history because no job was due.

Finite runs print JSON cycle results and return 1 for a `FAILED` outcome, 0 for
completed passes (including `BLOCKED`/`SKIPPED`/`DEGRADED`), 2 for invalid arguments
and 130 for keyboard interruption. Loop mode prints passes that ran work, retries
pass exceptions, and exits 0 on requested shutdown. Exit 0 alone does not mean all
jobs/providers succeeded; inspect persisted `AgentRun` outcomes and queue state.
Partial uncommitted handler writes roll back on failure; some handlers intentionally
commit claims/external-delivery phases. A process killed mid-handler has no
invented completed success.

## Isolated verification

After installing the backend's test dependencies, from `backend/`:

```sh
APP_ENV=testing OTEL_SDK_DISABLED=true .venv/bin/python -m pytest \
 tests/test_workflow_scheduler_bounds.py tests/test_workflow_worker.py \
 tests/test_workflow_worker_loop.py tests/test_document_worker_isolation.py \
 tests/test_workflow_scheduler.py -q
```

These regressions create isolated databases and synthetic transports. Do not run
operational worker commands against a production database as a smoke test.
