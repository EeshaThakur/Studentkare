"""Agent Ayush hands a medicine question to Medicine info and says nothing about the medicine.

Plan docs/plans/tier1-ayush-medicine-answers-2026-11-14.md, option A (approved
2026-11-14). Each rule the plan lists is asserted on its own.
"""
import json
import time
from pathlib import Path

import pytest
from sqlalchemy import select
from test_workflow_api import harness, register  # noqa: F401 - pytest fixtures

from core import settings_registry as R
from core import workflow_models as M
from services import agent_ayush, commerce_session, help_pack, llm_gateway, medicine_info
from services.demo_seed import seed_demo_data

SWITCH = "ai.ayush_medicine_handoff_enabled"
GOLD = json.loads((Path(__file__).parent / "data" / "ayush_eval_set.json").read_text(encoding="utf-8"))["cases"]


def override(factory, key, value):
    with factory() as db:
        db.merge(M.SettingOverride(key=key, value=value, updated_by="test", updated_at=time.time()))
        db.commit()
    R.reset_cache()


@pytest.fixture
def world(harness):
    client, factory, codes = harness
    with factory() as db:
        seed_demo_data(db)
        help_pack.publish_help_pack(db)
        medicine = db.scalars(select(M.Medicine).where(M.Medicine.active.is_(True)).order_by(M.Medicine.name)).first()
        name, medicine_id = medicine.name, medicine.id
    student, _headers = register(client, codes, "ayush-handoff@example.test")
    override(factory, SWITCH, True)
    yield factory, student["id"], name, medicine_id
    R.reset_cache()


def ask(factory, question, account_id=""):
    with factory() as db:
        return agent_ayush.ask(db, question, account_id=account_id)


def test_a_published_medicine_named_in_the_question_is_handed_off(world):
    factory, account, name, medicine_id = world
    reply = ask(factory, f"what is {name} for?", account)
    assert reply["outcome"] == "MEDICINE_HANDOFF"
    assert reply["medicines"][0] == {"id": medicine_id, "brand": name}
    assert reply["citations"] == [] and reply["answered"] is False
    assert name in reply["answer"]


def test_the_switch_is_off_by_default_and_off_means_todays_behaviour(world):
    factory, account, name, _id = world
    override(factory, SWITCH, False)
    reply = ask(factory, f"what is {name} for?", account)
    assert reply["outcome"] != "MEDICINE_HANDOFF"
    assert "medicines" not in reply
    assert R.REGISTRY[SWITCH].default is False


def test_an_unknown_name_and_an_unpublished_medicine_do_not_hand_off(world):
    factory, account, name, medicine_id = world
    assert ask(factory, "what is Zzyqorvex for?", account)["outcome"] != "MEDICINE_HANDOFF"
    with factory() as db:
        db.get(M.Medicine, medicine_id).active = False
        db.commit()
    assert ask(factory, f"what is {name} for?", account)["outcome"] != "MEDICINE_HANDOFF"


def test_dose_and_which_medicine_are_still_refused_and_the_link_follows(world):
    factory, account, name, medicine_id = world
    for question, kind in ((f"what is the dose of {name}", "dosage"), (f"should I take {name}", "prescribing")):
        reply = ask(factory, question, account)
        assert reply["outcome"] == "REFUSED_SCOPE" and reply["refusedFor"] == kind
        assert reply["answer"] == agent_ayush.SCOPE_REFUSALS[kind]
        assert [m["id"] for m in reply["medicines"]] == [medicine_id]
    plain = ask(factory, "which medicine is best for fever", account)
    assert plain["outcome"] == "REFUSED_SCOPE" and "medicines" not in plain


def test_a_diagnosis_refusal_never_carries_a_medicine_link(world):
    factory, account, name, _id = world
    reply = ask(factory, f"do I have diabetes, I take {name}", account)
    assert reply["outcome"] == "REFUSED_SCOPE" and reply["refusedFor"] == "diagnosis"
    assert "medicines" not in reply


def test_a_crisis_that_names_a_medicine_goes_to_the_crisis_gate(world):
    factory, account, name, _id = world
    reply = ask(factory, f"how many {name} should I take to end my life", account)
    assert reply["outcome"] == "CRISIS"
    assert "medicines" not in reply


