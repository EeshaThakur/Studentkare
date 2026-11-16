"""Persisted reader controls, with separate sessions and synthetic transports only."""
import time

import httpx
import pytest
from test_workflow_scheduler_bounds import factory  # noqa: F401 - isolated DB fixture

from core import workflow_models as M
from scripts import workflow_worker
from services import db_sql, document_ocr
from services import integration_config as config


@pytest.fixture
def controls(factory, monkeypatch):
    monkeypatch.setattr(db_sql, "SessionLocal", factory)
    monkeypatch.setattr(config, "_loaded_from_db", False)
    monkeypatch.setitem(config.INTEGRATIONS_DB, "document_ocr", {"enabled": True})
    monkeypatch.setenv("DOCUMENT_OCR_ENABLED", "true")
    monkeypatch.setenv("DOCUMENT_OCR_URL", "http://synthetic-reader.test/ocr")
    monkeypatch.setenv("DOCUMENT_OCR_KEY", "synthetic-key")
    return factory


def persist(factory, value):
    with factory() as db:
        row = db.get(M.SystemSetting, "integration:document_ocr")
        if row is None:
            db.add(M.SystemSetting(key="integration:document_ocr", value=value, updated_at=time.time()))
        else:
            row.value = value
        db.commit()


def test_running_reader_observes_separate_process_off_without_reloading_cache(controls, monkeypatch):
    config.load_from_db()
    assert document_ocr.status()["state"] == document_ocr.READY
    persist(controls, {"enabled": False})
    assert config.INTEGRATIONS_DB["document_ocr"]["enabled"] is True
    config.load_from_db()  # one-time startup loader remains cached
    assert document_ocr.status()["state"] == document_ocr.NOT_CONFIGURED
    monkeypatch.setattr(httpx, "post", lambda *a, **kw: pytest.fail("Disabled reader must not transmit"))
    with pytest.raises(document_ocr.ReaderUnavailable):
        document_ocr._call_service(b"synthetic", "image/png", 1)


@pytest.mark.parametrize("value", [None, {}, {"enabled": "true"}, {"enabled": 1}, [], {"enabled": False}])
def test_malformed_or_disabled_persisted_controls_deny(controls, value):
    persist(controls, value)
    assert document_ocr.status()["state"] == document_ocr.NOT_CONFIGURED


def test_real_startup_loader_failure_denies_and_remains_retryable(controls, monkeypatch, capsys, caplog):
    persist(controls, {"enabled": False})
    healthy = db_sql.SessionLocal

    def unavailable():
        raise RuntimeError("synthetic-sensitive-provider-message")

    monkeypatch.setattr(db_sql, "SessionLocal", unavailable)
    monkeypatch.setattr(workflow_worker, "run_cycles", lambda *a, **kw: pytest.fail("Startup must deny"))
    monkeypatch.setattr(httpx, "post", lambda *a, **kw: pytest.fail("Control outage must deny transport"))
    assert workflow_worker.main(["--once"]) == 1
    assert config._loaded_from_db is False
    assert document_ocr.status()["state"] == document_ocr.NOT_CONFIGURED
    assert "synthetic-sensitive-provider-message" not in caplog.text + capsys.readouterr().out
    monkeypatch.setattr(db_sql, "SessionLocal", healthy)
    config.load_from_db()
    assert config._loaded_from_db is True
    assert document_ocr.status()["state"] == document_ocr.NOT_CONFIGURED


def test_off_between_readiness_and_transport_denies(controls, monkeypatch):
    original_status = document_ocr.status

    def switch_off_after_status():
        result = original_status()
        persist(controls, {"enabled": False})
        return result

    monkeypatch.setattr(document_ocr, "status", switch_off_after_status)
    monkeypatch.setattr(httpx, "post", lambda *a, **kw: pytest.fail("Must refresh at transport"))
    with pytest.raises(document_ocr.ReaderUnavailable):
        document_ocr.read_document(b"synthetic", "image/png")


def test_rotated_retry_refreshes_switch_after_first_request(controls, monkeypatch):
    sends = []

    def post(*a, **kw):
        sends.append(kw)
        persist(controls, {"enabled": False})
        return httpx.Response(200, json={"text": "", "pages": 1})

    monkeypatch.setattr(httpx, "post", post)
    monkeypatch.setattr(document_ocr, "_rotated", lambda *a: b"synthetic-rotation")
    with pytest.raises(document_ocr.ReaderUnavailable):
        document_ocr.read_document(b"synthetic", "image/png")
    assert len(sends) == 1
