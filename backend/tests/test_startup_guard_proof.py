"""An unrelated import failure must never produce a passing startup verdict."""
from subprocess import CompletedProcess

import pytest

from scripts.check_startup_guard import IMPORT_OK, REFUSAL_OK, verify_startup_guard


def test_positive_imports_and_denial_control_both_secret_sources():
    calls = []

    def run(command, **kwargs):
        calls.append(kwargs["env"])
        marker = REFUSAL_OK if len(calls) == 3 else IMPORT_OK
        return CompletedProcess(command, 0, marker + "\n", "")

    verify_startup_guard(run)
    assert calls[0]["OTP_HASH_SECRET"] and not calls[0]["JWT_SECRET"]
    assert calls[1]["JWT_SECRET"] and not calls[1]["OTP_HASH_SECRET"]
    assert not calls[2]["OTP_HASH_SECRET"] and not calls[2]["JWT_SECRET"]
    assert all(env["APP_ENV"] == "production" for env in calls)


@pytest.mark.parametrize("failure_at", [0, 1, 2])
@pytest.mark.parametrize("returncode,output", [
    (1, "ModuleNotFoundError: unrelated dependency"),
    (1, REFUSAL_OK),
    (0, ""),
    (0, "unrelated output"),
])
def test_any_unrelated_failure_or_missing_proof_denies(failure_at, returncode, output):
    calls = []

    def run(command, **kwargs):
        index = len(calls)
        calls.append(kwargs)
        if index == failure_at:
            return CompletedProcess(command, returncode, output, "")
        return CompletedProcess(command, 0, (REFUSAL_OK if index == 2 else IMPORT_OK) + "\n", "")

    with pytest.raises(RuntimeError, match="startup proof failed"):
        verify_startup_guard(run)
    assert len(calls) == failure_at + 1
