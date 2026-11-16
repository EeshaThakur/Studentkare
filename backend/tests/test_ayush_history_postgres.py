"""Transcript consent ordering on the real migrated PostgreSQL schema."""
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from sqlalchemy import select, text
from test_personal_document_rag_postgres import (
    PAUSE_SECONDS,
    WAIT_SECONDS,
    migrated_engine,  # noqa: F401 - shared migrated PostgreSQL fixture
    session,
    wait,
    wait_for_blocker,
)

from core import workflow_models as M
from services import agent_ayush, clinical_api, consent_ledger, workflow_api

QUESTION = "Synthetic history question"
RESULT = {"answer": "Synthetic history answer", "outcome": "ANSWERED", "citations": [],
          "topScore": 0.5, "generator": "extractive"}


def seed(engine):
    account_id = uuid.uuid4().hex
    with session(engine) as db:
        db.add(M.Account(id=account_id, identifier=f"{account_id}@example.test", channel="EMAIL",
                         full_name="Synthetic Fixture", role="STUDENT", active=True,
                         profile={}, created_at=time.time()))
        db.flush()
        consent_ledger.set_optional(db, account_id, account_id, "AYUSH_HISTORY", True)
        db.commit()
    return account_id


def write(db, account_id):
    agent_ayush._record_turn(db, account_id, "fixture-conversation", QUESTION, RESULT, time.perf_counter())


def withdraw(db, account_id, path):
    if path == "privacy":
        consent_ledger.set_optional(db, account_id, account_id, "AYUSH_HISTORY", False)
        db.commit()
    else:
        workflow_api.set_notification_preferences(
            workflow_api.NotificationPrefInput(ayushHistoryEnabled=False),
            user={"id": account_id, "role": "STUDENT"}, db=db,
        )


def assert_revoked(engine, account_id):
    with session(engine) as db:
        turns = db.scalars(select(M.AgentTurn).where(M.AgentTurn.account_id == account_id)).all()
        assert len(turns) == 1
        assert [(row.question, row.answer) for row in turns] == [("", "")]
        assert turns[0].outcome == "ANSWERED"
        assert clinical_api.ayush_history(conversationId="", limit=30,
                                          user={"id": account_id}, db=db) == {"items": [], "total": 0}


@pytest.mark.parametrize("path", ["privacy", "notifications"])
def test_writer_first_keeps_withdrawal_waiting_then_erases_words(migrated_engine, monkeypatch, path):
    owner = seed(migrated_engine)
    writing, release, withdrawing = Event(), Event(), Event()
    pids = {}
    original = agent_ayush.history_kept

    def pause_after_gate(db, account_id, **kwargs):
        authorized = original(db, account_id, **kwargs)
        writing.set()
        assert release.wait(PAUSE_SECONDS)
        return authorized

    monkeypatch.setattr(agent_ayush, "history_kept", pause_after_gate)

    def writer():
        with session(migrated_engine) as db:
            pids["writer"] = db.scalar(text("SELECT pg_backend_pid()"))
            write(db, owner)

    def withdrawal():
        with session(migrated_engine) as db:
            pids["withdraw"] = db.scalar(text("SELECT pg_backend_pid()"))
            withdrawing.set()
            withdraw(db, owner, path)

    with ThreadPoolExecutor(max_workers=2) as pool:
        saved = pool.submit(writer)
        try:
            wait(writing)
            revoked = pool.submit(withdrawal)
            wait(withdrawing)
            wait_for_blocker(migrated_engine, pids["withdraw"], pids["writer"], revoked)
        finally:
            release.set()
        saved.result(timeout=WAIT_SECONDS)
        revoked.result(timeout=WAIT_SECONDS)
    assert_revoked(migrated_engine, owner)


@pytest.mark.parametrize("path", ["privacy", "notifications"])
def test_withdrawal_first_denies_waiting_writer(migrated_engine, monkeypatch, path):
    owner = seed(migrated_engine)
    withdrawing, release, writing = Event(), Event(), Event()
    pids = {}
    original = consent_ledger.clear_ayush_words

    def pause_clear(db, account_id):
        cleared = original(db, account_id)
        withdrawing.set()
        assert release.wait(PAUSE_SECONDS)
        return cleared

    monkeypatch.setattr(consent_ledger, "clear_ayush_words", pause_clear)

    def withdrawal():
        with session(migrated_engine) as db:
            pids["withdraw"] = db.scalar(text("SELECT pg_backend_pid()"))
            withdraw(db, owner, path)

    def writer():
        with session(migrated_engine) as db:
            pids["writer"] = db.scalar(text("SELECT pg_backend_pid()"))
            writing.set()
            write(db, owner)

    with ThreadPoolExecutor(max_workers=2) as pool:
        revoked = pool.submit(withdrawal)
        try:
            wait(withdrawing)
            saved = pool.submit(writer)
            wait(writing)
            wait_for_blocker(migrated_engine, pids["writer"], pids["withdraw"], saved)
        finally:
            release.set()
        revoked.result(timeout=WAIT_SECONDS)
        saved.result(timeout=WAIT_SECONDS)
    assert_revoked(migrated_engine, owner)


@pytest.mark.parametrize("path", ["privacy", "notifications"])
def test_cached_true_does_not_retain_or_return_words(migrated_engine, path):
    owner = seed(migrated_engine)
    with session(migrated_engine) as cached:
        preference = cached.get(M.NotificationPreference, owner)
        cached.commit()
        with session(migrated_engine) as db:
            withdraw(db, owner, path)
        assert preference.ayush_history_enabled is True
        write(cached, owner)
        assert agent_ayush.history_kept(cached, owner, shared=True) is False
    assert_revoked(migrated_engine, owner)


def test_reader_holds_shared_consent_lock_until_transcript_is_materialized(migrated_engine, monkeypatch):
    owner = seed(migrated_engine)
    with session(migrated_engine) as db:
        write(db, owner)
    reading, release, withdrawing = Event(), Event(), Event()
    pids = {}
    original = agent_ayush.history_kept

    def pause_after_gate(db, account_id, **kwargs):
        authorized = original(db, account_id, **kwargs)
        reading.set()
        assert release.wait(PAUSE_SECONDS)
        return authorized

    monkeypatch.setattr(agent_ayush, "history_kept", pause_after_gate)

    def reader():
        with session(migrated_engine) as db:
            pids["reader"] = db.scalar(text("SELECT pg_backend_pid()"))
            return clinical_api.ayush_history(conversationId="", limit=30, user={"id": owner}, db=db)

    def withdrawal():
        with session(migrated_engine) as db:
            pids["withdraw"] = db.scalar(text("SELECT pg_backend_pid()"))
            withdrawing.set()
            withdraw(db, owner, "privacy")

    with ThreadPoolExecutor(max_workers=2) as pool:
        transcript = pool.submit(reader)
        try:
            wait(reading)
            revoked = pool.submit(withdrawal)
            wait(withdrawing)
            wait_for_blocker(migrated_engine, pids["withdraw"], pids["reader"], revoked)
        finally:
            release.set()
        assert transcript.result(timeout=WAIT_SECONDS)["total"] == 1
        revoked.result(timeout=WAIT_SECONDS)
    assert_revoked(migrated_engine, owner)
