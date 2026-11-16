"""Clinical identity, equivalent swaps and frozen approval evidence."""
import copy
import importlib.util
import time
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from test_clinical_fulfilment import make_staff, put_in_care, set_allergies
from test_priced_dispenses import verified_dispense
from test_substitution_integrity import decide, proposal
from test_workflow_api import harness, login, register

from core import workflow_models as M
from core.medicine_composition import composition_key, salt_key
from services import medicine_info


def medicine(factory, *, mid="candidate", name="Candidate brand", salt="Azithromycin", strength=500,
             form="TABLET", schedule="H1", active=True, source="ADMIN"):
    with factory() as db:
        db.add(M.Medicine(id=mid, name=name, composition_key=composition_key([(salt, strength, "mg")]),
                          dosage_form=form, pack="Synthetic pack", manufacturer="Synthetic manufacturer",
                          schedule=schedule, requires_prescription=schedule != "OTC", active=active, source=source,
                          created_at=time.time(), updated_at=time.time()))
        db.flush()
        db.add(M.MedicineIngredient(id=f"salt-{mid}", medicine_id=mid, salt=salt, salt_key=salt_key(salt),
                                    strength_value=strength, strength_unit="mg", position=0))
        db.commit()


def prescribing(harness):
    client, factory, codes = harness
    patient, _ = register(client, codes)
    make_staff(factory, "doc", "NMC_DOCTOR", "doc@example.test")
    put_in_care(factory, "doc", patient["id"])
    headers = login(client, codes, "doc@example.test")
    return client, factory, headers, patient


def issue(ctx, **item):
    client, _factory, headers, patient = ctx
    return client.post("/api/prescriptions", headers=headers,
                       json={"patientId": patient["id"], "items": [{"quantity": 3, **item}]})


@pytest.mark.parametrize("generic", ["Test X medicine", "Azithromycin", "Unrelated medicine"])
def test_an_otc_id_cannot_authorize_an_unrelated_name(harness, generic):
    ctx = prescribing(harness)
    response = issue(ctx, medicineId="med-otc", genericName=generic)
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "MEDICINE_IDENTITY_MISMATCH"
    with ctx[1]() as db:
        assert db.scalar(sa.select(sa.func.count()).select_from(M.Prescription)) == 0


@pytest.mark.parametrize("item", [
    {"genericName": "Azithromycin", "medicineId": "missing"},
    {"genericName": "Azithromycin", "medicineId": "med-azithromycin", "strength": "250 mg"},
    {"genericName": "Azithromycin", "medicineId": "med-azithromycin", "form": "SYRUP"},
    {"genericName": "Azithromycin", "medicineId": "med-azithromycin", "brandName": "Unrelated brand"},
])
def test_unknown_or_inconsistent_identity_is_refused(harness, item):
    assert issue(prescribing(harness), **item).status_code == 422


def test_legitimate_brand_and_single_salt_share_a_frozen_identity(harness):
    ctx = prescribing(harness)
    medicine(ctx[1])
    response = issue(ctx, genericName=" azithromycin ", medicineId="candidate",
                     brandName="Candidate brand", strength="500mg", form="tablet")
    assert response.status_code == 201, response.text
    item = response.json()["items"][0]
    assert (item["genericName"], item["brandName"], item["strength"], item["form"], item["scheduleClass"]) == (
        "Azithromycin", "Candidate brand", "500 mg", "TABLET", "H1")
    with ctx[1]() as db:
        stored = db.get(M.PrescriptionItem, item["id"])
        assert stored.medicine_identity["medicineId"] == "candidate"
        assert stored.medicine_identity["salts"] == ["Azithromycin"]


def test_strictest_published_salt_match_applies_even_with_an_explicit_id(harness):
    ctx = prescribing(harness)
    medicine(ctx[1], mid="strict", name="Strict synthetic brand", schedule="X")
    response = issue(ctx, genericName="Azithromycin", medicineId="med-azithromycin")
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "SCHEDULE_X_PROHIBITED"


@pytest.mark.parametrize("source,active", [("IMPORT", True), ("ADMIN", False)])
def test_unpublished_medicine_never_reaches_prescribing(harness, source, active):
    ctx = prescribing(harness)
    medicine(ctx[1], source=source, active=active)
    assert issue(ctx, genericName="Candidate brand", medicineId="candidate").status_code == 422


def test_stale_import_reviews_are_not_treated_as_published(harness):
    ctx = prescribing(harness)
    medicine(ctx[1], source="IMPORT")
    with ctx[1]() as db:
        master = db.get(M.Medicine, "candidate")
        salts = db.scalars(sa.select(M.MedicineIngredient).where(M.MedicineIngredient.medicine_id == master.id)).all()
        values = medicine_info.identity_values(master, salts)
        for field in medicine_info.IDENTITY_FIELDS:
            db.add(M.MedicineInfoField(id=f"review-{field}", medicine_id=master.id, field=field, state="REVIEWED",
                                       reviewed_hash=medicine_info.value_hash(field, values[field])))
        db.commit()
    assert issue(ctx, genericName="Candidate brand", medicineId="candidate").status_code == 201
    with ctx[1]() as db:
        db.get(M.Medicine, "candidate").pack = "Changed since review"
        db.commit()
    assert issue(ctx, genericName="Candidate brand", medicineId="candidate").status_code == 422


def test_missing_strength_cannot_guess_between_distinct_compositions(harness):
    ctx = prescribing(harness)
    medicine(ctx[1], strength=250)
    response = issue(ctx, genericName="Azithromycin")
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "MEDICINE_IDENTITY_AMBIGUOUS"
    assert issue(ctx, genericName="Azithromycin", strength="250 mg").status_code == 201


