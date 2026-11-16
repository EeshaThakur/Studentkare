"""Mail transport mode and error contracts; synthetic SMTP and HTTP only."""
import smtplib

import httpx
import pytest

from services import otp_delivery as delivery

SENSITIVE = "synthetic-recipient@example.test OTP-123456 secret-key synthetic-clinical-body"


@pytest.fixture
def smtp(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "synthetic-mail.test")
    monkeypatch.setenv("SMTP_FROM", "sender@example.test")
    monkeypatch.setenv("SMTP_USERNAME", "synthetic-user")
    monkeypatch.setenv("SMTP_PASSWORD", "synthetic-secret")
    calls = []

    class Client:
        def __init__(self, *a, **kw):
            calls.append("connect")

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def starttls(self):
            calls.append("tls")

        def login(self, *a):
            calls.append("login")

        def send_message(self, *a):
            calls.append("send")
            return {}

    class SslClient(Client):
        def __init__(self, *a, **kw):
            calls.append("ssl")

    monkeypatch.setattr(smtplib, "SMTP", Client)
    monkeypatch.setattr(smtplib, "SMTP_SSL", SslClient)
    return calls, Client


@pytest.mark.parametrize("mode", [None, "starttls", " STARTTLS ", "ssl", " SSL "])
def test_valid_modes_encrypt_before_login_or_message(smtp, monkeypatch, mode):
    calls, _client = smtp
    if mode is None:
        monkeypatch.delenv("SMTP_TLS", raising=False)
    else:
        monkeypatch.setenv("SMTP_TLS", mode)
    assert delivery._deliver_email("synthetic@example.test", "Synthetic", "<p>Synthetic</p>", "Synthetic")["status"] == "sent"
    assert calls == (["ssl", "login", "send"] if mode and mode.strip().lower() == "ssl"
                     else ["connect", "tls", "login", "send"])


@pytest.mark.parametrize("mode", ["", " ", "typo", "tls", "false", "none"])
def test_invalid_modes_and_remote_plaintext_deny_before_connect(smtp, monkeypatch, mode):
    calls, _client = smtp
    monkeypatch.setenv("SMTP_TLS", mode)
    assert delivery._deliver_email("synthetic@example.test", "Synthetic", "<p>Synthetic</p>", "Synthetic")["status"] == "failed"
    assert calls == []


def test_explicit_local_development_plaintext_remains_available(smtp, monkeypatch):
    calls, _client = smtp
    monkeypatch.setenv("SMTP_HOST", "localhost")
    monkeypatch.setenv("SMTP_TLS", "none")
    assert delivery._deliver_email("synthetic@example.test", "Synthetic", "<p>Synthetic</p>", "Synthetic")["status"] == "sent"
    assert calls == ["connect", "login", "send"]


def test_smtp_exception_cannot_echo_message_into_diagnostics(smtp, monkeypatch, capsys, caplog):
    _calls, client = smtp
    monkeypatch.setenv("SMTP_TLS", "starttls")

    def fail(*a):
        raise smtplib.SMTPDataError(550, SENSITIVE.encode())

    monkeypatch.setattr(client, "send_message", fail)
    result = delivery._deliver_email("synthetic@example.test", "Synthetic", SENSITIVE, SENSITIVE)
    assert result == {"status": "failed", "reason": "smtp_error:SMTPDataError"}
    assert SENSITIVE not in repr(result) + caplog.text + capsys.readouterr().out


@pytest.mark.parametrize("response", [
    httpx.Response(422, text=SENSITIVE),
    httpx.Response(200, json={"status": "error", "message": SENSITIVE}),
    httpx.Response(200, json=[SENSITIVE]),
    httpx.Response(200, json={"data": SENSITIVE}),
    httpx.Response(200, text=SENSITIVE),
    httpx.ConnectError(SENSITIVE),
])
def test_postal_diagnostics_never_echo_provider_body_or_exception(monkeypatch, capsys, caplog, response):
    monkeypatch.setattr(delivery, "_smtp_configured", lambda: False)
    monkeypatch.setattr(delivery, "_postal", lambda: {
        "enabled": True, "api_url": "http://synthetic-postal.test", "server_api_key": "synthetic-key",
        "from_email": "synthetic-sender@example.test"})

    def post(*a, **kw):
        if isinstance(response, Exception):
            raise response
        return response

    monkeypatch.setattr(httpx, "post", post)
    result = delivery.send_notification_email("synthetic-recipient@example.test", "Synthetic", SENSITIVE, SENSITIVE)
    assert result["status"] == "failed"
    output = repr(result) + caplog.text + capsys.readouterr().out
    assert SENSITIVE not in output and "synthetic-recipient@example.test" not in output
