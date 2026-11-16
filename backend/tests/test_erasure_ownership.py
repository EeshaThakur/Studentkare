"""Destructive erasure must respect the approved student/account ownership scope."""
import time

import pytest
from cryptography.fernet import Fernet
from sqlalchemy import select, text
from test_workflow_api import harness, register  # noqa: F401

from core import workflow_models as M
from services import erasure


@pytest.fixture
def clinical_accounts(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    monkeypatch.setenv("DPDP_ARCHIVE_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("DPDP_ARCHIVE_RETENTION_DAYS", "30")
    doctor, headers = register(client, codes, "author@audit.test")
    now = time.time()
    with factory() as db:
        db.execute(text("PRAGMA foreign_keys=ON"))
        db.get(M.Account, doctor["id"]).role = "NMC_DOCTOR"
        for patient in ("patient-a", "patient-b"):
            db.add(M.Account(id=patient, identifier=f"{patient}@audit.test", channel="EMAIL",
                             full_name="Synthetic patient", role="STUDENT", active=True,
                             profile={}, created_at=now))
        db.commit()
        db.add(M.CatalogEntry(id="consult", provider_id=doctor["id"], kind="consultation",
                              name="Synthetic consultation", brand="", category="", description="",
                              pack="", price_paise=0))
        db.commit()
        db.add(M.AvailabilitySlot(id="slot", provider_id=doctor["id"], catalog_item_id="consult",
                                  slot_start="2026-11-15T10:00", slot_end="2026-11-15T11:00",
                                  capacity=2, booked=2))
        db.commit()
        for patient in ("patient-a", "patient-b"):
            db.add(M.Appointment(id=f"apt-{patient}", account_id=patient, provider_id=doctor["id"],
                                 catalog_item_id="consult", slot_id="slot", status="COMPLETED"))
            db.add(M.EncounterNote(id=f"note-{patient}", account_id=doctor["id"], patient_id=patient,
                                   status="FINAL", assessment="Synthetic fixture"))
        db.add(M.Prescription(id="rx", prescriber_id=doctor["id"], prescriber_reg_no="SYNTHETIC",
                              patient_id="patient-a", issued_at=now, status="ISSUED"))
        db.commit()
        db.add(M.PrescriptionItem(id="rx-item", prescription_id="rx", generic_name="Synthetic fixture"))
        db.commit()
    yield client, factory, doctor, headers


def assert_patients_retained(db):
    for patient in ("patient-a", "patient-b"):
        assert db.get(M.Account, patient) is not None
        assert db.get(M.Appointment, f"apt-{patient}").status == "COMPLETED"
        assert db.get(M.EncounterNote, f"note-{patient}").status == "FINAL"
    assert db.get(M.Prescription, "rx").status == "ISSUED"
    assert db.get(M.PrescriptionItem, "rx-item") is not None
    assert db.scalar(select(M.ErasureArchive.id)) is None


@pytest.mark.parametrize("role", ["NMC_DOCTOR", "VENDOR", "CAMPUS_ADMIN", "SUPER_ADMIN", "COUNSELLOR", "LAB_COLLECTOR"])
def test_staff_cannot_schedule_student_erasure(clinical_accounts, role):
    client, factory, doctor, headers = clinical_accounts
    with factory() as db:
        db.get(M.Account, doctor["id"]).role = role
        db.commit()
    response = client.post("/api/records/deletion-request", headers=headers)
    assert response.status_code == 403
    assert response.json()["detail"] == erasure.STUDENT_ERASURE_ONLY
    with factory() as db:
        assert db.get(M.DeletionRequest, doctor["id"]) is None
        assert_patients_retained(db)


@pytest.mark.parametrize("role, reason", [("NMC_DOCTOR", erasure.STUDENT_ERASURE_ONLY),
                                          ("STUDENT", erasure.OWNERSHIP_REVIEW_REQUIRED)])
def test_legacy_request_cannot_delete_cross_patient_records(clinical_accounts, role, reason):
    _client, factory, doctor, _headers = clinical_accounts
    with factory() as db:
        account = db.get(M.Account, doctor["id"])
        account.role = role
        db.add(M.DeletionRequest(account_id=doctor["id"], status="PENDING",
                                 requested_at=time.time() - erasure.grace_seconds(db) - 1))
        db.commit()
        for _ in range(2):
            summary = erasure.process_due_erasures(db)["summary"]
            db.commit()
            assert summary["erased"] == 0
            assert summary["blocked"] == reason
            assert db.get(M.DeletionRequest, doctor["id"]).status == "PENDING"
            assert_patients_retained(db)
        alerts = db.scalars(select(M.OpsEvent).where(M.OpsEvent.kind == erasure.ERASURE_BLOCKED_ALERT_KIND)).all()
        assert len(alerts) == 1 and alerts[0].severity == "CRITICAL"
        assert doctor["id"] not in alerts[0].summary
        with pytest.raises(erasure.ErasureOwnershipError, match=reason):
            erasure.erase_account(db, account)
        assert_patients_retained(db)


def test_patient_erasure_still_keeps_the_doctor_and_other_patients(clinical_accounts):
    _client, factory, doctor, _headers = clinical_accounts
    with factory() as db:
        archive = erasure.erase_account(db, db.get(M.Account, "patient-a"))
        db.commit()
        assert archive.former_account_id == "patient-a"
        assert db.get(M.Account, "patient-a") is None
        assert db.get(M.Account, doctor["id"]) is not None
        assert db.get(M.Account, "patient-b") is not None
        assert db.get(M.EncounterNote, "note-patient-b").status == "FINAL"
        assert db.get(M.Appointment, "apt-patient-b").status == "COMPLETED"
        assert db.get(M.EncounterNote, "note-patient-a") is None
        assert db.get(M.Prescription, "rx") is None


def test_blocked_requests_do_not_starve_eligible_students(clinical_accounts):
    _client, factory, doctor, _headers = clinical_accounts
    with factory() as db:
        due = time.time() - erasure.grace_seconds(db) - 1
        db.add(M.DeletionRequest(account_id=doctor["id"], status="PENDING", requested_at=due - 1))
        db.add(M.DeletionRequest(account_id="patient-a", status="PENDING", requested_at=due))
        db.commit()
        summary = erasure.process_due_erasures(db, limit=1)["summary"]
        db.commit()
        assert summary["erased"] == 1
        assert summary["blocked"] == erasure.STUDENT_ERASURE_ONLY
        assert db.get(M.Account, "patient-a") is None
        assert db.get(M.DeletionRequest, doctor["id"]).status == "PENDING"
        assert db.get(M.EncounterNote, "note-patient-b").status == "FINAL"


def test_contact_match_never_overrides_another_accounts_otp_binding(clinical_accounts):
    _client, factory, doctor, _headers = clinical_accounts
    with factory() as db:
        db.add(M.OtpChallenge(token_hash="synthetic", identifier="patient-a@audit.test", intent="VERIFY",
                              channel="EMAIL", code_hash="synthetic", expires_at=time.time() + 60,
                              account_id=doctor["id"]))
        db.commit()
        with pytest.raises(erasure.ErasureOwnershipError, match=erasure.OWNERSHIP_REVIEW_REQUIRED):
            erasure.erase_account(db, db.get(M.Account, "patient-a"))
        assert_patients_retained(db)
