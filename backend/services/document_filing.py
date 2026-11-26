"""Filing an uploaded health record: read it, pick its subfolder, remember why.

Plan docs/plans/tier1-document-autofile-2026-11-13.md. What this module may and may not do:

* The **category** of a record is the student's own pick at upload. Nothing here changes it.
* It fills ``doc_kind`` (the subfolder inside that category) from
  ``services/document_classifier.py`` and stores how it got there
  (``classification_source``, confidence, engine, text length).
* Once the student sets a subfolder themselves (``kind_verified``), no rule, reclassify or
  backfill touches it again, and the choice is remembered for the next upload with the same
  file name (``care_document_label_corrections``).
* Reading and filing are not safety gates, so a failure here must never cost the student
  their upload: the endpoint commits the record first, and ``read_and_file`` catches,
  records an event code, and leaves the record ``unfiled``. The virus scan and
  authentication are gates; they live in the upload endpoint and stay fail-closed.
* Consent is a gate too, and it denies: a document is sent to the OCR service only when
  the student has switched on document analysis (the ``DOCUMENT_AI_ANALYSIS`` consent
  that already gates indexing). No consent, or a consent that cannot be read, means the
  document stays in this process and only a PDF's own text is used.
* The bulk filing transaction ends before reading. Each outbound request uses a separate
  authorization transaction, holding the account lock through that bounded request so
  withdrawal cannot commit between the final consent check and transmission.
* Nothing here logs a file name, a title or document text (AGENTS.md guardrail 9).
"""
from __future__ import annotations

import hashlib
import logging
import re
import time
import uuid
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass, field

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session as DBSession

from core import workflow_models as M
from core.settings_registry import setting
from services import document_classifier as classifier
from services import document_ocr

logger = logging.getLogger(__name__)

# draft["read"]["state"] values (the same strings services/document_intake.py reports).
READ_OK = "OK"
READ_FAILED = "FAILED"

CROSS_CHECK_DATE_MISMATCH = "DATE_MISMATCH"
# Review-queue field names this module adds.
FIELD_SUGGESTED_CATEGORY = "suggested_category"
FIELD_DATE_CONFLICT = "document_date_conflict"
# "Choose for me" uploads: the folder we picked (for the student to confirm), or that we
# could not tell what the record is.
FIELD_AUTO_CATEGORY = "auto_category"
FIELD_UNRECOGNISED = "unrecognised_record"

# Document.category_source values.
CATEGORY_BY_STUDENT_AT_UPLOAD = ""
CATEGORY_AUTO = "auto"
CATEGORY_CONFIRMED = "student"

SKIP_VERIFIED = "verified"
SKIP_NO_BETTER_MATCH = "no_better_match"
NEVER_FILED = "never_filed"

