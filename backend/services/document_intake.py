"""
services.document_intake — Document extraction with an explicit review gate.

When a document is uploaded, it is queued for extraction. ``extract_fields`` first
gets the document's actual printed text from ``services/document_ocr.py`` (pypdf for
a PDF that carries its text, the OCR service for a scan or an image — never a plain
byte-decode of binary content, which
only ever produced garbage or nothing for the image/PDF uploads this app actually
accepts), then runs deterministic heuristics (keyword/date matching) over that text
to produce a DRAFT with per-field confidence. Fields below a threshold (or that
cannot be read) are left unknown and pushed to the review queue.

Extraction never fabricates a value — every field is either matched from the text
or marked unknown/pending review. When the document's text cannot be read at all
(the reader is off, unavailable, or the PDF is a scan with no embedded text), no
fields are invented from garbage bytes either: the draft says plainly that reading
failed, via ``draft["read"]``, and the caller sets the intake's status accordingly
(``QUEUED`` — try again once the reader is configured — or ``FAILED``).
"""
from __future__ import annotations

import logging
import math
import re
import time
import uuid
from typing import List

from sqlalchemy import case, delete, or_, select, update

from core import workflow_models as M
from core.settings_registry import setting
from services import document_classifier, document_filing

logger = logging.getLogger(__name__)

# States extract_fields can report for the read step (draft["read"]["state"]).
READ_OK = "OK"
READ_NOT_CONFIGURED = "NOT_CONFIGURED"
READ_UNAVAILABLE = "UNAVAILABLE"
READ_FAILED = "FAILED"

# DocumentIntake.status values this module owns (core/workflow_models.py).
INTAKE_QUEUED = "QUEUED"
INTAKE_READING = "READING"
INTAKE_DRAFT = "DRAFT"
INTAKE_FAILED = "FAILED"


