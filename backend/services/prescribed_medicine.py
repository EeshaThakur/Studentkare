"""Verified medicine identities frozen on clinical decisions, never in commerce."""
from __future__ import annotations

import math
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from core import workflow_models as M
from core.medicine_composition import composition_key, salt_key, strength_label
from services import medicine_info, medicine_master

SCHEDULE_STRICTNESS = ("OTC", "H", "H1", "X")


class MedicineIdentity(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    medicineId: str = Field(min_length=1)
    genericName: str = Field(min_length=1, max_length=160)
    brandName: str = Field(max_length=160)
    strength: str = Field(min_length=1, max_length=60)
    form: str = Field(min_length=1, max_length=40)
    compositionKey: str = Field(min_length=1)
    scheduleClass: Literal["OTC", "H", "H1", "X"]
    salts: list[str] = Field(min_length=1)
    allergyCheckedAt: float = 0.0
    allergyConflictCount: int = Field(default=0, ge=0)
    allergyAcknowledged: bool = False


def read_identity(value: object) -> MedicineIdentity:
    try:
        return MedicineIdentity.model_validate(value)
    except ValidationError as exc:
        raise HTTPException(409, "MEDICINE_IDENTITY_REVIEW_REQUIRED") from exc


def _compact(value: str) -> str:
    return "".join(value.casefold().split())


def resolve_identity(db: Session, *, generic: str, medicine_id: str = "", brand: str = "",
                     strength: str = "", form: str = "") -> MedicineIdentity:
    """An ID and its name must identify the same published product/composition.

    All legitimate name/salt matches contribute to schedule strictness. Missing
    strength/form can be filled only when the remaining identity is unambiguous.
    Imported reviews are checked against current values, not just their state.
    """
    name = salt_key(generic)
    single_salt = (select(M.MedicineIngredient.medicine_id).group_by(M.MedicineIngredient.medicine_id)
                   .having(func.count() == 1))
    by_salt = select(M.MedicineIngredient.medicine_id).where(
        M.MedicineIngredient.salt_key == name, M.MedicineIngredient.medicine_id.in_(single_salt))
    conditions = (func.lower(M.Medicine.name) == name) | M.Medicine.id.in_(by_salt)
    if medicine_id:
        conditions = conditions | (M.Medicine.id == medicine_id)
    medicines = db.scalars(select(M.Medicine).where(medicine_master.published_medicine_clause(), conditions)
                          .order_by(M.Medicine.id).with_for_update()
                          .execution_options(populate_existing=True)).all()
    ingredients = medicine_master.ingredients_by_medicine(db, {m.id for m in medicines})
    reviews = medicine_info.rows_by_medicine(db, {m.id for m in medicines})
    valid = []
    for medicine in medicines:
        salts = ingredients.get(medicine.id, [])
        if not medicine_info.is_published(medicine, medicine_info.identity_values(medicine, salts),
                                         reviews.get(medicine.id, {})):
            continue
        if (not salts or medicine.schedule not in SCHEDULE_STRICTNESS
                or medicine.dosage_form not in medicine_master.DOSAGE_FORMS
                or any(s.salt_key != salt_key(s.salt) or s.strength_unit not in medicine_master.STRENGTH_UNITS
                       or not math.isfinite(s.strength_value) or s.strength_value <= 0 for s in salts)
                or medicine.composition_key != composition_key(
                    [(s.salt, s.strength_value, s.strength_unit) for s in salts])):
            raise HTTPException(422, {"code": "MEDICINE_IDENTITY_INVALID"})
        generic_key = " + ".join(sorted(s.salt_key for s in salts))
        if name not in (salt_key(medicine.name), generic_key):
            if medicine.id == medicine_id:
                raise HTTPException(422, {"code": "MEDICINE_IDENTITY_MISMATCH"})
            continue
        valid.append((medicine, salts))
    if not valid or (medicine_id and not any(m.id == medicine_id for m, _ in valid)):
        raise HTTPException(422, {"code": "SCHEDULE_UNKNOWN"})
    schedule = max((m.schedule for m, _ in valid), key=SCHEDULE_STRICTNESS.index)
    selected = [(m, salts) for m, salts in valid
                if (not medicine_id or m.id == medicine_id)
                and (not brand or salt_key(brand) == salt_key(m.name))
                and (not strength or _compact(strength) == _compact(
                    " + ".join(strength_label(s.strength_value, s.strength_unit) for s in salts)))
                and (not form or salt_key(form) == salt_key(m.dosage_form))]
    if not selected:
        raise HTTPException(422, {"code": "MEDICINE_IDENTITY_MISMATCH"})
    if len({(m.composition_key, m.dosage_form) for m, _ in selected}) != 1:
        raise HTTPException(422, {"code": "MEDICINE_IDENTITY_AMBIGUOUS"})
    medicine, salts = selected[0]
    generic_name = " + ".join(s.salt for s in sorted(salts, key=lambda s: s.salt_key))
    try:
        return MedicineIdentity(
            medicineId=medicine.id, genericName=generic_name,
            brandName=medicine.name if brand or medicine_id or name == salt_key(medicine.name)
            and salt_key(medicine.name) != salt_key(generic_name) else "",
            strength=" + ".join(strength_label(s.strength_value, s.strength_unit) for s in salts),
            form=medicine.dosage_form, compositionKey=medicine.composition_key,
            scheduleClass=schedule, salts=[s.salt for s in salts],
        )
    except ValidationError as exc:
        raise HTTPException(422, {"code": "MEDICINE_IDENTITY_INVALID"}) from exc


def equivalent(original: MedicineIdentity, proposed: MedicineIdentity) -> bool:
    return original.compositionKey == proposed.compositionKey and original.form == proposed.form


def fulfilment_identity(identity: MedicineIdentity) -> dict[str, str | bool]:
    return {"genericName": identity.genericName, "brandName": identity.brandName,
            "strength": identity.strength, "form": identity.form,
            "scheduleClass": identity.scheduleClass, "registerRequired": identity.scheduleClass in ("H1", "X")}