_DATE = re.compile(r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b")


@dataclass
class Filed:
    """What reading and filing one document produced."""
    text: str = ""
    read: dict = field(default_factory=dict)
    suggestion: classifier.Classification = classifier.NO_MATCH


def checksum(content: bytes) -> str:
    return hashlib.sha256(content).hexdigest()


def find_duplicate(db: DBSession, account_id: str, digest: str, category: str) -> str | None:
    """Check for a duplicate while holding the upload lock until the transaction ends.

    Per category on purpose: flows such as sending a prescription to a pharmacist key on
    the category, so the same file filed again under another category is a new record.
    A "Choose for me" upload (``classifier.AUTO``) has no category yet, so the same bytes
    anywhere in the vault are the same record.
    """
    if not digest:
        return None
    if db.get_bind().dialect.name == "postgresql":
        # AUTO can match any category, so all uploads of these bytes for this
        # account share a lock. Different files can still upload in parallel.
        key = hashlib.blake2b(f"{account_id}:{digest}".encode(), digest_size=8, person=b"sk-vault-upload").digest()
        db.execute(select(func.pg_advisory_xact_lock(int.from_bytes(key, byteorder="big", signed=True))))
    stmt = select(M.Document.id).where(M.Document.account_id == account_id, M.Document.checksum_sha256 == digest)
    if category != classifier.AUTO:
        stmt = stmt.where(M.Document.category == category)
    return db.scalar(stmt.order_by(M.Document.created_at).limit(1))


def starting_category(file_name: str) -> str:
    """Where a "Choose for me" upload is stored before it is read: by its file name, or Other."""
    by_name = classifier.classify_file_name(file_name)
    return by_name.category if by_name.matched else classifier.FALLBACK_CATEGORY


def _learned_anywhere(db: DBSession, account_id: str, file_name: str) -> tuple[str, str] | None:
    """The student's latest correction for this file name in any folder, as ``(category, kind)``."""
    norm = classifier.normalise_file_name(file_name)
    if not classifier.is_distinctive_name(norm):
        return None
    found = db.execute(select(M.DocumentLabelCorrection.category, M.DocumentLabelCorrection.corrected_kind).where(
        M.DocumentLabelCorrection.account_id == account_id,
        M.DocumentLabelCorrection.file_name_norm == norm)
        .order_by(M.DocumentLabelCorrection.created_at.desc()).limit(1)).first()
    return (found.category, found.corrected_kind) if found else None


def _learned(db: DBSession, account_id: str, file_name: str, category: str) -> tuple[str, str] | None:
    norm = classifier.normalise_file_name(file_name)
    if not classifier.is_distinctive_name(norm):
        return None
    kind = db.scalar(select(M.DocumentLabelCorrection.corrected_kind).where(
        M.DocumentLabelCorrection.account_id == account_id,
        M.DocumentLabelCorrection.file_name_norm == norm,
        M.DocumentLabelCorrection.category == category))
    return (category, kind) if kind else None


def _record_attempts(db: DBSession, row: M.Document, attempts: list[document_ocr.Attempt]) -> None:
    now = time.time()
    for attempt in attempts:
        db.add(M.OcrJob(id=uuid.uuid4().hex, account_id=row.account_id, document_id=row.id, engine=attempt.engine,
                        ok=attempt.ok, pages=attempt.pages, ms=attempt.ms, rotation=attempt.rotation,
                        error_code=attempt.error_code, created_at=now))


def _dates_disagree(first: str, second: str) -> bool:
    """Both readings name a date and they have none in common."""
    one, two = set(_DATE.findall(first)), set(_DATE.findall(second))
    return bool(one) and bool(two) and one.isdisjoint(two)


def _service_allowed(db: DBSession, account_id: str) -> bool:
    """May this student's documents be sent to the OCR service? Anything but a clear yes is no."""
    from services import personal_document_rag

    try:
        return personal_document_rag.consent_given(db, account_id) is True
    except Exception as exc:  # noqa: BLE001 - a consent that cannot be read denies
        logger.warning("document consent unreadable: %s", type(exc).__name__)
        return False


@contextmanager
def _dispatch_guard(bind, account_id: str, document_id: str, timeout: float):
    """Serialize each outbound request with withdrawal using a fresh owner lock.

    The bulk filing transaction stays closed. A separate read-only transaction
    holds FOR SHARE through one bounded service request, so withdrawal cannot
    commit between authorization and sending bytes. It ends before a rotation
    retry or any filing/index write. Failures deny before the transport is entered.
    """
    from services import personal_document_rag

    with DBSession(bind=bind, autoflush=False, expire_on_commit=False) as gate:
        try:
            if gate.get_bind().dialect.name == "postgresql":
                milliseconds = str(max(1, int(timeout * 1000)))
                gate.execute(select(func.set_config("lock_timeout", milliseconds, True)))
                gate.execute(select(func.set_config("statement_timeout", milliseconds, True)))
            allowed = (personal_document_rag.lock_analysis_account(gate, account_id, shared=True)
                       and personal_document_rag.consent_given(gate, account_id)
                       and gate.scalar(select(M.Account.active).where(M.Account.id == account_id)) is True
                       and gate.scalar(select(M.Document.id).where(
                           M.Document.id == document_id, M.Document.account_id == account_id)) is not None)
        except Exception:  # noqa: BLE001 — unreadable authorization denies before any transport
            raise document_ocr.ReaderUnavailable(document_ocr.UNAVAILABLE) from None
        if not allowed:
            raise document_ocr.ReaderUnavailable(document_ocr.NOT_PERMITTED)
        try:
            yield
        finally:
            gate.rollback()


def _read(content: bytes, mime_type: str, *, min_chars: int, timeout: float,
          allow_service: bool, service_guard: document_ocr.ServiceGuard | None = None) -> tuple[str, dict, list[document_ocr.Attempt]]:
    """The document's text, the read state for the intake draft, and every attempt made."""
    try:
        result = document_ocr.read_document(content, mime_type, min_chars=min_chars, timeout=timeout,
                                            allow_service=allow_service, service_guard=service_guard)
    except document_ocr.ReaderUnavailable as exc:
        return "", {"reader": "", "state": exc.state}, exc.attempts
    except document_ocr.ReadFailed as exc:
        # Every attempt failed for a reason that says nothing about the document
        # (timeout, unreachable, a bad answer): worth another attempt later, so it is
        # "not available" rather than "cannot be read". A file the reader genuinely
        # could not read (NO_TEXT, PARSE_FAILED) stays FAILED.
        # The last attempt is the one that decided it: if it timed out or could not
        # reach the service, nothing was learned about the document and another
        # attempt may succeed. A file the reader genuinely could not read (NO_TEXT,
        # PARSE_FAILED) stays FAILED.
        transient = bool(exc.attempts) and exc.attempts[-1].error_code in document_ocr.TRANSIENT_ERRORS
        state = document_ocr.UNAVAILABLE if transient else READ_FAILED
        return "", {"reader": "", "state": state}, exc.attempts
    read = {"reader": result.engine, "state": READ_OK}
    if result.embedded_text and _dates_disagree(result.embedded_text, result.text):
        read["cross_check"] = CROSS_CHECK_DATE_MISMATCH
    return result.text, read, result.attempts


def file_by_name(db: DBSession, row: M.Document) -> classifier.Classification:
    """File by file name and the student's own corrections. Reads no bytes, calls no service.

    This runs inside the upload request, so it must be instant. A record whose name says
    nothing stays ``unfiled`` until the worker reads it (``read_and_file``); the student
    sees that as "sorting", not as an error.
    """
    suggestion = _classify(db, row, "")
    _apply_filing(row, suggestion)
    return suggestion


def _classify(db: DBSession, row: M.Document, text: str) -> classifier.Classification:
    """Classify a record, and choose its folder too when the student asked us to.

    "Choose for me" (``category_source == CATEGORY_AUTO``, not yet confirmed): the file
    name, then the text, across every folder, and the student's latest move of a file
    with this name wins. Nothing matched means Other. Any other record is classified
    inside the folder the student picked, which is never changed here.
    """
    if row.category_source == CATEGORY_AUTO and not row.kind_verified:
        suggestion = classifier.classify(row.filename, text,
                                         learned=_learned_anywhere(db, row.account_id, row.filename))
        row.category = suggestion.category if suggestion.matched else classifier.FALLBACK_CATEGORY
        return suggestion
    return classifier.classify(row.filename, text, category=row.category,
                               learned=_learned(db, row.account_id, row.filename, row.category))


def _apply_filing(row: M.Document, suggestion: classifier.Classification) -> None:
    """Set ``doc_kind`` and its provenance from a classification. Never touches a verified kind."""
    if row.kind_verified:
        return
    row.doc_kind = classifier.kind_for(row.category, suggestion)
    filed = row.doc_kind != classifier.UNFILED
    # Provenance describes the subfolder actually used; an unfiled record has none.
    row.classification_source = suggestion.source if filed else classifier.SOURCE_NONE
    row.classification_confidence = suggestion.confidence if filed else classifier.CONFIDENCE_NONE


def _file(db: DBSession, row: M.Document, text: str, engine: str) -> classifier.Classification:
    """Set ``doc_kind`` and its provenance. Leaves a subfolder the student chose alone."""
    row.ocr_engine = engine
    row.ocr_text_len = len(text)
    suggestion = _classify(db, row, text)
    _apply_filing(row, suggestion)
    return suggestion


def read_and_file(db: DBSession, row: M.Document, *, timeout_seconds: int | None = None,
                  before_store: Callable[[], None] | None = None) -> Filed:
    """Read a stored document, log the attempts, and file it. Never raises.

    Commits the session before the reader runs (the caller must have nothing half-done
    pending). Dispatch holds a separate authorization transaction through each bounded
    service request. On any failure the record is left ``unfiled`` and the upload carries on: a student must not
    lose a record because a reader or a classifier fell over.

    ``timeout_seconds`` overrides the upload budget for a caller that is not holding a
    request open (the queued-read worker), which may wait minutes for a long scan.
    """
    filed = Filed(read={"reader": "", "state": READ_FAILED})
    try:
        content, mime_type = row.content, row.mime_type
        account_id, document_id, bind = row.account_id, row.id, db.get_bind()
        options = {"min_chars": setting("documents.min_text_chars", db),
                   "timeout": (timeout_seconds if timeout_seconds is not None
                               else setting("documents.ocr_timeout_seconds", db)),
                   "allow_service": _service_allowed(db, account_id),
                   "service_guard": lambda budget: _dispatch_guard(bind, account_id, document_id, budget)}
        db.commit()   # release the bulk transaction; dispatch uses its own bounded owner lock
        filed.text, filed.read, attempts = _read(content, mime_type, **options)
        if before_store is not None:
            before_store()
        with db.begin_nested():
            _record_attempts(db, row, attempts)
            filed.suggestion = _file(db, row, filed.text, filed.read.get("reader", ""))
    except Exception as exc:  # noqa: BLE001 - filing is best-effort; the upload must survive it
        if before_store is not None:
            before_store()  # stale failure cleanup must be fenced too
        logger.warning("document filing failed: %s", type(exc).__name__)
        filed = Filed(read={"reader": "", "state": READ_FAILED})
        row.ocr_engine, row.ocr_text_len = "", 0
        if not row.kind_verified:
            row.doc_kind = classifier.UNFILED
            row.classification_source = classifier.SOURCE_NONE
            row.classification_confidence = classifier.CONFIDENCE_NONE
    return filed


def review_fields(row: M.Document, filed: Filed) -> list[dict]:
    """Extra items for the owner's review queue: things filing noticed but did not act on."""
    fields: list[dict] = []
    suggestion = filed.suggestion
    if row.category_source == CATEGORY_AUTO:
        # We chose the folder: ask the student to confirm it, or say we could not tell.
        if suggestion.matched:
            fields.append({"field": FIELD_AUTO_CATEGORY, "value": row.category, "confidence": suggestion.confidence})
        else:
            fields.append({"field": FIELD_UNRECOGNISED, "value": "", "confidence": classifier.CONFIDENCE_NONE})
    elif suggestion.matched and suggestion.category != row.category:
        # The rules read this as a different category. The student's pick stands.
        fields.append({"field": FIELD_SUGGESTED_CATEGORY, "value": suggestion.category,
                       "confidence": suggestion.confidence})
    if filed.read.get("cross_check") == CROSS_CHECK_DATE_MISMATCH:
        # The file's own text and the scan reading disagree on the date: neither is trusted.
        fields.append({"field": FIELD_DATE_CONFLICT, "value": "", "confidence": classifier.CONFIDENCE_NONE})
    return fields


def _correction(db: DBSession, account_id: str, norm: str, category: str) -> M.DocumentLabelCorrection | None:
    return db.scalar(select(M.DocumentLabelCorrection).where(
        M.DocumentLabelCorrection.account_id == account_id,
        M.DocumentLabelCorrection.file_name_norm == norm,
        M.DocumentLabelCorrection.category == category))


def set_kind(db: DBSession, row: M.Document, kind: str) -> None:
    """The student files a record themselves. Remembered for the same file name next time.

    ``unfiled`` is a valid choice ("leave this one out of the subfolders"); it also forgets
    any correction stored for that file name. Nothing is remembered for a file name that
    says nothing about the record ("image.jpg", "scan 1.pdf").
    """
    if not classifier.is_valid_kind(row.category, kind):
        raise ValueError("unsupported subfolder for this category")
    norm = classifier.normalise_file_name(row.filename)
    existing = _correction(db, row.account_id, norm, row.category)
    if kind == classifier.UNFILED or not classifier.is_distinctive_name(norm):
        if existing:
            db.delete(existing)
    else:
        by_rule = classifier.classify_file_name(row.filename)
        said_kind = classifier.kind_for(row.category, by_rule)
        if existing:
            existing.corrected_kind = kind
            existing.rule_said_kind, existing.rule_said_source = said_kind, by_rule.source
            existing.created_at = time.time()
        else:
            db.add(M.DocumentLabelCorrection(
                id=uuid.uuid4().hex, account_id=row.account_id, file_name_norm=norm, category=row.category,
                corrected_kind=kind, rule_said_kind=said_kind, rule_said_source=by_rule.source,
                created_at=time.time()))
    row.doc_kind = kind
    row.classification_source = classifier.SOURCE_MANUAL
    row.classification_confidence = classifier.CONFIDENCE_LEARNED
    row.kind_verified = True


def set_category(db: DBSession, row: M.Document, category: str) -> None:
    """The student puts a record in a folder themselves (or confirms the one we chose).

    From here the folder is theirs and filing never changes it. When the folder changes,
    the subfolder is taken from the file name if it fits the new folder, else ``unfiled``,
    and the move is remembered for the next "Choose for me" upload with that file name.
    """
    if category not in classifier.CATEGORIES:
        raise ValueError("unsupported folder")
    moved = category != row.category
    row.category = category
    row.category_source = CATEGORY_CONFIRMED
    if not moved:
        return
    by_rule = classifier.classify_file_name(row.filename)
    row.doc_kind = classifier.kind_for(category, by_rule)
    filed = row.doc_kind != classifier.UNFILED
    row.classification_source = by_rule.source if filed else classifier.SOURCE_NONE
    row.classification_confidence = by_rule.confidence if filed else classifier.CONFIDENCE_NONE
    row.kind_verified = False
    norm = classifier.normalise_file_name(row.filename)
    if not classifier.is_distinctive_name(norm):
        return
    existing = _correction(db, row.account_id, norm, category)
    if existing:
        existing.corrected_kind, existing.created_at = row.doc_kind, time.time()
    else:
        db.add(M.DocumentLabelCorrection(
            id=uuid.uuid4().hex, account_id=row.account_id, file_name_norm=norm, category=category,
            corrected_kind=row.doc_kind, rule_said_kind=classifier.kind_for(by_rule.category, by_rule),
            rule_said_source=by_rule.source, created_at=time.time()))


def _proposal(category: str, current_kind: str, verified: bool, suggestion: classifier.Classification) -> dict:
    """What a re-run would do to one document. Pure: the same answer dry or applied."""
    out = {"from": current_kind or NEVER_FILED, "to": current_kind or NEVER_FILED,
           "matchedVia": suggestion.source, "changed": False, "skipped": None}
    if verified:
        out["skipped"] = SKIP_VERIFIED
        return out
    new_kind = classifier.kind_for(category, suggestion)
    if new_kind == classifier.UNFILED and current_kind not in ("", classifier.UNFILED):
        # The rules find nothing now; an earlier filing (say, from the scan's text) stays.
        out["skipped"] = SKIP_NO_BETTER_MATCH
        return out
    out["to"] = new_kind
    out["changed"] = new_kind != current_kind
    return out


def reclassify(db: DBSession, row: M.Document, *, apply: bool) -> dict:
    """Re-run the rules on one document. Dry-run unless ``apply``; safe to run twice.

    Uses the file name, the student's stored corrections and, for a PDF while the reader
    is on, the text the file itself carries. It does not send the document to the OCR
    service again.
    """
    text = ""
    if (row.mime_type or "").lower() == document_ocr.PDF_MIME_TYPE and \
            document_ocr.status()["state"] != document_ocr.NOT_CONFIGURED:
        text, _attempt = document_ocr.embedded_pdf_text(row.content)
    suggestion = classifier.classify(row.filename, text, category=row.category,
                                     learned=_learned(db, row.account_id, row.filename, row.category))
    proposal = _proposal(row.category, row.doc_kind, row.kind_verified, suggestion)
    proposal["applied"] = False
    if apply and proposal["changed"]:
        row.doc_kind = proposal["to"]
        row.classification_source = suggestion.source
        row.classification_confidence = suggestion.confidence
        proposal["applied"] = True
    return proposal


def backfill(db: DBSession, *, apply: bool) -> dict:
    """Walk every stored document and re-file by file name and stored corrections.

    Reads no document bytes and no text. Returns counts only: this runs for a super
    admin, who may not see a student's document ids or file names.
    """
    page_size = setting("documents.backfill_page_size", db)
    examined = changed = skipped = 0
    transitions: dict[str, int] = {}
    last_id = ""
    while True:
        rows = db.execute(
            select(M.Document.id, M.Document.account_id, M.Document.category, M.Document.filename,
                   M.Document.doc_kind, M.Document.kind_verified)
            .where(M.Document.id > last_id).order_by(M.Document.id).limit(page_size)).all()
        if not rows:
            break
        last_id = rows[-1].id
        for row in rows:
            examined += 1
            suggestion = classifier.classify(row.filename, "", category=row.category,
                                             learned=_learned(db, row.account_id, row.filename, row.category))
            proposal = _proposal(row.category, row.doc_kind, row.kind_verified, suggestion)
            if proposal["skipped"]:
                skipped += 1
                continue
            if not proposal["changed"]:
                continue
            changed += 1
            key = f'{proposal["from"]}->{proposal["to"]}'
            transitions[key] = transitions.get(key, 0) + 1
            if apply:
                # An UPDATE, not a loaded row: loading would pull the document's bytes.
                db.execute(update(M.Document).where(M.Document.id == row.id, M.Document.kind_verified.is_(False))
                           .values(doc_kind=proposal["to"], classification_source=suggestion.source,
                                   classification_confidence=suggestion.confidence))
        if apply:
            db.commit()   # a page at a time: no table-wide transaction, and a re-run picks up where it stopped
    return {"applied": apply, "examined": examined, "changed": changed, "skipped": skipped,
            "transitions": transitions}


def remove_document(db: DBSession, account_id: str, document_id: str, file_name: str, category: str) -> None:
    """A deleted record takes its read log with it, and its remembered file name too.

    The stored correction holds the normalised file name of a health record, so it goes
    when the last record with that name (in that category) goes.
    """
    db.execute(delete(M.OcrJob).where(M.OcrJob.document_id == document_id))
    norm = classifier.normalise_file_name(file_name)
    others = db.scalars(select(M.Document.filename).where(
        M.Document.account_id == account_id, M.Document.category == category, M.Document.id != document_id)).all()
    if not any(classifier.normalise_file_name(name) == norm for name in others):
        db.execute(delete(M.DocumentLabelCorrection).where(
            M.DocumentLabelCorrection.account_id == account_id,
            M.DocumentLabelCorrection.file_name_norm == norm,
            M.DocumentLabelCorrection.category == category))
