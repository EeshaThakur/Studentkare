"""Unreadable or invalid safety state denies model calls, including after cache expiry."""
import time

import pytest
from sqlalchemy import select
from test_workflow_api import harness

from core import settings_registry as R
from core import workflow_models as M
from services import llm_gateway

KEY = "ai.kill_switch_active"


@pytest.fixture(autouse=True)
def reset():
    R.reset_cache()
    llm_gateway.reset_availability()
    yield
    R.reset_cache()
    llm_gateway.reset_availability()


def unavailable():
    raise RuntimeError("Synthetic settings outage")


@pytest.mark.parametrize("stored", [True, False, None])
def test_expired_safety_state_fails_closed_and_recovers_only_after_healthy_read(harness, monkeypatch, stored):
    _client, factory, _codes = harness
    calls = []
    monkeypatch.setattr("services.db_sql.SessionLocal", factory)
    monkeypatch.setattr(llm_gateway, "is_configured", lambda: True)
    monkeypatch.setattr(llm_gateway, "_transport", lambda *args, **kwargs: calls.append(True) or "ok")
    if stored is not None:
        with factory() as db:
            db.add(M.SettingOverride(key=KEY, value=stored, updated_by="synthetic", updated_at=time.time()))
            db.commit()
    assert llm_gateway.kill_switch_active() is (stored is True)
    with R._lock:
        R._cache["loaded_at"] = time.monotonic() - R.CACHE_TTL_SECONDS - 1
    monkeypatch.setattr("services.db_sql.SessionLocal", unavailable)
    with pytest.raises(llm_gateway.KillSwitchActive):
        llm_gateway.invoke("Synthetic greeting", rule_id="Rule-A")
    assert calls == []
    assert R.setting(KEY) is True
    assert R.cached_setting(KEY) is True
    ordinary = "rewards.referral_points"
    assert R.setting(ordinary) == R.get_declaration(ordinary).default
    monkeypatch.setattr("services.db_sql.SessionLocal", factory)
    # A healthy factory alone does not silently clear the denial before refresh.
    assert llm_gateway.kill_switch_active() is True
    R.reset_cache()
    assert llm_gateway.kill_switch_active() is (stored is True)
    if stored is not True:
        assert llm_gateway.invoke("Synthetic greeting", rule_id="Rule-A") == "ok"
        assert calls == [True]


@pytest.mark.parametrize("raw", ["false", 0, None, {}])
def test_invalid_safety_override_denies_and_reports_without_logging_values(harness, monkeypatch, raw):
    _client, factory, _codes = harness
    monkeypatch.setattr("services.db_sql.SessionLocal", factory)
    with factory() as db:
        db.add(M.SettingOverride(key=KEY, value=raw, updated_by="synthetic", updated_at=time.time()))
        db.commit()
        assert R.setting(KEY, db) is True
        events = db.scalars(select(M.OpsEvent).where(M.OpsEvent.kind == R.INVALID_OVERRIDE_KIND)).all()
        assert len(events) == 1
        assert events[0].resource_id == KEY
        assert "fallback" in events[0].summary


def test_cold_cached_safety_state_is_denied():
    assert R.cached_setting(KEY) is True
    assert R.get_declaration(KEY).default is False
    assert R.get_declaration(KEY).failure_default is True
