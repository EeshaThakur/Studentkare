"""Real PostgreSQL locks prevent duplicate release and stale reviewer writes."""
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from test_personal_document_rag_postgres import (
    PAUSE_SECONDS,
    WAIT_SECONDS,
    migrated_engine,  # noqa: F401 - shared migrated schema fixture
    session,
    wait,
    wait_for_blocker,
)

from core import workflow_models as M
from services import clinical_api as api

REPORT = b"%PDF-1.4\nSynthetic report only"


def seed(engine):
    suffix = uuid.uuid4().hex[:12]
    owner, a, b, lab, order, admin = [f"{kind}-{suffix}" for kind in ("student", "doc-a", "doc-b", "lab", "order", "admin")]
    now = time.time()
    with session(engine) as db:
        for account, role in ((owner, "STUDENT"), (a, "NMC_DOCTOR"), (b, "NMC_DOCTOR"), (lab, "VENDOR"), (admin, "SUPER_ADMIN")):
            db.add(M.Account(id=account, identifier=f"{account}@example.test", channel="EMAIL",
                             full_name="Synthetic Fixture", role=role, active=True, profile={}, created_at=now))
        db.flush()
        db.add(M.ServiceProvider(id=lab, account_id=lab, kind="LAB", legal_name="Synthetic Lab",
                                 licence_no="fixture", licence_expiry=0, accreditation="", address="",
                                 pincode="500001", latitude=0, longitude=0, serviceable_pincodes=[],
                                 open_hours="", home_collection=False, source_url="", verified_at=0,
                                 active=True, updated_at=now))
        for doctor in (a, b):
            db.add(M.CatalogEntry(id=doctor, provider_id=doctor, kind="consultation", name="Synthetic consult",
                                  brand="", category="consultation", description="", pack="", price_paise=0,
                                  stock=0, active=True, requires_prescription=False, preparation=""))
        db.flush()
        for doctor in (a, b):
            db.add(M.AvailabilitySlot(id=doctor, provider_id=doctor, catalog_item_id=doctor,
                                     slot_start="2026-11-16T09:00", slot_end="2026-11-16T09:15",
                                     capacity=1, booked=1, active=True))
        db.flush()
        for doctor in (a, b):
            db.add(M.Appointment(id=doctor, account_id=owner, provider_id=doctor, catalog_item_id=doctor,
                                slot_id=doctor, status="CONFIRMED", created_at=now, updated_at=now))
        db.add(M.LabOrder(id=order, patient_id=owner, lab_id=lab, ordered_by=owner,
                          test_panel=["Synthetic test"], status="REPORT_READY", sample_id="fixture-sample",
                          report_content=REPORT, report_mime="application/pdf", report_filename="fixture.pdf",
                          critical_flag=True, critical_note="Synthetic critical flag", created_at=now, updated_at=now))
        db.commit()
    return owner, a, b, order, admin


def release(db, order, doctor):
    return api.release_lab_report(order, api.LabRelease(note=f"Reviewed by {doctor}"),
                                  user={"id": doctor, "role": "NMC_DOCTOR"}, db=db)


def test_two_authorized_releases_create_one_document_and_preserve_first_reviewer(migrated_engine, monkeypatch):
    owner, a, b, order, _admin = seed(migrated_engine)
    first, continue_first, second = Event(), Event(), Event()
    pids = {}
    original = api._doctor_may_review

    def paused(db, user, row):
        allowed = original(db, user, row)
        if user["id"] == a:
            first.set()
            assert continue_first.wait(PAUSE_SECONDS)
        return allowed

    monkeypatch.setattr(api, "_doctor_may_review", paused)

    def first_release():
        with session(migrated_engine) as db:
            pids["first"] = db.scalar(text("SELECT pg_backend_pid()"))
            return release(db, order, a)

    def second_release():
        with session(migrated_engine) as db:
            # Retain the stale ready row before waiting; populate_existing must replace it.
            cached = db.get(M.LabOrder, order)
            assert cached.status == "REPORT_READY"
            pids["second"] = db.scalar(text("SELECT pg_backend_pid()"))
            second.set()
            with pytest.raises(HTTPException) as denied:
                release(db, order, b)
            assert denied.value.status_code == 403

    with ThreadPoolExecutor(max_workers=2) as pool:
        completed = pool.submit(first_release)
        try:
            wait(first)
            denied = pool.submit(second_release)
            wait(second)
            wait_for_blocker(migrated_engine, pids["second"], pids["first"], denied)
        finally:
            continue_first.set()
        assert completed.result(timeout=WAIT_SECONDS)["status"] == "REPORT_RELEASED"
        denied.result(timeout=WAIT_SECONDS)
    with session(migrated_engine) as db:
        row = db.get(M.LabOrder, order)
        documents = db.scalars(select(M.Document).where(M.Document.account_id == owner)).all()
        assert len(documents) == 1 and row.report_document_id == documents[0].id
        assert documents[0].content == REPORT and row.report_content is None
        assert row.reviewer_id == a and row.review_note == f"Reviewed by {a}"
        assert row.critical_acknowledged_by == a
        audits = db.scalars(select(M.WorkflowAudit).where(M.WorkflowAudit.action == "LAB_REPORT_RELEASED",
                                                           M.WorkflowAudit.resource_id == order)).all()
        assert len(audits) == 1 and audits[0].actor_id == a


