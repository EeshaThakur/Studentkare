"""Expired document work cannot overwrite a newer committed read, on SQLite and PostgreSQL."""
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from test_personal_document_rag_postgres import migrated_engine, session  # noqa: F401 - real migrated fixture
from test_workflow_scheduler_bounds import factory  # noqa: F401 - isolated SQLite fixture

from core import workflow_models as M
from services import document_filing, document_intake, document_ocr, personal_document_rag


def exercise_reclaim(sessions, monkeypatch, stale_failure):
    suffix = uuid.uuid4().hex
    owner, doc, intake = (f"{kind}-{suffix}" for kind in ("owner", "doc", "intake"))
    with sessions() as db:
        db.add(M.Account(id=owner, identifier=f"{owner}@example.test", channel="EMAIL", full_name="Synthetic Owner",
                         active=True, profile={}, created_at=time.time()))
        db.flush()
        db.add(M.Document(id=doc, account_id=owner, title="Synthetic record", category="LAB", filename="IMG.jpg",
                          mime_type="image/jpeg", content=b"Synthetic bytes", created_at=time.time()))
        db.flush()
        db.add(M.DocumentIntake(id=intake, document_id=doc, account_id=owner, status="QUEUED"))
        db.commit()
    clock = [1000.0]
    monkeypatch.setattr(document_intake, "time", SimpleNamespace(time=lambda: clock[0]))
    calls, indexed = [], []
    reading, finish_old = Event(), Event()
    monkeypatch.setattr(personal_document_rag, "index_document", lambda db, doc, owner, text: indexed.append(text))
    current_text = "Complete blood count. Dr New Reviewer. Hemoglobin 13.2 g/dL 16/11/2026"

    def read(*args, **options):
        calls.append(True)
        if len(calls) == 1:
            reading.set()
            assert finish_old.wait(30)
            if stale_failure:
                raise RuntimeError("Synthetic old reader failure")
            text = "MRI scan. Dr Old Reviewer 01/01/2026"
        else:
            text = current_text
        return text, {"reader": document_ocr.ENGINE_SERVICE, "state": "OK"}, [
            document_ocr.Attempt(document_ocr.ENGINE_SERVICE, ok=True, pages=1)]

    monkeypatch.setattr(document_filing, "_read", read)

    def old_reader():
        with sessions() as old:
            return document_intake.process_queued(old, limit=1)

    with ThreadPoolExecutor(max_workers=1) as pool:
        old = pool.submit(old_reader)
        try:
            assert reading.wait(10)
            # The other process reclaims while the old worker still waits for OCR.
            clock[0] += 901
            with sessions() as replacement:
                new = document_intake.process_queued(replacement, limit=1)
                assert (new["read"], new["drafted"]) == (1, 1)
        finally:
            finish_old.set()
        counts = old.result(timeout=10)
    assert (counts["skipped"], counts["read"], counts["failed"]) == (1, 0, 0)
    assert indexed == [current_text]
    with sessions() as db:
        row = db.get(M.DocumentIntake, intake)
        assert row.status == "DRAFT" and row.draft["attempts"] == 1
        fields = db.scalars(select(M.IntakeReviewItem).where(M.IntakeReviewItem.intake_id == intake)).all()
        assert any(field.value == "16/11/2026" for field in fields)
        assert not any(field.value == "01/01/2026" for field in fields)
        document = db.get(M.Document, doc)
        assert document.doc_kind == "blood" and document.ocr_text_len == len(current_text)
        assert len(db.scalars(select(M.OcrJob).where(M.OcrJob.document_id == doc)).all()) == 1


@pytest.mark.parametrize("stale_failure", [False, True])
def test_stale_success_and_failure_leave_newer_outcome_intact(factory, monkeypatch, stale_failure):
    exercise_reclaim(factory, monkeypatch, stale_failure)


@pytest.mark.parametrize("stale_failure", [False, True])
def test_reclaim_on_real_migrated_postgres(migrated_engine, monkeypatch, stale_failure):
    exercise_reclaim(lambda: session(migrated_engine), monkeypatch, stale_failure)


def test_claim_fence_is_unique_when_wall_clock_repeats(factory, monkeypatch):
    monkeypatch.setattr(document_intake, "time", SimpleNamespace(time=lambda: 1000.0))
    with factory() as db:
        db.add(M.DocumentIntake(id="synthetic", document_id="missing", account_id="missing", status="QUEUED"))
        db.commit()
        snapshot = db.execute(select(M.DocumentIntake.id, M.DocumentIntake.status, M.DocumentIntake.processed_at)).one()
        first = document_intake._claim(db, snapshot)
        document_intake._store(db, snapshot.id, "QUEUED", {}, [])
        db.commit()
        second_snapshot = db.execute(select(M.DocumentIntake.id, M.DocumentIntake.status, M.DocumentIntake.processed_at)).one()
        second = document_intake._claim(db, second_snapshot)
        assert second > first
        document_intake._store(db, snapshot.id, "QUEUED", {}, [])
        db.commit()
        third_snapshot = db.execute(select(M.DocumentIntake.id, M.DocumentIntake.status, M.DocumentIntake.processed_at)).one()
        third = document_intake._claim(db, third_snapshot)
        assert third > second
        with pytest.raises(document_intake.ClaimLost):
            document_intake._guard_claim(db, snapshot.id, first, 600)
