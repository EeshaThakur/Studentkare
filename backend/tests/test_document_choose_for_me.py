"""'Choose for me': the rules pick a record's folder (plan tier1-record-import-2026-11-16, B)."""
from sqlalchemy import select
from test_document_autofile import (  # noqa: F401
    PDF,
    _consent,
    _document,
    _drain,
    _stub_reader,
    _upload,
)
from test_workflow_api import harness, login, register  # noqa: F401 - harness is a fixture

from core import workflow_models as M
from services import workflow_api

AUTO = "AUTO"
BLOOD_TEXT = "Complete blood count. Haemoglobin 13.2 g/dL. Platelet count normal. " * 3


def _scanner(monkeypatch, seen=None):
    """A scanner that is reachable and finds nothing (the test environment has none)."""
    def scan(content, *, allow_offline_bypass=True):
        if seen is not None:
            seen.append(allow_offline_bypass)
        return True
    monkeypatch.setattr(workflow_api, "scan_file_for_viruses", scan)


def _review_fields(factory, document_id):
    with factory() as db:
        intake = db.scalar(select(M.DocumentIntake).where(M.DocumentIntake.document_id == document_id))
        return {item.field: item.value for item in
                db.scalars(select(M.IntakeReviewItem).where(M.IntakeReviewItem.intake_id == intake.id))}


def test_the_file_name_picks_the_folder_and_subfolder(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto1@example.test")
    res = _upload(client, headers, name="Dr Rao prescription.pdf", category=AUTO)
    assert res.status_code == 201
    body = res.json()
    assert (body["category"], body["kind"], body["matchedVia"], body["filedForYou"]) == (
        "PRESCRIPTION", "prescription", "filename", True)
    row = _document(factory, body["id"])
    assert (row.category, row.category_source) == ("PRESCRIPTION", "auto")
    # The worker reads the record after the upload; the item to confirm appears then.
    _drain(factory)
    assert _review_fields(factory, row.id)["auto_category"] == "PRESCRIPTION"
    listed = client.get("/api/health/documents", headers=headers).json()["items"][0]
    assert listed["filedForYou"] is True


def test_the_text_picks_the_folder_when_the_name_says_nothing(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _stub_reader(monkeypatch, BLOOD_TEXT)
    user, headers = register(client, codes, "auto2@example.test")
    _consent(factory, user["id"])
    res = _upload(client, headers, name="IMG_0042.pdf", category=AUTO)
    # At upload only the name is known, so it waits in Other; the worker's read moves it.
    assert (res.json()["category"], res.json()["kind"]) == ("OTHER", "unfiled")
    _drain(factory)
    row = _document(factory, res.json()["id"])
    assert (row.category, row.doc_kind, row.classification_source, row.category_source) == (
        "LAB", "blood", "ocr", "auto")


def test_nothing_matched_goes_to_other_unfiled_with_a_review_item(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto3@example.test")
    res = _upload(client, headers, name="IMG_4411.pdf", category=AUTO)
    assert (res.json()["category"], res.json()["kind"], res.json()["filedForYou"]) == ("OTHER", "unfiled", True)
    _drain(factory)
    fields = _review_fields(factory, res.json()["id"])
    assert "unrecognised_record" in fields and "auto_category" not in fields


def test_a_folder_the_student_picks_is_never_changed(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto4@example.test")
    res = _upload(client, headers, name="Dr Rao prescription.pdf", category="LAB")
    row = _document(factory, res.json()["id"])
    assert (row.category, row.category_source, res.json()["filedForYou"]) == ("LAB", "", False)


def test_choose_for_me_is_always_scanned_with_no_offline_bypass(harness, monkeypatch):  # noqa: F811
    client, _factory, codes = harness
    _scanner(monkeypatch)
    seen = []
    _scanner(monkeypatch, seen)
    _user, headers = register(client, codes, "auto5@example.test")
    _upload(client, headers, name="cbc.pdf", category=AUTO)
    _upload(client, headers, body=b"two", name="cbc2.pdf", category="LAB")
    assert seen == [False, True]


def test_the_same_bytes_anywhere_in_the_vault_are_one_record(harness, monkeypatch):  # noqa: F811
    client, _factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto6@example.test")
    first = _upload(client, headers, name="xray.pdf", category="LAB")
    again = _upload(client, headers, name="something else.pdf", category=AUTO)
    assert (again.status_code, again.json()["duplicate"], again.json()["id"]) == (200, True, first.json()["id"])


def test_confirming_the_folder_makes_it_the_students(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto7@example.test")
    doc = _upload(client, headers, name="cbc report.pdf", category=AUTO).json()
    res = client.patch(f"/api/health/documents/{doc['id']}/category", headers=headers, json={"category": "LAB"})
    assert res.status_code == 200 and res.json()["filedForYou"] is False
    row = _document(factory, doc["id"])
    assert (row.category, row.category_source, row.doc_kind) == ("LAB", "student", "blood")


def test_moving_a_record_is_remembered_for_the_next_choose_for_me_upload(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto8@example.test")
    doc = _upload(client, headers, name="apollo summary.pdf", category=AUTO).json()
    assert doc["category"] == "OTHER"
    moved = client.patch(f"/api/health/documents/{doc['id']}/category", headers=headers,
                         json={"category": "DISCHARGE_SUMMARY"})
    assert (moved.json()["category"], moved.json()["kind"]) == ("DISCHARGE_SUMMARY", "unfiled")
    nxt = _upload(client, headers, body=b"two", name="Apollo-Summary.pdf", category=AUTO).json()
    assert nxt["category"] == "DISCHARGE_SUMMARY"
    assert _document(factory, nxt["id"]).category_source == "auto"


def test_moving_into_prescriptions_scans_again_with_no_bypass(harness, monkeypatch):  # noqa: F811
    client, _factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto9@example.test")
    doc = _upload(client, headers, name="notes.pdf", category="OTHER").json()
    seen = []
    _scanner(monkeypatch, seen)
    assert client.patch(f"/api/health/documents/{doc['id']}/category", headers=headers,
                        json={"category": "PRESCRIPTION"}).status_code == 200
    assert seen == [False]


def test_choose_for_me_is_refused_when_the_scanner_is_offline(harness):  # noqa: F811
    client, factory, codes = harness
    _user, headers = register(client, codes, "auto12@example.test")
    assert _upload(client, headers, name="cbc.pdf", category=AUTO).status_code == 500
    with factory() as db:
        assert db.scalar(select(M.Document.id)) is None


def test_only_the_owner_can_move_a_record_and_only_to_a_real_folder(harness, monkeypatch):  # noqa: F811
    client, _factory, codes = harness
    _scanner(monkeypatch)
    _user, headers = register(client, codes, "auto10@example.test")
    doc = _upload(client, headers, name="cbc.pdf", category=AUTO).json()
    assert client.patch(f"/api/health/documents/{doc['id']}/category", headers=headers,
                        json={"category": "AUTO"}).status_code == 422
    client.post("/api/auth/logout", headers=headers)
    _other, other_headers = register(client, codes, "auto11@example.test")
    assert client.patch(f"/api/health/documents/{doc['id']}/category", headers=other_headers,
                        json={"category": "LAB"}).status_code == 404
