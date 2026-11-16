"""Word documents in the health vault (plan tier1-record-import-2026-11-16, C)."""
import io
import zipfile

import pytest
from test_document_autofile import _document, _drain, _reader_on  # noqa: F401
from test_workflow_api import harness, login, register  # noqa: F401 - harness is a fixture

from services import document_ocr, upload_files

DOCX = upload_files.DOCX
MAIN = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
MACRO = "application/vnd.ms-word.document.macroEnabled.main+xml"
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _types(main=MAIN):
    return (f'<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            f'<Override PartName="/word/document.xml" ContentType="{main}"/></Types>')


def _body(*paragraphs):
    runs = "".join(f"<w:p><w:r><w:t>{text}</w:t></w:r></w:p>" for text in paragraphs)
    return f'<?xml version="1.0"?><w:document xmlns:w="{W}"><w:body>{runs}</w:body></w:document>'


def _docx(*paragraphs, types=None, extra=None, body=None):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", types or _types())
        archive.writestr("word/document.xml", body if body is not None else _body(*paragraphs))
        for name, data in (extra or {}).items():
            archive.writestr(name, data)
    return buffer.getvalue()


def test_a_plain_word_document_is_recognised_from_its_contents():
    assert upload_files.is_docx(_docx("Haemoglobin 13.2"))
    assert upload_files.vault_document_type(_docx("x"), DOCX) == DOCX


@pytest.mark.parametrize("declared", ["", None, "application/octet-stream", "application/zip"])
def test_a_word_document_may_arrive_undeclared(declared):
    assert upload_files.vault_document_type(_docx("x"), declared) == DOCX


def test_a_word_document_declared_as_something_else_is_refused():
    assert upload_files.vault_document_type(_docx("x"), "application/pdf") is None
    assert upload_files.vault_document_type(b"%PDF-1.4\nx", DOCX) is None


def test_macro_documents_are_refused():
    assert not upload_files.is_docx(_docx("x", types=_types(MACRO)))
    assert not upload_files.is_docx(_docx("x", extra={"word/vbaProject.bin": b"macro"}))


def test_other_zips_and_old_word_files_are_refused():
    plain = io.BytesIO()
    with zipfile.ZipFile(plain, "w") as archive:
        archive.writestr("notes.txt", "hello")
    assert not upload_files.is_docx(plain.getvalue())
    assert not upload_files.is_docx(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"old .doc")
    assert not upload_files.is_docx(b"PK\x03\x04 not really a zip")
    assert not upload_files.is_docx(_docx("x", types="<Types/>"))


def test_a_zip_bomb_is_refused_without_being_unpacked():
    bomb = _docx("x", extra={"word/media/big.bin": b"\0" * (upload_files.DOCX_MAX_UNPACKED_BYTES + 1)})
    assert len(bomb) < 1024 * 1024
    assert not upload_files.is_docx(bomb)
    assert document_ocr.docx_text(bomb)[0] == ""


def test_too_many_parts_are_refused():
    extra = {f"word/media/p{i}.bin": b"x" for i in range(upload_files.DOCX_MAX_PARTS)}
    assert not upload_files.is_docx(_docx("x", extra=extra))


def test_the_text_is_read_one_line_per_paragraph():
    text, attempt = document_ocr.docx_text(_docx("Complete blood count", "Haemoglobin 13.2 g/dL"))
    assert text == "Complete blood count\nHaemoglobin 13.2 g/dL"
    assert (attempt.engine, attempt.ok, attempt.error_code) == ("docx-text", True, "")


def test_entities_and_dtds_in_the_body_are_refused():
    evil = ('<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa">]>'
            f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>')
    text, attempt = document_ocr.docx_text(_docx(body=evil))
    assert (text, attempt.ok, attempt.error_code) == ("", False, document_ocr.ERROR_PARSE)


def test_an_empty_word_document_is_a_read_failure(monkeypatch):
    _reader_on(monkeypatch)
    with pytest.raises(document_ocr.ReadFailed):
        document_ocr.read_document(_docx(), DOCX)


def test_a_word_document_is_never_sent_to_the_ocr_service(monkeypatch):
    _reader_on(monkeypatch)
    monkeypatch.setattr(document_ocr, "_call_service", lambda *a, **k: pytest.fail("the service was called"))
    result = document_ocr.read_document(_docx("Rx only"), DOCX)
    assert (result.text, result.engine) == ("Rx only", "docx-text")


def _upload(client, headers, content, name, declared=DOCX, category="LAB"):
    return client.post("/api/health/documents", headers=headers, data={"title": "My record", "category": category},
                       files={"file": (name, content, declared)})


def test_upload_stores_a_word_document_and_files_it_from_its_text(harness, monkeypatch):  # noqa: F811
    client, factory, codes = harness
    _reader_on(monkeypatch)
    _user, headers = register(client, codes, "docx@example.test")
    res = _upload(client, headers, _docx("Complete blood count", "Haemoglobin 13.2 g/dL " * 4), "notes.docx",
                  declared="application/octet-stream")
    assert res.status_code == 201
    # The worker reads the document after the upload and files it from its text.
    _drain(factory)
    row = _document(factory, res.json()["id"])
    assert (row.doc_kind, row.classification_source) == ("blood", "ocr")
    assert (row.mime_type, row.ocr_engine) == (DOCX, "docx-text")
    download = client.get(f"/api/health/documents/{row.id}/file", headers=headers)
    assert download.status_code == 200
    assert download.headers["content-type"] == DOCX
    assert download.headers["content-disposition"].startswith("attachment")


def test_upload_refuses_macro_and_old_word_files(harness):  # noqa: F811
    client, _factory, codes = harness
    _user, headers = register(client, codes, "docm@example.test")
    assert _upload(client, headers, _docx("x", types=_types(MACRO)), "form.docm").status_code == 422
    assert _upload(client, headers, b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1old", "old.doc",
                   declared="application/msword").status_code == 422
