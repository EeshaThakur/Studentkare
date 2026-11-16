"""Successful signup hands the real welcome template to a synthetic async sender."""
from unittest.mock import AsyncMock

import pytest
from test_workflow_api import harness, register  # noqa: F401 - real isolated request fixture

from core import email as delivery
from core.email_templates import welcome_email
from services import workflow_auth

SEND_WELCOME = workflow_auth._send_signup_welcome


@pytest.mark.parametrize("failure", [None, RuntimeError("synthetic-recipient-and-provider-secret")])
def test_signup_invokes_sender_once_and_retains_valid_account_on_delivery_failure(harness, monkeypatch, capsys, failure):
    client, _factory, codes = harness
    sender = AsyncMock(return_value=True, side_effect=failure)
    monkeypatch.setattr(workflow_auth, "_send_signup_welcome", SEND_WELCOME)
    monkeypatch.setattr(delivery, "send_email", sender)
    user, _headers = register(client, codes, "synthetic-welcome@example.test")
    subject, html, _plain = welcome_email("Test Member", "STUDENT")
    sender.assert_awaited_once_with("synthetic-welcome@example.test", subject, html)
    assert client.get("/api/auth/session").json()["user"]["id"] == user["id"]
    assert "synthetic-recipient-and-provider-secret" not in capsys.readouterr().out
