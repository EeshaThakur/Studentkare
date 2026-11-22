"""Document-worker progress, urgent isolation and stop behavior use synthetic services."""
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from test_workflow_scheduler_bounds import factory  # noqa: F401 - isolated fixture

from core import workflow_models as M
from scripts import workflow_worker as worker
from services import document_filing, document_intake, document_ocr
from services import workflow_scheduler as scheduler
from services.db_sql import Base


def test_document_cli_runs_only_reader_job(factory, monkeypatch):
    from services import db_sql, integration_config

    monkeypatch.setattr(db_sql, "SessionLocal", factory)
    monkeypatch.setattr(integration_config, "load_from_db", lambda: None)
    assert worker.main(["--once", "--role", "documents"]) == 0
    with factory() as db:
        assert list(db.scalars(select(M.AgentRun.job_key))) == ["document_intake_reconcile"]


def test_three_slow_documents_do_not_block_due_sos_and_stop_leaves_next_queued(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'isolated.db'}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)
    stop, reading, finish = threading.Event(), threading.Event(), threading.Event()
    sends, progress = [], []
    monkeypatch.setattr(scheduler, "_deliver_event", lambda event: sends.append(event.id) or {"status": "sent"})
    monkeypatch.setattr(document_filing, "_service_allowed", lambda *a: False)

    def slow(*a, **kw):
        reading.set()
        assert finish.wait(10)
        return "Complete blood count 16/11/2026", {"reader": document_ocr.ENGINE_PDF_TEXT, "state": "OK"}, []

    monkeypatch.setattr(document_filing, "_read", slow)
    with sessions() as db:
        db.add(M.Account(id="synthetic", identifier="synthetic@example.test", channel="EMAIL", full_name="Synthetic",
                         created_at=time.time()))
        db.flush()
        for number in range(3):
            doc = f"doc-{number}"
            db.add(M.Document(id=doc, account_id="synthetic", title="Synthetic", category="LAB", filename="scan.pdf",
                              content=b"Synthetic", mime_type="application/pdf", created_at=number))
            db.flush()
            db.add(M.DocumentIntake(id=f"int-{number}", document_id=doc, account_id="synthetic", created_at=number))
        scheduler.ensure_scheduled_jobs(db)
        for job in db.scalars(select(M.ScheduledJob)):
            job.enabled = job.key in {"document_intake_reconcile", "reminder_reconcile"}
            job.next_run_at = 0 if job.key == "document_intake_reconcile" else scheduler.now() + 3600
        db.commit()

    def reader():
        with sessions() as db:
            db.info.update(worker_stop=stop, worker_progress=lambda: progress.append(True))
            return scheduler.workflow_scheduler.run_due_jobs(db, role="documents")

    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(reader)
            try:
                assert reading.wait(10)
                with sessions() as db:
                    db.add(M.OutboxEvent(id="synthetic-sos", event_type="BLOOD_SOS", account_id="synthetic",
                                         dedupe_key="synthetic-sos", created_at=time.time(),
                                         payload={"phone": "synthetic", "text": "Synthetic SOS"}))
                    db.get(M.ScheduledJob, "reminder_reconcile").next_run_at = 0
                    db.commit()
                    assert scheduler.workflow_scheduler.run_due_jobs(db)["reminder_reconcile"] == "SUCCESS"
                assert sends == ["synthetic-sos"] and not future.done()
                stop.set()
            finally:
                finish.set()
            assert future.result(timeout=10) == {"document_intake_reconcile": "SUCCESS"}
        with sessions() as db:
            assert db.get(M.DocumentIntake, "int-0").status == "DRAFT"
            assert db.get(M.DocumentIntake, "int-1").status == "QUEUED"
            assert db.get(M.DocumentIntake, "int-2").status == "QUEUED"
        assert progress == [True]
    finally:
        engine.dispose()


def test_live_long_pass_keeps_heartbeat_until_watchdog_budget_expires(tmp_path):
    heartbeat = str(tmp_path / "heartbeat")
    stop, exits = threading.Event(), []
    last = [time.monotonic()]
    thread = worker.start_watchdog(stop, last, 0.1, exit_process=exits.append, heartbeat_file=heartbeat)
    thread.join(2)
    stop.set()
    assert (tmp_path / "heartbeat").exists() and exits == [1]


def test_document_watchdog_budget_covers_largest_permitted_read():
    from core.settings_registry import REGISTRY

    assert scheduler.document_step_budget() > REGISTRY["documents.intake_read_timeout_seconds"].maximum


def test_permitted_600_second_read_retains_claim_and_live_heartbeat(factory, monkeypatch, tmp_path):
    clock = [1000.0]
    monkeypatch.setattr(document_intake, "time", SimpleNamespace(time=lambda: clock[0]))
    original_setting = document_intake.setting
    monkeypatch.setattr(document_intake, "setting", lambda key, db: (
        600 if key == "documents.intake_read_timeout_seconds" else original_setting(key, db)))
    monkeypatch.setattr(document_filing, "_service_allowed", lambda *a: False)

    def read(*a, **kw):
        assert kw["timeout"] == 600
        clock[0] += 600
        return "Complete blood count", {"reader": document_ocr.ENGINE_SERVICE, "state": "OK"}, []

    monkeypatch.setattr(document_filing, "_read", read)
    with factory() as db:
        db.add(M.Account(id="synthetic", identifier="long@example.test", channel="EMAIL", full_name="Synthetic",
                         created_at=time.time()))
        db.add(M.Document(id="long", account_id="synthetic", title="Synthetic", category="LAB", filename="scan.pdf",
                          content=b"Synthetic", mime_type="application/pdf", created_at=time.time()))
        db.add(M.DocumentIntake(id="long", document_id="long", account_id="synthetic"))
        db.commit()
        assert document_intake.process_queued(db, limit=1)["drafted"] == 1
    elapsed = [0.0]
    monkeypatch.setattr(worker, "time", SimpleNamespace(monotonic=lambda: elapsed[0]))

    class VirtualStop:
        def wait(self, seconds):
            elapsed[0] += seconds
            return elapsed[0] > 600

    exits = []
    budget = scheduler.document_step_budget() + scheduler.WORKER_POLL_SECONDS
    thread = worker.start_watchdog(VirtualStop(), [0.0], budget, exit_process=exits.append,
                                    heartbeat_file=str(tmp_path / "long-heartbeat"))
    thread.join(2)
    assert (tmp_path / "long-heartbeat").exists() and exits == []


def test_expired_job_holder_cannot_overwrite_reclaimed_schedule(factory, monkeypatch):
    def retire(key, db):
        # A replacement holder has committed a later lease while this job was running.
        with factory() as replacement:
            row = replacement.get(M.ScheduledJob, key)
            row.lease_owner = "synthetic-replacement"
            row.lease_expires_at = scheduler.now() + 900
            row.last_status = "SUCCESS"
            row.last_run_at = 12345.0
            replacement.commit()
        return {"status": "FAILED"}

    monkeypatch.setattr(scheduler.workflow_scheduler, "_execute", retire)
    with factory() as db:
        result = scheduler.workflow_scheduler.run_job_now(db, "knowledge_freshness")
    assert result["status"] == "SKIPPED"
    with factory() as db:
        row = db.get(M.ScheduledJob, "knowledge_freshness")
        assert (row.lease_owner, row.last_status, row.last_run_at) == ("synthetic-replacement", "SUCCESS", 12345.0)
        assert list(db.scalars(select(M.AgentRun))) == []