def extract_fields(content: bytes, title: str, category: str, mime_type: str = "",
                   preread: tuple[str, dict] | None = None) -> dict:
    """Extract a draft of fields from document content (heuristic, no invention).

    ``preread`` is ``(text, read_state)`` from a caller that has already read the
    document (services/document_filing.py does, once, on upload); the document is then
    not read a second time.

    ``mime_type`` selects the real reader (services/document_ocr.py). Without one
    recognised, content is treated as already-plain text (the old behaviour) —
    which is correct for nothing this app's upload endpoint actually accepts today,
    since it only allows PDF/PNG/JPEG, but keeps this function honest for a caller
    that passes plain text directly (e.g. a future text-note intake).
    """
    text, read = preread if preread is not None else _read(content, mime_type)
    lower = text.lower()

    draft = {"title": title, "category": category, "read": read}
    fields: List[dict] = []

    if not text:
        return {"draft": draft, "fields": fields, "text": ""}

    # Date: only record if a plausible date is present.
    date_match = re.search(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", text)
    if date_match:
        fields.append({"field": "document_date", "value": date_match.group(0), "confidence": 0.8})

    # Provider: "Dr <name>" if present.
    doctor = re.search(r"dr\.?\s+([a-z]+(?:\s+[a-z]+){0,2})", text, re.IGNORECASE)
    if doctor:
        fields.append({"field": "provider", "value": doctor.group(1).strip().title(), "confidence": 0.7})

    # Document type, only when the text supports it. services/document_classifier.py
    # matches whole words and phrases; the old substring table found "rx" in "pyrexia"
    # and "lab" in "available".
    by_text = document_classifier.classify_text(text)
    if by_text.matched:
        fields.append({"field": "document_type", "value": by_text.category, "confidence": by_text.confidence})

    # Medication names: only those that appear verbatim in the text (never invented).
    # Exclude file-format tokens, common words, and single-letter/stopword matches.
    stop_tokens = {"pdf", "png", "jpeg", "jpg", "report", "result", "name", "date", "the", "and", "patient",
                   "test", "value", "unit", "no", "not", "with", "for", "from", "this", "that", "per", "each",
                   "once", "daily", "twice", "mg", "ml", "tablet", "capsule"}
    for token in re.findall(r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?", text):
        t = token.strip()
        tl = t.lower()
        words = tl.split()
        if len(words) > 2:
            continue
        if any(w in stop_tokens for w in words):
            continue
        if all(w in lower for w in words):
            fields.append({"field": "medication", "value": t, "confidence": 0.5})

    return {"draft": draft, "fields": fields, "text": text}


def intake_status_for(draft: dict) -> str:
    """The DocumentIntake.status that fits a draft's read outcome.

    OK → DRAFT (fields, if any, go to the usual per-field review). Reader not yet
    configured/available → QUEUED (nothing wrong with the document; try again once
    document_ocr is switched on). Reader ran but could not read this file (a scan
    with no embedded text, a corrupt PDF) → FAILED.
    """
    state = (draft.get("read") or {}).get("state", READ_OK)
    if state == READ_OK:
        return INTAKE_DRAFT
    if state == READ_FAILED:
        return INTAKE_FAILED
    return INTAKE_QUEUED


def _read(content: bytes, mime_type: str) -> tuple[str, dict]:
    from services import document_ocr

    mime = (mime_type or "").lower()
    if mime in document_ocr.IMAGE_MIME_TYPES or mime == document_ocr.PDF_MIME_TYPE:
        try:
            result = document_ocr.read_document(content, mime)
            return result.text, {"reader": result.engine, "state": READ_OK}
        except document_ocr.ReaderUnavailable as exc:
            return "", {"reader": "", "state": exc.state}
        except document_ocr.ReadFailed:
            return "", {"reader": "", "state": READ_FAILED}
    return _decode(content), {"reader": "decode", "state": READ_OK}


def _decode(content: bytes) -> str:
    for enc in ("utf-8", "latin-1"):
        try:
            return content.decode(enc)
        except UnicodeDecodeError:
            continue
    return ""


# ── the queue: enqueue on upload, read in the worker ────────────────────────────
#
# Reading a document is the slow part (a scanned page takes about two seconds, so
# a six-page report is past the app's 20 s request budget), and it must never hold
# an upload open. The upload therefore writes one QUEUED row and returns; the
# periodic job ``document_intake_reconcile`` (services/workflow_scheduler.py)
# calls process_queued, which reads, files, extracts and indexes each document in
# turn. Ordering is oldest first, so a burst is read in the order it arrived.


def enqueue(db, *, document_id: str, account_id: str) -> str:
    """Queue a stored document for reading. Writes one row; reads nothing."""
    intake_id = f"int_{uuid.uuid4().hex[:10]}"
    db.add(M.DocumentIntake(id=intake_id, document_id=document_id, account_id=account_id,
                            status=INTAKE_QUEUED, extractor="heuristic", draft={},
                            created_at=time.time()))
    return intake_id


class ClaimLost(RuntimeError):
    """A retired or expired reader must not publish any part of its outcome."""


def _claim(db, intake) -> float | None:
    """Take one queued intake atomically, returning the winner's completion fence.

    The comparison is against the values this pass actually read, so a worker that
    lost the race updates nothing. The claim is committed on its own: the document
    is then read with no transaction open (a slow OCR service must not hold a
    connection), and a worker killed mid-read leaves a claim another worker may
    take once ``documents.intake_claim_seconds`` have passed.
    """
    # Monotone per-intake fence, even if the wall clock repeats or moves backward.
    claimed_at = max(time.time(), math.nextafter(intake.processed_at, math.inf))
    claimed = db.execute(
        update(M.DocumentIntake)
        .where(M.DocumentIntake.id == intake.id,
               M.DocumentIntake.status == intake.status,
               M.DocumentIntake.processed_at == intake.processed_at)
        .values(status=INTAKE_READING, processed_at=claimed_at)
        .execution_options(synchronize_session=False)
    ).rowcount == 1
    db.commit()
    return claimed_at if claimed else None


def _guard_claim(db, intake_id: str, claimed_at: float, claim_window: int) -> None:
    """Hold the current claim lock through every outcome/metadata/index write."""
    with db.no_autoflush:
        row = db.scalar(select(M.DocumentIntake).where(M.DocumentIntake.id == intake_id)
                        .with_for_update().execution_options(populate_existing=True))
    if (row is None or row.status != INTAKE_READING or row.processed_at != claimed_at
            or time.time() >= claimed_at + claim_window):
        raise ClaimLost("Document read claim retired")


def _store(db, intake_id: str, status: str, draft: dict, fields: list[dict]) -> None:
    """Write the outcome and replace the fields still waiting for review.

    A field the student has already reviewed is left alone: a retry rewrites the
    queue, never the student's own decisions.
    """
    db.execute(delete(M.IntakeReviewItem).where(M.IntakeReviewItem.intake_id == intake_id,
                                                M.IntakeReviewItem.status == "PENDING"))
    for field in fields:
        db.add(M.IntakeReviewItem(id=f"ir_{uuid.uuid4().hex[:10]}", intake_id=intake_id,
                                  field=field["field"], value=field["value"],
                                  confidence=field["confidence"], status="PENDING"))
    completed_at = time.time()
    db.execute(update(M.DocumentIntake).where(M.DocumentIntake.id == intake_id)
               .values(status=status, draft=draft, processed_at=case(
                   (M.DocumentIntake.processed_at >= completed_at, M.DocumentIntake.processed_at),
                   else_=completed_at))
               .execution_options(synchronize_session=False))


def process_queued(db, *, limit: int) -> dict:
    """Read, file and extract up to ``limit`` queued documents. Returns counts only.

    Counts only: this runs in a periodic job whose summary an operator reads, and a
    student's document id, file name or text must never travel there (AGENTS.md 9).
    One document failing never stops the pass, and nothing the reader does escapes
    as an exception: the record is the student's either way and stays unfiled.

    This function commits for itself, per document: each read happens with no
    transaction open, and its outcome is durable before the next document starts.
    """
    timeout = setting("documents.intake_read_timeout_seconds", db)
    claim_window = max(setting("documents.intake_claim_seconds", db),
                       timeout + setting("documents.intake_processing_margin_seconds", db))
    max_attempts = setting("documents.intake_max_attempts", db)
    now = time.time()
    candidates = db.execute(
        select(M.DocumentIntake.id, M.DocumentIntake.document_id, M.DocumentIntake.account_id,
               M.DocumentIntake.status, M.DocumentIntake.processed_at, M.DocumentIntake.draft)
        .where(or_(M.DocumentIntake.status == INTAKE_QUEUED,
                   (M.DocumentIntake.status == INTAKE_READING)
                   & (M.DocumentIntake.processed_at < now - claim_window)))
        .order_by(M.DocumentIntake.created_at)
        .limit(max(1, int(limit)))
    ).all()

    counts = {"read": 0, "drafted": 0, "failed": 0, "requeued": 0, "skipped": 0}
    for intake in candidates:
        stop = db.info.get("worker_stop")
        if stop is not None and stop.is_set():
            break
        claimed_at = _claim(db, intake)
        if claimed_at is None:
            counts["skipped"] += 1   # another worker took it, or it was already done
            continue
        try:
            outcome = _process_one(db, intake, timeout=timeout, max_attempts=max_attempts,
                                   claimed_at=claimed_at, claim_window=claim_window)
        except ClaimLost:
            db.rollback()
            counts["skipped"] += 1
            continue
        except Exception as exc:  # noqa: BLE001 - one document must not stop the pass
            db.rollback()
            logger.warning("queued document read failed: %s", type(exc).__name__)
            outcome = INTAKE_FAILED
            try:
                _guard_claim(db, intake.id, claimed_at, claim_window)
                _store(db, intake.id, INTAKE_FAILED, {"attempts": _attempts(intake.draft) + 1}, [])
                db.commit()
            except ClaimLost:
                db.rollback()
                counts["skipped"] += 1
                continue
            except Exception:  # noqa: BLE001 - a failed write leaves the claim to expire
                db.rollback()
        counts["read"] += 1
        progress = db.info.get("worker_progress")
        if progress is not None:
            progress()
        if outcome == INTAKE_DRAFT:
            counts["drafted"] += 1
        elif outcome == INTAKE_FAILED:
            counts["failed"] += 1
        else:
            counts["requeued"] += 1
    return counts


def _attempts(draft) -> int:
    try:
        return int((draft or {}).get("attempts", 0))
    except (TypeError, ValueError):
        return 0


def _process_one(db, intake, *, timeout: int, max_attempts: int,
                 claimed_at: float, claim_window: int) -> str:
    """Read one claimed document and store its outcome. Returns the intake's new status."""
    row = db.get(M.Document, intake.document_id)
    attempts = _attempts(intake.draft) + 1
    if row is None:
        _guard_claim(db, intake.id, claimed_at, claim_window)
        _store(db, intake.id, INTAKE_FAILED, {"attempts": attempts}, [])
        db.commit()
        return INTAKE_FAILED

    def guard() -> None:
        _guard_claim(db, intake.id, claimed_at, claim_window)
        # A student may have confirmed the folder while the service was reading.
        with db.no_autoflush:
            db.refresh(row, with_for_update=True)

    filed = document_filing.read_and_file(db, row, timeout_seconds=timeout, before_store=guard)
    result = extract_fields(row.content, row.title, row.category, row.mime_type,
                            preread=(filed.text, filed.read))
    fields = result["fields"] + document_filing.review_fields(row, filed)
    status = intake_status_for(result["draft"])
    # A reader that is off or unreachable is a reason to try again, not to give up —
    # but only for so long. Past the limit the student is told plainly, not left queued.
    if status == INTAKE_QUEUED and attempts >= max_attempts:
        status = INTAKE_FAILED
    _store(db, intake.id, status, {"draft": result["draft"], "fields": fields, "attempts": attempts}, fields)
    if result["draft"]["read"]["state"] == READ_OK:
        from services import personal_document_rag
        personal_document_rag.index_document(db, row.id, row.account_id, result["text"])
    if time.time() >= claimed_at + claim_window:
        raise ClaimLost("Document read claim expired before commit")
    db.commit()
    return status