@pytest.mark.parametrize("variant", ["unknown", "unpublished", "inactive", "X", "ingredient", "strength", "form"])
def test_substitution_approval_denies_unverified_prohibited_or_non_equivalent_swaps(harness, variant):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    if variant != "unknown":
        medicine(factory, source="IMPORT" if variant == "unpublished" else "ADMIN", active=variant != "inactive",
                 schedule="X" if variant == "X" else "H1", salt="Paracetamol" if variant == "ingredient" else "Azithromycin",
                 strength=250 if variant == "strength" else 500, form="CAPSULE" if variant == "form" else "TABLET")
    response = client.post(f"/api/dispenses/{ctx['dispense']['id']}/substitutions", headers=ctx["pharm_headers"], json={
        "prescriptionItemId": ctx["prescription"]["items"][0]["id"], "proposedGeneric": "Candidate brand",
        "proposedMedicineId": "candidate", "reason": "Synthetic availability test"})
    assert response.status_code == 201
    pid = response.json()["id"]
    decision = decide(client, codes, pid)
    assert decision.status_code in (409, 422), decision.text
    with factory() as db:
        assert db.get(M.SubstitutionRequest, pid).status == "PENDING"
        assert db.get(M.SubstitutionRequest, pid).approved_identity is None
        assert db.get(M.Dispense, ctx["dispense"]["id"]).status == "SUBSTITUTION_PROPOSED"
    # A prescriber can still refuse a proposal without authorizing its medicine.
    assert decide(client, codes, pid, False).status_code == 200


def test_allergy_added_after_issue_requires_explicit_prescriber_acknowledgement(harness):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    pid = proposal(client, ctx)
    set_allergies(factory, ctx["patient"]["id"], ["Azithromycin"])
    assert decide(client, codes, pid).status_code == 409
    from test_clinical_fulfilment import second_client
    doctor = second_client(client)
    response = doctor.post(f"/api/substitutions/{pid}/decide", headers=login(doctor, codes, "doc@example.test"),
                           json={"approve": True, "acknowledgeAllergyConflict": True})
    doctor.close()
    assert response.status_code == 200
    with factory() as db:
        identity = db.get(M.SubstitutionRequest, pid).approved_identity
        assert identity["allergyConflictCount"] == 1
        assert identity["allergyAcknowledged"] is True and identity["allergyCheckedAt"] > 0


def test_approved_metadata_does_not_follow_later_master_edits(harness):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    original = ctx["prescription"]["items"][0]
    pid = proposal(client, ctx)
    assert decide(client, codes, pid).status_code == 200
    with factory() as db:
        saved = copy.deepcopy(db.get(M.SubstitutionRequest, pid).approved_identity)
        master = db.get(M.Medicine, "med-alternative-brand")
        master.name, master.schedule, master.dosage_form = "Changed master", "X", "CAPSULE"
        db.get(M.MedicineIngredient, "ingredient-med-alternative-brand").strength_value = 250
        db.commit()
    queue = client.get("/api/work/dispenses", headers=ctx["pharm_headers"])
    assert queue.status_code == 200
    item = queue.json()["items"][0]["prescription"]["items"][0]
    assert (item["brandName"], item["strength"], item["form"], item["scheduleClass"], item["dose"]) == (
        "Alternative brand", "500 mg", "TABLET", "H1", original["dose"])
    with factory() as db:
        assert db.get(M.SubstitutionRequest, pid).approved_identity == saved
        assert db.get(M.PrescriptionItem, original["id"]).brand_name == original["brandName"]


@pytest.mark.parametrize("historical", ["prescription", "approval"])
def test_missing_historical_identity_is_not_inferred_from_current_master(harness, historical):
    client, factory, codes = harness
    ctx = verified_dispense(client, factory, codes)
    pid = proposal(client, ctx)
    if historical == "approval":
        assert decide(client, codes, pid).status_code == 200
    with factory() as db:
        if historical == "prescription":
            db.get(M.PrescriptionItem, ctx["prescription"]["items"][0]["id"]).medicine_identity = None
        else:
            db.get(M.SubstitutionRequest, pid).approved_identity = None
        db.commit()
    if historical == "prescription":
        assert decide(client, codes, pid).status_code == 409
    else:
        assert client.get("/api/work/dispenses", headers=ctx["pharm_headers"]).status_code == 409


def test_additive_migration_preserves_historical_rows_as_unverified(monkeypatch):
    engine = sa.create_engine("sqlite://")
    metadata = sa.MetaData()
    for name in ("care_prescription_items", "care_substitution_requests"):
        table = sa.Table(name, metadata, sa.Column("id", sa.String(), primary_key=True))
        table.create(engine)
        with engine.begin() as db:
            db.execute(table.insert().values(id="historical"))
    specification = importlib.util.spec_from_file_location(
        "identity_migration", Path(__file__).resolve().parents[1] /
        "alembic/versions/e7a2b6c4d901_prescribed_medicine_identity.py")
    assert specification is not None and specification.loader is not None
    migration = importlib.util.module_from_spec(specification)
    specification.loader.exec_module(migration)
    with engine.begin() as db:
        monkeypatch.setattr(migration, "op", Operations(MigrationContext.configure(db)))
        migration.upgrade()
        assert db.execute(sa.text("SELECT medicine_identity FROM care_prescription_items")).scalar() is None
        assert db.execute(sa.text("SELECT approved_identity FROM care_substitution_requests")).scalar() is None
        assert all(c["nullable"] for c in sa.inspect(db).get_columns("care_substitution_requests") if c["name"] != "id")
        migration.downgrade()
        assert db.execute(sa.text("SELECT id FROM care_prescription_items")).scalar() == "historical"
    engine.dispose()
