# RecordsVault — Health vault

| | |
|---|---|
| Canvas page | 2 · Student app (mobile) |
| Platform / frame | Phone · 390×844 |
| Tier | 1 |
| Ticket(s) | SK-046, SK-145 |
| Picture | `design/screens/screenshots/02-student-app-mobile/RecordsVault.jpg` |
| Design source | `design/screens/source/02-student-app-mobile/RecordsVault.html` |

## Icons this screen must show (all of them)

- **Line / solid icons (9):** `alert-triangle`, `arrow-left`, `check-circle`, `clock`, `copy`, `file-text`, `sparkles`, `upload`, `x`
- **3D icon tiles (1):** `vault-alt--p4`
- **Small glyphs (0):** —
- **Brand mark:** —
- **Text symbols to replace with icons:** `✓` → `check`

## Pictures and media

- **Illustrations (0):** —
- **Images / videos (0):** —
- **Data-driven graphics (build as components):** —

## Where it links to

`AbhaLink`, `ConsentInbox`, `CrisisSupport`, `EmergencyCard`, `MyPass`, `MyReports`, `PrescriptionUpload`, `YourCare`

## States shown in the design's preview switcher

Data, First time, Offline

> Icons, glyphs and illustrations live in `design/icons/` and `design/illustrations/` — names match `design/icons/icon-manifest.json`. Verify with `node scripts/icons/check-icons.mjs --screen RecordsVault`.

## Upload sheet: several records at once (added 2026-11-21, board artboard "Record import")

Plan `docs/plans/tier1-record-import-2026-11-16.md`, parts A and B. Krishna asked for it to be built on 2026-11-21. "Add a document" on the web vault opens `VaultImportSheet.tsx`: a folder choice ("Choose for me" first, then the six folders), up to 20 files (PDF, JPEG, PNG, Word .docx; 10 MB each), an editable name per file, and each file's own result: waiting, sending, added, already in your vault, or not added with the reason. Files go two at a time through `POST /health/documents`. A record the system filed shows "Filed for you" in the sheet and in the vault list until the student confirms or moves it.

- Icons, all in the manifest: `upload`, `file-text`, `clock`, `check-circle`, `copy`, `alert-triangle`, `x`, `sparkles`.
- Not built: the Expo app has no document picker, so it keeps the camera capture for one record at a time.

