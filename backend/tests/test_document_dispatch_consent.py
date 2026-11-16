"""A cached permission must never authorize bytes after persisted withdrawal."""
import time
import uuid
from contextlib import contextmanager

import httpx
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from test_document_autofile import PNG, _png, _reader_on

from core import workflow_models as M
from services import consent_ledger, document_filing, document_ocr, personal_document_rag

PURPOSE = "DOCUMENT_AI_ANALYSIS"


@pytest.fixture
def storage(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'dispatch.sqlite3'}")
    M.Base.metadata.create_all(engine)
    account_id, document_id = uuid.uuid4().hex, uuid.uuid4().hex
    with Session(engine) as db:
        db.add(M.Account(id=account_id, identifier=f"{account_id}@example.test", channel="EMAIL",
                         full_name="Synthetic Fixture", role="STUDENT", active=True,
                         profile={}, created_at=time.time()))
        db.flush()
        db.add(M.Document(id=document_id, account_id=account_id, title="Synthetic fixture",
                          category="OTHER", filename="IMG.png", mime_type=PNG,
                          content=_png(), created_at=time.time()))
        consent_ledger.set_optional(db, account_id, account_id, PURPOSE, True)
        db.commit()
    try:
        yield engine, account_id, document_id
    finally:
        engine.dispose()


def guard(storage):
    engine, account_id, document_id = storage
    return lambda budget: document_filing._dispatch_guard(engine, account_id, document_id, budget)


def withdraw(storage):
    engine, account_id, _ = storage
    with Session(engine) as db:
        consent_ledger.set_optional(db, account_id, account_id, PURPOSE, False)
        db.commit()


def test_withdrawal_committed_after_preflight_prevents_transmission(storage, monkeypatch):
    _reader_on(monkeypatch)
    original = document_filing._service_allowed

    def cached_permission(db, account_id):
        allowed = original(db, account_id)
        assert allowed is True
        consent_ledger.set_optional(db, account_id, account_id, PURPOSE, False)
        return allowed  # read_and_file commits withdrawal before the dispatch guard

    monkeypatch.setattr(document_filing, "_service_allowed", cached_permission)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("withdrawn bytes must not be transmitted"))
    engine, account_id, document_id = storage
    with Session(engine, expire_on_commit=False) as db:
        filed = document_filing.read_and_file(db, db.get(M.Document, document_id))
        assert filed.read["state"] == document_ocr.NOT_PERMITTED
        assert filed.text == ""
        assert personal_document_rag.consent_given(db, account_id) is False


@pytest.mark.parametrize("state", ["withdrawn", "missing-preference", "inactive", "missing-account", "wrong-document-owner"])
def test_dispatch_requires_current_permission_active_account_and_document_owner(storage, monkeypatch, state):
    _reader_on(monkeypatch)
    engine, account_id, document_id = storage
    with Session(engine) as db:
        if state == "withdrawn":
            consent_ledger.set_optional(db, account_id, account_id, PURPOSE, False)
        elif state == "missing-preference":
            db.delete(db.get(M.NotificationPreference, account_id))
        elif state == "inactive":
            db.get(M.Account, account_id).active = False
        elif state == "missing-account":
            db.delete(db.get(M.Account, account_id))
        else:
            document_id = "another-account-document"
        db.commit()
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("authorization denial must not reach transport"))
    with pytest.raises(document_ocr.ReaderUnavailable) as denied:
        document_ocr._call_service(_png(), PNG, 10,
                                  service_guard=lambda budget: document_filing._dispatch_guard(
                                      engine, account_id, document_id, budget))
    assert denied.value.state == document_ocr.NOT_PERMITTED
    assert engine.pool.checkedout() == 0


def test_unreadable_permission_denies_and_releases_the_connection(storage, monkeypatch):
    _reader_on(monkeypatch)

    def unreadable(*args):
        raise RuntimeError("synthetic permission storage failure")

    monkeypatch.setattr(personal_document_rag, "consent_given", unreadable)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("unreadable consent must deny"))
    with pytest.raises(document_ocr.ReaderUnavailable) as denied:
        document_ocr._call_service(_png(), PNG, 10, service_guard=guard(storage))
    assert denied.value.state == document_ocr.UNAVAILABLE
    assert storage[0].pool.checkedout() == 0


@pytest.mark.parametrize("first_text", ["", "A short permitted reading"])
def test_each_rotation_checks_consent_again_and_retains_only_a_permitted_reply(storage, monkeypatch, first_text):
    _reader_on(monkeypatch)
    calls = []

    def post(*args, **kwargs):
        calls.append(kwargs["files"]["file"][1])
        return httpx.Response(200, json={"text": first_text, "pages": 1})

    rotate = document_ocr._rotated

    def withdraw_before_rotation(content, mime, degrees):
        assert storage[0].pool.checkedout() == 0
        withdraw(storage)
        return rotate(content, mime, degrees)

    monkeypatch.setattr(httpx, "post", post)
    monkeypatch.setattr(document_ocr, "_rotated", withdraw_before_rotation)
    if first_text:
        result = document_ocr.read_document(_png(), PNG, service_guard=guard(storage))
        assert result.text == first_text
        assert len(result.attempts) == 1
    else:
        with pytest.raises(document_ocr.ReaderUnavailable) as denied:
            document_ocr.read_document(_png(), PNG, service_guard=guard(storage))
        assert denied.value.state == document_ocr.NOT_PERMITTED
        assert len(denied.value.attempts) == 1
    assert len(calls) == 1


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("synthetic timeout"), RuntimeError("synthetic error")])
def test_transport_failure_releases_authorization_connection(storage, monkeypatch, failure):
    _reader_on(monkeypatch)

    def fail(*args, **kwargs):
        raise failure

    monkeypatch.setattr(httpx, "post", fail)
    if isinstance(failure, httpx.ReadTimeout):
        _, attempt = document_ocr._call_service(_png(), PNG, 10, service_guard=guard(storage))
        assert attempt.error_code == document_ocr.ERROR_TIMEOUT
    else:
        with pytest.raises(RuntimeError):
            document_ocr._call_service(_png(), PNG, 10, service_guard=guard(storage))
    assert storage[0].pool.checkedout() == 0


def test_authorization_time_is_subtracted_and_an_exhausted_budget_never_transmits(monkeypatch):
    _reader_on(monkeypatch)
    clock = [0.0]
    monkeypatch.setattr(document_ocr.time, "monotonic", lambda: clock[0])

    @contextmanager
    def delayed(budget):
        clock[0] += budget + 1
        yield

    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("expired budget must not transmit"))
    _, attempt = document_ocr._call_service(_png(), PNG, 10, service_guard=delayed)
    assert attempt.error_code == document_ocr.ERROR_TIMEOUT
