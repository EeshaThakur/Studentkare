"""Unknown refund outcomes retain their reservation and reconcile only with trusted receipts."""
import hashlib
import hmac
import json

import httpx
import pytest
from sqlalchemy import select
from test_order_payments import make_admin, paid_order, refund
from test_workflow_api import harness, register  # noqa: F401 — shared fixtures

from core import workflow_models as M
from services import payment_gateway, payments, razorpay_client


@pytest.fixture
def captured(harness, monkeypatch):
    client, factory, codes = harness
    monkeypatch.setenv("PAYMENT_PROVIDER", "mock")
    _, headers = register(client, codes, "uncertain-refund@example.test")
    order_id, payment_id = paid_order(client, factory, headers)
    make_admin(factory, "uncertain-refund@example.test")
    with factory() as db:
        payment = db.scalar(select(M.Payment).where(M.Payment.provider_ref == payment_id))
        payment.provider = "razorpay"
        db.commit()
    monkeypatch.setattr(payments, "get_provider", lambda *_args: payment_gateway.RazorpayProvider())
    return client, factory, headers, order_id, payment_id


@pytest.mark.parametrize("failure", [httpx.ReadTimeout("lost"), httpx.ConnectError("unreachable"),
                                    razorpay_client.ProviderResponseError(500),
                                    {"id": "synthetic-refund", "amount": 1, "status": "processed"}])
def test_unknown_result_blocks_new_keys_and_replays_without_another_provider_post(captured, monkeypatch, failure):
    client, factory, headers, order_id, payment_id = captured
    sent = []

    def uncertain(method, path, body=None, params=None):
        sent.append(body)
        if isinstance(failure, Exception):
            raise failure
        return failure

    monkeypatch.setattr(razorpay_client, "request", uncertain)
    first = refund(client, headers, order_id, payment_id, 100, "uncertain-one")
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "REQUESTED"
    assert first.json()["providerRefundId"] is None
    replay = refund(client, headers, order_id, payment_id, 100, "uncertain-one")
    assert replay.status_code == 200 and replay.json()["duplicate"]
    assert refund(client, headers, order_id, payment_id, 100, "uncertain-two").status_code == 409
    assert len(sent) == 1
    with factory() as db:
        payment = db.scalar(select(M.Payment).where(M.Payment.provider_ref == payment_id))
        assert payment.refunded_paise == 100
        assert len(db.scalars(select(M.Refund)).all()) == 1
        assert not db.scalars(select(M.OutboxEvent).where(M.OutboxEvent.event_type == "ORDER_REFUNDED")).all()


def signed_refund_event(monkeypatch, payment_id, receipt, status="processed", amount=100):
    secret = "synthetic-webhook-secret"
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", secret)
    raw = json.dumps({"event": f"refund.{status}", "payload": {"refund": {"entity": {
        "id": "synthetic-refund", "payment_id": payment_id, "amount": amount,
        "receipt": receipt, "status": status,
    }}}}).encode()
    signature = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return payment_gateway.RazorpayProvider().parse_webhook(raw, {"x-razorpay-signature": signature})


@pytest.mark.parametrize("status, reserved", [("processed", 100), ("failed", 0)])
def test_signed_receipt_reconciles_lost_response_once(captured, monkeypatch, status, reserved):
    client, factory, headers, order_id, payment_id = captured
    monkeypatch.setattr(razorpay_client, "request", lambda *_args, **_kwargs: (_ for _ in ()).throw(httpx.ReadTimeout("lost")))
    first = refund(client, headers, order_id, payment_id, 100, "uncertain-one").json()
    event = signed_refund_event(monkeypatch, payment_id, first["refundId"], status)
    with factory() as db:
        for _ in range(2):
            payments.handle_webhook(db, payment_gateway.RazorpayProvider(), event)
        row = db.get(M.Refund, first["refundId"])
        assert row.status == status.upper()
        assert row.provider_refund_id == "synthetic-refund"
        assert db.get(M.Payment, row.payment_id).refunded_paise == reserved
    replay = refund(client, headers, order_id, payment_id, 100, "uncertain-one")
    assert replay.json()["status"] == status.upper()


@pytest.mark.parametrize("mismatch", ["receipt", "payment", "amount", "provider"])
def test_unmatched_webhook_cannot_resolve_an_unknown_refund(captured, monkeypatch, mismatch):
    client, factory, headers, order_id, payment_id = captured
    monkeypatch.setattr(razorpay_client, "request", lambda *_args, **_kwargs: (_ for _ in ()).throw(httpx.ReadTimeout("lost")))
    first = refund(client, headers, order_id, payment_id, 100, "uncertain-one").json()
    event = signed_refund_event(monkeypatch, "wrong" if mismatch == "payment" else payment_id,
                                "wrong" if mismatch == "receipt" else first["refundId"],
                                amount=101 if mismatch == "amount" else 100)
    with factory() as db:
        provider = payment_gateway.MockProvider(db) if mismatch == "provider" else payment_gateway.RazorpayProvider()
        payments.handle_webhook(db, provider, event)
        row = db.get(M.Refund, first["refundId"])
        assert row.status == "REQUESTED" and row.provider_refund_id == ""
        assert db.get(M.Payment, row.payment_id).refunded_paise == 100


def test_webhook_ahead_of_post_response_cannot_regress_processed_status(captured, monkeypatch):
    client, factory, headers, order_id, payment_id = captured

    def webhook_first(method, path, body=None, params=None):
        event = signed_refund_event(monkeypatch, payment_id, body["receipt"])
        with factory() as db:
            payments.handle_webhook(db, payment_gateway.RazorpayProvider(), event)
        return {"id": "synthetic-refund", "amount": body["amount"], "status": "pending"}

    monkeypatch.setattr(razorpay_client, "request", webhook_first)
    result = refund(client, headers, order_id, payment_id, 100, "uncertain-one")
    assert result.status_code == 200, result.text
    assert result.json()["status"] == "PROCESSED"
    with factory() as db:
        assert db.scalar(select(M.Payment).where(M.Payment.provider_ref == payment_id)).refunded_paise == 100


def test_http_adapter_keeps_only_status_and_never_provider_error_text(monkeypatch):
    monkeypatch.setattr(httpx, "request", lambda *_args, **_kwargs: httpx.Response(400, json={"error": {"description": "private data"}}))
    with pytest.raises(razorpay_client.ProviderResponseError) as caught:
        razorpay_client.request("POST", "/payments/synthetic/refund", {"amount": 100})
    assert caught.value.provider_status == 400
    assert "private" not in str(caught.value.detail)
