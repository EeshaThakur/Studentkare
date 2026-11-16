# Production data: what loads itself and what an operator must load

Written 2026-11-15. Nothing in this file has been run against production from the
development sessions: they have no access to the production database or servers.
Each step below is for someone who does.

Run the steps in this order after a deploy. Every script refuses to write without
`--confirm`, and every one is safe to run again.

## 1. What needs no action

| Data | How it arrives |
|---|---|
| Database tables | Alembic migrations, run by the deploy. |
| Ayush help articles (`backend/content/ayush_help/*.md`) | Published and indexed when the API starts, unless `AYUSH_HELP_PACK_AUTOLOAD=false`. To run it by hand: `backend/scripts/load_help_pack.py --confirm`. |
| Settings | Code defaults. Changes are made in Super admin, Settings, and are audited. |

Demo accounts, demo medicines and sample posts are for
development and test builds only (`APP_ENV=development|testing` and
`SEED_DEMO_DATA=true`). Production never gets them.

## 2. Pincode and area directory (needed for delivery by area)

1. Download the All India Pincode Directory CSV from data.gov.in (Department of Posts).
2. Dry run first, then load:

```
DATABASE_URL=postgresql://... python backend/scripts/load_pincode_directory.py --csv /path/to/pincode.csv --state Telangana
DATABASE_URL=postgresql://... python backend/scripts/load_pincode_directory.py --csv /path/to/pincode.csv --state Telangana --confirm
python backend/scripts/load_pincode_directory.py --status
```

Leave out `--state` to load every state. Details: `docs/ops/delivery-areas.md`.

## 3. Each provider's delivery pincodes (do this before or right after the deploy)

Home delivery is refused for any provider with no pincodes listed. Pickup always works.

Until the admin screen is built, set them through the API as a super admin:

```
PATCH /api/ops/service-providers/{provider_id}
{ "serviceablePincodes": ["500090", "500072"] }
```

Leave `serviceableAreas` empty unless the provider delivers to only part of a pincode.
Listing areas makes the student choose an area at checkout for that pincode.

## 4. Medicine catalogue

```
DATABASE_URL=postgresql://... backend/.venv/bin/python backend/scripts/import_otc_medicine_dataset.py --csv /path/to/indian_medicine_data.csv --limit 500 --confirm
```

Every imported medicine arrives inactive and locked as prescription-only (H1). None
is searchable or buyable until a pharmacist or admin reviews and reclassifies it
(`PATCH /api/ops/medicines/{id}`, or Super admin, Medicine info). Remove `--limit`
for the full file once the slice looks right.

## 5. Medicine information (uses, side effects, warnings, storage)

There is no script, by design: a pharmacist writes and approves each field in
Super admin, Medicine info. Needs the named pharmacist.

## 6. Real catalogue (products, lab tests, consults)

Create a VENDOR, lab or doctor account and publish entries from the admin console.
`backend/scripts/seed_catalog.py --confirm` exists, but every entry it writes is
marked "Sample development entry"; use it only if a sample storefront is wanted.

## 7. Blog and news autopilot

Both lanes are on by default from 2026-11-16 (Krishna). News that passes the precision
gate is published on its own; blog drafts wait for an editor. To stop either lane, or
everything at once (`autopilot.kill_switch`), use Super admin, Posts, Autopilot (or
Settings):

| Setting | Default | Meaning |
|---|---|---|
| `autopilot.news_enabled` | on | News lane. Precise news is published at once. |
| `autopilot.blog_enabled` | on | Blog lane. Drafts wait for an editor while `autopilot.blog_auto_publish` is off. |
| `autopilot.blog_auto_publish` | off | Off: each blog draft waits for an editor. |
| `content.precision_threshold` | 100 | Below it a draft waits for review in Super admin, Posts. |
| `autopilot.source.<id>.enabled` | only `who_news` on | Which feeds are read. |

The worker service must be running (it runs the `content_autopilot` job), or set
`SCHEDULER_IN_PROCESS=true` on a single-container deploy. News posts only between
`autopilot.news_window_start_hour` and `autopilot.news_window_end_hour` (IST).

## 8. Switches that ship off

| Switch | Turn on when |
|---|---|
| `ai.ayush_medicine_handoff_enabled` | The clinical lead has tried it on the dev site. |
| `AUTOMATION_HOOK_ENABLED` (n8n) | The allow-list has sign-off (`docs/ops/automation-n8n.md`). |
| `EMBEDDING_PROVIDER=ollama` | Ollama is running and the model is pulled (`docs/ops/embeddings-ollama.md`). |
