"""Prove dispatch/withdrawal ordering using actual PostgreSQL transaction blockers."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import httpx
import pytest
from sqlalchemy import text
from test_document_autofile import LONG_TEXT, PNG, _png, _reader_on
from test_personal_document_rag_postgres import (  # noqa: F401 — shared migrated PostgreSQL fixture
    PAUSE_SECONDS,
    WAIT_SECONDS,
    assert_revoked,
    migrated_engine,
    seed,
    session,
    wait,
    wait_for_blocker,
)

from core import workflow_models as M
from services import consent_ledger, document_filing, document_ocr, personal_document_rag

PURPOSE = "DOCUMENT_AI_ANALYSIS"


def observe_dispatch_lock(monkeypatch, pids, entered):
    original = personal_document_rag.lock_analysis_account

    def lock(db, account_id, *, shared=False):
        if shared:
            pids["dispatch"] = db.scalar(text("SELECT pg_backend_pid()"))
            entered.set()
        return original(db, account_id, shared=shared)

    monkeypatch.setattr(personal_document_rag, "lock_analysis_account", lock)


def read_now(engine, owner):
    with session(engine) as db:
        row = db.get(M.Document, owner[1])
        row.content, row.mime_type = _png(), PNG
        db.commit()
        filed = document_filing.read_and_file(db, row, timeout_seconds=20)
        db.commit()
        return filed


def test_withdrawal_wins_and_waiting_dispatch_never_sends(migrated_engine, monkeypatch):
    _reader_on(monkeypatch)
    owner = seed(migrated_engine)
    revoked, release, dispatching = Event(), Event(), Event()
    pids = {}
    observe_dispatch_lock(monkeypatch, pids, dispatching)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("withdrawal committed before transmission"))

    def withdraw():
        with session(migrated_engine) as db:
            pids["withdraw"] = db.scalar(text("SELECT pg_backend_pid()"))
            consent_ledger.set_optional(db, owner[0], owner[0], PURPOSE, False)
            revoked.set()
            assert release.wait(PAUSE_SECONDS), "withdrawal fixture was not released"
            db.commit()

    with ThreadPoolExecutor(max_workers=2) as workers:
        withdrawal = workers.submit(withdraw)
        try:
            wait(revoked)
            dispatch = workers.submit(read_now, migrated_engine, owner)
            wait(dispatching)
            wait_for_blocker(migrated_engine, pids["dispatch"], pids["withdraw"], dispatch)
        finally:
            release.set()
        withdrawal.result(timeout=WAIT_SECONDS)
        filed = dispatch.result(timeout=WAIT_SECONDS)
    assert filed.read["state"] == document_ocr.NOT_PERMITTED
    assert filed.text == ""
    assert_revoked(migrated_engine, owner)


def test_dispatched_request_finishes_before_waiting_withdrawal_commits(migrated_engine, monkeypatch):
    _reader_on(monkeypatch)
    owner = seed(migrated_engine)
    entered, release, withdrawing = Event(), Event(), Event()
    pids, transmitted = {}, []
    observe_dispatch_lock(monkeypatch, pids, Event())

    def post(*args, **kwargs):
        transmitted.append(kwargs["files"]["file"][1])
        entered.set()
        assert release.wait(PAUSE_SECONDS), "transport fixture was not released"
        return httpx.Response(200, json={"text": LONG_TEXT, "pages": 1})

    def withdraw():
        with session(migrated_engine) as db:
            pids["withdraw"] = db.scalar(text("SELECT pg_backend_pid()"))
            withdrawing.set()
            consent_ledger.set_optional(db, owner[0], owner[0], PURPOSE, False)
            db.commit()

    monkeypatch.setattr(httpx, "post", post)
    with ThreadPoolExecutor(max_workers=2) as workers:
        dispatch = workers.submit(read_now, migrated_engine, owner)
        try:
            wait(entered)
            withdrawal = workers.submit(withdraw)
            wait(withdrawing)
            wait_for_blocker(migrated_engine, pids["withdraw"], pids["dispatch"], withdrawal)
        finally:
            release.set()
        filed = dispatch.result(timeout=WAIT_SECONDS)
        withdrawal.result(timeout=WAIT_SECONDS)
    assert filed.read["state"] == document_filing.READ_OK
    assert filed.text == LONG_TEXT
    assert len(transmitted) == 1
    assert_revoked(migrated_engine, owner)


def test_missing_persisted_permission_denies_on_postgres(migrated_engine, monkeypatch):
    _reader_on(monkeypatch)
    owner = seed(migrated_engine, preferences=False)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("missing permission denies"))
    with pytest.raises(document_ocr.ReaderUnavailable) as denied:
        document_ocr._call_service(_png(), PNG, 10, service_guard=lambda budget: document_filing._dispatch_guard(
            migrated_engine, owner[0], owner[1], budget))
    assert denied.value.state == document_ocr.NOT_PERMITTED


def test_account_lock_timeout_denies_without_transmitting(migrated_engine, monkeypatch):
    _reader_on(monkeypatch)
    owner = seed(migrated_engine)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("timed out authorization denies"))
    with session(migrated_engine) as writer:
        assert personal_document_rag.lock_analysis_account(writer, owner[0]) is True
        with pytest.raises(document_ocr.ReaderUnavailable) as denied:
            document_ocr._call_service(_png(), PNG, 0.1, service_guard=lambda budget: document_filing._dispatch_guard(
                migrated_engine, owner[0], owner[1], budget))
        assert denied.value.state == document_ocr.UNAVAILABLE
