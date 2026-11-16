"""A pending clinical decision blocks fulfilment; approved medicine is durable and visible."""
import pytest
from sqlalchemy import select
from test_clinical_fulfilment import quote_dispense, second_client
from test_priced_dispenses import verified_dispense
from test_workflow_api import harness, login

from core import workflow_models as M
from services import clinical_api as api


def proposal(client, ctx, generic="Alternative fixture"):
    response = client.post(f"/api/dispenses/{ctx['dispense']['id']}/substitutions",
                           headers=ctx["pharm_headers"], json={
                               "prescriptionItemId": ctx["prescription"]["items"][0]["id"],
                               "proposedGeneric": generic, "proposedBrand": "Alternative brand",
                               "reason": "Synthetic availability fixture",
                           })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def decide(client, codes, proposal_id, approve=True):
    doctor = second_client(client)
    response = doctor.post(f"/api/substitutions/{proposal_id}/decide",
                           headers=login(doctor, codes, "doc@example.test"), json={"approve": approve})
    doctor.close()
    return response


def test_pending_proposal_cannot_be_bypassed_or_repriced(harness):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    pid = proposal(client, ctx)
    did = ctx["dispense"]["id"]
    assert client.patch(f"/api/dispenses/{did}", headers=ctx["pharm_headers"],
                        json={"status": "RX_VERIFIED", "pharmacistName": "Synthetic pharmacist"}).status_code == 409
    assert quote_dispense(client, did, ctx["pharm_headers"]).status_code == 409
    # Legacy inconsistent data also fails closed, even if the parent says verified.
    with factory() as db:
        db.get(M.Dispense, did).status = "RX_VERIFIED"
        db.commit()
    assert quote_dispense(client, did, ctx["pharm_headers"]).status_code == 409
    assert client.post(f"/api/dispenses/{did}/substitutions", headers=ctx["pharm_headers"], json={
        "prescriptionItemId": ctx["prescription"]["items"][0]["id"],
        "proposedGeneric": "Another fixture", "reason": "Synthetic fixture",
    }).status_code == 409
    with factory() as db:
        assert not api.settle_paid_dispense(db, did)
        assert db.get(M.SubstitutionRequest, pid).status == "PENDING"
        assert db.scalar(select(M.DispenseQuote.id)) is None


@pytest.mark.parametrize("status", ["ACCEPTED", "PARTIALLY_ACCEPTED", "PACKED", "OUT_FOR_DELIVERY",
                                   "DELIVERED", "REJECTED", "CANCELLED", "RETURNED", "RX_VERIFIED"])
@pytest.mark.parametrize("approve", [True, False])
def test_late_decisions_never_rewind_a_progressed_or_terminal_dispense(harness, status, approve):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    pid = proposal(client, ctx)
    with factory() as db:
        db.get(M.Dispense, ctx["dispense"]["id"]).status = status
        db.commit()
    response = decide(client, codes, pid, approve)
    assert response.status_code == 409
    with factory() as db:
        assert db.get(M.Dispense, ctx["dispense"]["id"]).status == status
        assert db.get(M.SubstitutionRequest, pid).status == "PENDING"


@pytest.mark.parametrize("status", ["REJECTED", "CANCELLED"])
def test_terminal_transition_withdraws_proposal_and_late_decision_stays_blocked(harness, status):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    pid = proposal(client, ctx)
    response = client.patch(f"/api/dispenses/{ctx['dispense']['id']}", headers=ctx["pharm_headers"],
                            json={"status": status, "note": "Synthetic reason"})
    assert response.status_code == 200, response.text
    assert "RX_VERIFIED" not in response.json()["nextStates"]
    assert decide(client, codes, pid).status_code == 409
    with factory() as db:
        assert db.get(M.SubstitutionRequest, pid).status == "CANCELLED"
        assert db.get(M.Dispense, ctx["dispense"]["id"]).status == status


def test_approved_medicine_and_provenance_reach_quote_queue_and_register_only(harness):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    did = ctx["dispense"]["id"]
    original = ctx["prescription"]["items"][0]
    pid = proposal(client, ctx)
    approval = decide(client, codes, pid)
    assert approval.status_code == 200
    assert decide(client, codes, pid).status_code == 409
    priced = quote_dispense(client, did, ctx["pharm_headers"])
    assert priced.status_code == 200, priced.text
    patient_quote = ctx["student"].get(f"/api/dispenses/{did}/quote").json()["quote"]
    swapped = next(item for item in patient_quote["items"] if item["prescriptionItemId"] == original["id"])
    assert swapped["genericName"] == "Alternative fixture"
    assert swapped["brandName"] == "Alternative brand"
    assert swapped["originalGenericName"] == original["genericName"]
    assert swapped["substitution"] == {"id": pid, "status": "APPROVED", "decidedBy": "doc",
                                        "decidedAt": approval.json()["decidedAt"]}
    queue = client.get("/api/work/dispenses", headers=ctx["pharm_headers"]).json()["items"][0]
    assert queue["prescription"]["items"][0]["genericName"] == "Alternative fixture"
    with factory() as db:
        assert db.get(M.PrescriptionItem, original["id"]).generic_name == original["genericName"]
        # The register test uses a fixture H1 classification/delivered state;
        # no real medicine, payment or legal classification is issued.
        db.get(M.PrescriptionItem, original["id"]).schedule_class = "H1"
        db.get(M.Dispense, did).status = "DELIVERED"
        db.commit()
        assert "Alternative fixture" not in str(db.get(M.DispenseQuote, patient_quote["id"]).__dict__)
    register = client.get("/api/ops/dispense-register", headers=ctx["pharm_headers"]).json()["items"][0]
    assert register["items"][0]["genericName"] == "Alternative fixture"
    assert register["items"][0]["substitution"]["id"] == pid


def test_refusal_reverts_to_original_and_invalid_approval_cannot_be_priced(harness):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    did = ctx["dispense"]["id"]
    pid = proposal(client, ctx)
    assert decide(client, codes, pid, False).status_code == 200
    priced = quote_dispense(client, did, ctx["pharm_headers"])
    assert priced.status_code == 200
    assert priced.json()["quote"]["items"][0]["substitution"] is None
    pid = proposal(client, ctx)
    with factory() as db:
        db.get(M.Dispense, did).status = "RX_VERIFIED"
        decision = db.get(M.SubstitutionRequest, pid)
        decision.status = "APPROVED"
        decision.decided_by = "pharm"
        decision.decided_at = 1
        db.commit()
    assert client.get("/api/work/dispenses", headers=ctx["pharm_headers"]).status_code == 409
    assert client.put(f"/api/dispenses/{did}/quote", headers=ctx["pharm_headers"], json={
        "items": [{"prescriptionItemId": item["id"], "quantity": item["quantity"], "unitPricePaise": 100}
                  for item in ctx["prescription"]["items"]],
    }).status_code == 409
    with factory() as db:
        assert db.scalar(select(M.DispenseQuote.id).where(M.DispenseQuote.status == "QUOTED")) is None
