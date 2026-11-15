"""Stable clinical draft batches survive lost acknowledgments without consuming capacity twice."""
import time

import pytest
from sqlalchemy import select
from test_lab_results import TODAY, confirm, report, row, student
from test_workflow_api import harness

from core import settings_registry as R
from core import workflow_models as M


@pytest.fixture(autouse=True)
def settings():
    R.reset_cache()
    yield
    R.reset_cache()


def submit(client, headers, document_id, rows, request_id="synthetic-batch"):
    return client.post(f"/api/health/documents/{document_id}/lab-results", headers=headers, json={
        "requestId": request_id, "collectedOn": TODAY.isoformat(), "labName": "Synthetic lab", "rows": rows,
    })


def test_lost_acknowledgment_reuses_original_ids_at_capacity_and_after_confirm(student):
    client, factory, _codes, _user, headers = student
    doc = report(client, headers)
    with factory() as db:
        db.add(M.SettingOverride(key="lab_results.max_rows_per_report", value=2,
                                 updated_by="synthetic", updated_at=time.time()))
        db.commit()
    lines = [row("Synthetic A", 1), row("Synthetic B", 2)]
    first = submit(client, headers, doc, lines)
    assert first.status_code == 201, first.text
    ids = [item["id"] for item in first.json()["items"]]
    # Treat the first response as lost: repeat the exact request on the real route.
    repeated = submit(client, headers, doc, lines)
    assert repeated.status_code == 201
    assert [item["id"] for item in repeated.json()["items"]] == ids
    assert confirm(client, headers, doc, ids).status_code == 200
    assert all(item["status"] == "CONFIRMED" for item in submit(client, headers, doc, lines).json()["items"])
    with factory() as db:
        assert len(db.scalars(select(M.LabResult)).all()) == 2
        assert len(db.scalars(select(M.WorkflowAudit).where(M.WorkflowAudit.action == "LAB_RESULTS_DRAFTED")).all()) == 1


@pytest.mark.parametrize("changed", [[row("Synthetic A", 999), row("Synthetic B", 2)],
                                    [row("Synthetic A", 1)],
                                    [row("Synthetic A", 1), row("Synthetic B", 2), row("Synthetic C", 3)]])
def test_reused_key_with_changed_values_or_batch_size_is_refused(student, changed):
    client, factory, _codes, _user, headers = student
    doc = report(client, headers)
    assert submit(client, headers, doc, [row("Synthetic A", 1), row("Synthetic B", 2)]).status_code == 201
    response = submit(client, headers, doc, changed)
    assert response.status_code == 409
    assert response.json()["detail"] == "LAB_DRAFT_REQUEST_CONFLICT"
    with factory() as db:
        assert sorted(item.value_numeric for item in db.scalars(select(M.LabResult)).all()) == [1, 2]


def test_same_key_is_scoped_to_the_owned_report_and_legacy_requests_still_work(student):
    client, factory, _codes, _user, headers = student
    first_doc, second_doc = report(client, headers), report(client, headers)
    first = submit(client, headers, first_doc, [row("Synthetic A", 1)])
    second = submit(client, headers, second_doc, [row("Synthetic A", 1)])
    assert first.status_code == second.status_code == 201
    assert first.json()["items"][0]["id"] != second.json()["items"][0]["id"]
    legacy = submit(client, headers, second_doc, [row("Synthetic B", 2)], request_id=None)
    assert legacy.status_code == 201