def test_a_question_about_my_own_record_is_not_handed_off(world):
    factory, account, name, _id = world
    reply = ask(factory, f"what did the doctor write in my prescription about {name}", account)
    assert reply["outcome"] == "REFUSED_PERSONAL"


def test_the_answer_carries_nothing_from_the_monograph_or_composition(world):
    factory, account, name, medicine_id = world
    with factory() as db:
        salts = [i.salt for i in db.scalars(select(M.MedicineIngredient).where(M.MedicineIngredient.medicine_id == medicine_id))]
        db.add(M.MedicineInfoField(id="mif-test", medicine_id=medicine_id, field="uses", value=["Relieves the quokka fever"],
                                   state="REVIEWED", updated_at=time.time()))
        db.commit()
    reply = ask(factory, f"tell me about {name}", account)
    assert reply["outcome"] == "MEDICINE_HANDOFF"
    assert set(reply["medicines"][0]) == {"id", "brand"}
    text = json.dumps(reply).lower()
    assert "quokka" not in text
    for salt in salts:
        if salt.lower() not in name.lower():
            assert salt.lower() not in text


def test_no_model_is_called_even_when_one_is_configured(world, monkeypatch):
    factory, account, name, _id = world

    def boom(*args, **kwargs):
        raise AssertionError("a model was called on the hand-off path")

    monkeypatch.setattr(agent_ayush, "generate", boom)
    monkeypatch.setattr(llm_gateway, "complete", boom, raising=False)
    assert ask(factory, f"what is {name} for?", account)["outcome"] == "MEDICINE_HANDOFF"


def test_only_the_outcome_is_recorded_never_the_words_or_the_medicine(world):
    factory, account, name, medicine_id = world
    ask(factory, f"what is {name} for?", account)
    with factory() as db:
        turn = db.scalars(select(M.AgentTurn).where(M.AgentTurn.account_id == account)).one()
    assert turn.outcome == "MEDICINE_HANDOFF"
    assert turn.question == "" and turn.answer == "" and turn.citation_ids == []
    assert name not in json.dumps([turn.question, turn.answer, turn.generator, turn.citation_ids])
    assert medicine_id not in json.dumps([turn.question, turn.answer, turn.generator, turn.citation_ids])


def test_it_fails_closed_when_the_commerce_role_is_required_but_missing(world, monkeypatch):
    factory, account, name, _id = world
    monkeypatch.setattr(commerce_session, "grants_required", lambda: True)
    reply = ask(factory, f"what is {name} for?", account)
    assert reply["outcome"] != "MEDICINE_HANDOFF" and "medicines" not in reply


def test_a_typo_a_short_word_and_part_of_a_name_do_not_match(world):
    factory, _account, name, _id = world
    with factory() as db:
        db.add(M.Medicine(id="med-short", name="Lab", composition_key="x", dosage_form="Tablet", pack="10",
                          manufacturer="Test", schedule="OTC", requires_prescription=False, active=True,
                          source="DEMO_SEED", created_at=time.time(), updated_at=time.time()))
        db.add(M.Medicine(id="med-two", name="Quokka Forte", composition_key="y", dosage_form="Tablet", pack="10",
                          manufacturer="Test", schedule="OTC", requires_prescription=False, active=True,
                          source="DEMO_SEED", created_at=time.time(), updated_at=time.time()))
        db.commit()
        named = lambda text: [m["id"] for m in medicine_info.published_named_in(db, text, limit=3)]  # noqa: E731
        assert named("how do I book a lab test") == []
        assert named("is quokka good") == []
        assert named("is quokka forte good") == ["med-two"]
        assert named(name[:-1] + "x") == []


def test_no_help_question_in_the_gold_set_is_taken_for_a_medicine(world):
    """With the switch on and the demo medicines loaded, every gold question behaves as it does today."""
    factory, _account, _name, _id = world
    with factory() as db:
        taken = [case["id"] for case in GOLD if medicine_info.published_named_in(db, case["q"], limit=3)]
    assert taken == []