def test_waiting_release_rechecks_exclusive_assignment(migrated_engine, monkeypatch):
    owner, a, b, order, admin = seed(migrated_engine)
    assigned, commit_assignment, starting = Event(), Event(), Event()
    pids = {}
    original_audit = api.audit

    def pause_assignment_audit(db, actor_id, action, resource_id):
        original_audit(db, actor_id, action, resource_id)
        if action == "LAB_REVIEWER_ASSIGNED":
            assigned.set()
            assert commit_assignment.wait(PAUSE_SECONDS)

    monkeypatch.setattr(api, "audit", pause_assignment_audit)

    def assign():
        with session(migrated_engine) as db:
            pids["assign"] = db.scalar(text("SELECT pg_backend_pid()"))
            api.assign_lab_reviewer(order, api.ReviewerAssignment(doctorId=b),
                                    user={"id": admin, "role": "SUPER_ADMIN"}, db=db)

    def stale_release():
        with session(migrated_engine) as db:
            row = db.get(M.LabOrder, order)
            assert row.reviewer_id == ""
            pids["release"] = db.scalar(text("SELECT pg_backend_pid()"))
            starting.set()
            with pytest.raises(HTTPException) as denied:
                release(db, order, a)
            assert denied.value.status_code == 403

    with ThreadPoolExecutor(max_workers=2) as pool:
        assignment = pool.submit(assign)
        try:
            wait(assigned)
            attempted = pool.submit(stale_release)
            wait(starting)
            wait_for_blocker(migrated_engine, pids["release"], pids["assign"], attempted)
        finally:
            commit_assignment.set()
        assignment.result(timeout=WAIT_SECONDS)
        attempted.result(timeout=WAIT_SECONDS)
    with session(migrated_engine) as db:
        assert db.get(M.LabOrder, order).reviewer_id == b
        assert db.scalars(select(M.Document).where(M.Document.account_id == owner)).all() == []


def test_concurrent_acknowledgements_preserve_first_actor_time_and_note(migrated_engine, monkeypatch):
    _owner, a, b, order, _admin = seed(migrated_engine)
    first, commit_first, second = Event(), Event(), Event()
    pids = {}
    original_audit = api.audit

    def pause_first_acknowledgement(db, actor_id, action, resource_id):
        original_audit(db, actor_id, action, resource_id)
        if action == "LAB_CRITICAL_ACKNOWLEDGED" and actor_id == a:
            first.set()
            assert commit_first.wait(PAUSE_SECONDS)

    monkeypatch.setattr(api, "audit", pause_first_acknowledgement)

    def acknowledge(doctor):
        with session(migrated_engine) as db:
            cached = db.get(M.LabOrder, order)
            assert cached.critical_acknowledged_at == 0
            pids[doctor] = db.scalar(text("SELECT pg_backend_pid()"))
            if doctor == b:
                second.set()
            return api.acknowledge_critical(order, api.CriticalAcknowledge(note=f"Reviewed by {doctor}"),
                                            user={"id": doctor, "role": "NMC_DOCTOR"}, db=db)

    with ThreadPoolExecutor(max_workers=2) as pool:
        completed = pool.submit(acknowledge, a)
        try:
            wait(first)
            repeated = pool.submit(acknowledge, b)
            wait(second)
            wait_for_blocker(migrated_engine, pids[b], pids[a], repeated)
        finally:
            commit_first.set()
        original = completed.result(timeout=WAIT_SECONDS)
        assert repeated.result(timeout=WAIT_SECONDS) == original
    with session(migrated_engine) as db:
        row = db.get(M.LabOrder, order)
        assert row.critical_acknowledged_by == a and row.critical_acknowledged_at > 0
        assert row.critical_note == f"Synthetic critical flag | Acknowledged: Reviewed by {a}"
        audits = db.scalars(select(M.WorkflowAudit).where(M.WorkflowAudit.action == "LAB_CRITICAL_ACKNOWLEDGED",
                                                           M.WorkflowAudit.resource_id == order)).all()
        assert len(audits) == 1 and audits[0].actor_id == a
