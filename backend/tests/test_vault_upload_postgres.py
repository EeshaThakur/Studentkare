"""Verify that concurrent vault uploads of the same bytes share one record."""
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Event

import pytest
from fastapi import Response, UploadFile
from sqlalchemy import select, text
from starlette.datastructures import Headers
from test_personal_document_rag_postgres import (  # noqa: F401 — shared migrated PostgreSQL fixture
    PAUSE_SECONDS,
    WAIT_SECONDS,
    migrated_engine,
    seed,
    session,
    wait,
    wait_for_blocker,
)

from core import workflow_models as M
from services import document_filing, workflow_api


@pytest.mark.parametrize("second_category", ["LAB", "AUTO"])
def test_parallel_uploads_reuse_the_committed_document(migrated_engine, monkeypatch, second_category):
    account_id, _ = seed(migrated_engine)
    content = b"%PDF-1.4\nSynthetic test document"
    winner_prepared, second_started, release = Event(), Event(), Event()
    pids = {}
    audit = workflow_api.audit

    def pause_before_commit(db, user, action, resource_id):
        audit(db, user, action, resource_id)
        if action == "DOCUMENT_UPLOADED" and not winner_prepared.is_set():
            winner_prepared.set()
            assert release.wait(PAUSE_SECONDS), "first upload fixture was not released"

    monkeypatch.setattr(workflow_api, "audit", pause_before_commit)
    monkeypatch.setattr(workflow_api, "scan_file_for_viruses", lambda *args, **kwargs: True)

    def upload(label, category):
        with session(migrated_engine) as db, BytesIO(content) as stream:
            pids[label] = db.scalar(text("SELECT pg_backend_pid()"))
            if label == "second":
                second_started.set()
            response = Response(status_code=201)
            file = UploadFile(stream, filename="report.pdf", headers=Headers({"content-type": "application/pdf"}))
            result = workflow_api.upload_document(response, "Synthetic report", category, file, {"id": account_id}, db)
            return response.status_code, result

    with ThreadPoolExecutor(max_workers=2) as workers:
        winner = workers.submit(upload, "first", "LAB")
        try:
            wait(winner_prepared)
            loser = workers.submit(upload, "second", second_category)
            wait(second_started)
            wait_for_blocker(migrated_engine, pids["second"], pids["first"], loser)
        finally:
            release.set()
        created, original = winner.result(timeout=WAIT_SECONDS)
        reused, duplicate = loser.result(timeout=WAIT_SECONDS)

    assert (created, original["duplicate"]) == (201, False)
    assert (reused, duplicate["duplicate"], duplicate["id"]) == (200, True, original["id"])
    with session(migrated_engine) as db:
        records = db.scalars(select(M.Document.id).where(
            M.Document.account_id == account_id, M.Document.checksum_sha256 == document_filing.checksum(content),
        )).all()
        assert records == [original["id"]]
