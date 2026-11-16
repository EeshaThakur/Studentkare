# Tier 1 plan: bring in many records at once, in more formats, filed for the student

**Status:** proposed. Not approved. No code is written until Krishna approves (section 8).
**Asked by:** Krishna, 2026-11-16 — after the feature check: "fix all the things".
**Builds on:** `tier1-document-autofile-2026-11-13.md` (approved and built, backend only).

## 1. What the check found (2026-11-16)

| Wanted | Today |
|---|---|
| Upload many scattered files in one go | One file per upload. No bulk import. |
| Word documents | Refused. `upload_files.DOCUMENT_TYPES` is PDF, PNG, JPEG. |
| Videos | Refused. |
| The system creates the folder and subfolder | The student picks the folder (six categories). The system picks only the subfolder. |
| Filing from what a scan says | Built, switched off (`DOCUMENT_OCR_ENABLED`), pending the four conditions of D1 in the 13 November plan. |
| A scanned prescription that only says "Rx" | Left unfiled on purpose: `rx` is trusted in a file name only, and a test pins that. |
| Health readings from the camera | Removed in September because the numbers were random. The screen says "not available". |

Everything already built passes: 4,912 app tests, the backend suite, six browser journeys.

## 2. What this plan changes

### A. Many files at once

- The upload sheet on the Health vault (web and phone) lets the student choose up to **20 files**.
- Each file is sent on its own through the existing `POST /health/documents`. So every file
  still gets the type check from its bytes, the virus scan, the duplicate check, the consent
  check and the audit entry. There is no new endpoint and no zip upload.
- The title of each record defaults to its file name without the extension; the student can
  edit it before sending.
- The sheet shows each file as waiting, sent, already in your vault (duplicate) or refused,
  with the reason. One refused file never stops the others. Nothing is retried silently.
- Files are sent two at a time, so twenty phone photos do not hold twenty connections.

### B. "Choose the folder for me"

- A seventh choice in the folder picker: **Choose for me**. The six folders stay, and a folder
  the student picks is still never changed by the system (D2 of the 13 November plan stands).
- With "Choose for me", the file name decides folder and subfolder using the existing rules.
  If scan reading is on and the student has consented, the text is tried next, across folders.
- When nothing matches, the record goes to **Other → Unfiled** with a review item, "We could
  not tell what this is". The student moves it with the existing move control, and the choice
  is remembered for the next file with that name.
- Safety rule kept: a prescription is never stored without a virus scan. Because the system
  may file an auto upload as a prescription, **every "Choose for me" upload is scanned with no
  offline bypass**, in every environment.
- The record stores that the folder was chosen by the system (`category_source`), so a wrong
  filing can be traced, and the vault shows a small "Filed for you" label until the student
  confirms or moves it.

### C. Word documents (.docx)

- `.docx` is accepted, recognised from its bytes (a zip that contains `word/document.xml`),
  never from its name. Old `.doc`, macro files (`.docm`) and any other zip are refused.
- Its text is read in our own process with `defusedxml` (already a dependency). Nothing is
  sent anywhere. Limits against zip bombs: 10 MB file, 20 MB unpacked, 200 parts.
- Embedded macros and objects are never run and never read.
- The vault offers a download for a Word record; there is no in-app preview.

### D. "Rx" inside a scanned prescription

- Add one rule for document text only, **inside the Prescription folder only**, placed after
  the consult-note rules: the whole word `rx` files the record as a prescription.
- The test that pins today's behaviour is changed in the same PR, with the reason.
- This matters only once scan reading is on.

## 3. Not in this plan, and why

- **Video.** Records are stored in the database and capped at 10 MB. Video needs object
  storage, streaming and a retention rule first. It is a separate plan.
- **Switching scan reading on.** Still waits for the four conditions and DPO sign-off.
- **Health readings from the camera.** No validated method exists in the product. Showing a
  pulse or similar number needs a validated method and the clinical lead's sign-off; numbers
  will not be invented.
- **Lab values read from a scan into results.** Stays behind the review gate.
- **Features that are built and off:** news and blog autopilot, Ayush medicine hand-off,
  wallet emergency card, paid camps, generics highlight. These are settings, not defects.

## 4. Screens

`RecordsVault` (Tier 1) upload sheet, web and phone. The canvas has no multi-file state or
"Choose for me" choice, so the brief and a board frame are added first and shown to Krishna
before the screen is built. Icons come from the manifest only; if the board needs one that is
not there, work stops and it is reported.

## 5. Privacy and safety

- No file name, title or document text is logged (guardrail 9). Refusal reasons are codes.
- Consent is unchanged: nothing leaves the process without the document-analysis consent.
- Ownership checks are unchanged; the browser journey that proves no other student can list,
  open, move or delete a record is extended to a bulk upload.
- Rule L: no commerce data is touched.

## 6. Build order (one PR each)

1. Backend: `.docx` type check and reader, with tests (C).
2. Backend: "Choose for me" (`category=AUTO`), `category_source`, strict scan, tests (B).
3. Backend: the `rx` text rule (D).
4. Board frame and brief for the upload sheet, for Krishna's OK.
5. App: multi-file upload sheet, "Choose for me", "Filed for you" label, en/te/hi strings,
   web and phone, check-icons, browser journey (A, B).

## 7. Tests

- Unit: type sniffing for docx, docm, doc, plain zip, zip bomb; reader limits; AUTO filing by
  name, by text, and unmatched; student pick never overridden; strict scan on AUTO.
- Screen: each file state, 21st file refused, duplicate shown, one failure does not stop others,
  reduced motion, keyboard, screen-reader labels.
- Browser journey: upload five mixed files, see them filed, move one, upload its twin.

## 8. Decisions for Krishna

- **R1.** Batch limit of 20 files, 10 MB each. (Recommended.)
- **R2.** Add "Choose for me" while keeping the six folders and never overriding a pick.
  (Recommended. The alternative, removing the folder choice, reverses D2.)
- **R3.** Accept `.docx` only; refuse `.doc` and `.docm`. (Recommended.)
- **R4.** Video deferred to its own plan. (Recommended.)
- **R5.** The `rx` text rule inside Prescription. (Recommended.)
- **R6.** Named reviewer: Krishna. The clinical lead sees the "Filed for you" wording.
