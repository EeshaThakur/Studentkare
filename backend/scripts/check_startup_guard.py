"""Prove the production missing-secret refusal without accepting unrelated failures."""
import os
import secrets
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
EXPECTED_REFUSAL = "Set OTP_HASH_SECRET (or JWT_SECRET) before starting the production service."
IMPORT_OK = "STARTUP_IMPORT_OK"
REFUSAL_OK = "STARTUP_REFUSAL_OK"
CHECK_TIMEOUT_SECONDS = 120
TEST_SECRET = secrets.token_urlsafe(32)


def verify_startup_guard(run=subprocess.run) -> None:
    """Require successful imports with OTP/JWT, then the exact missing-secret error."""
    base = dict(os.environ, APP_ENV="production", PAYMENT_PROVIDER="razorpay",
                DATABASE_URL="postgresql://ci:ci@localhost:5432/ci",
                OTP_HASH_SECRET="", JWT_SECRET="", SENTRY_DSN="", OTEL_SDK_DISABLED="true")
    base["PYTHONPATH"] = os.pathsep.join((str(BACKEND), str(BACKEND / "app"), str(BACKEND.parent)))
    valid = f"from app.main import app\nassert app is not None\nprint({IMPORT_OK!r})"
    denied = (
        "try:\n    from app.main import app\n"
        "except RuntimeError as exc:\n"
        f"    if str(exc) != {EXPECTED_REFUSAL!r}:\n        raise\n"
        f"    print({REFUSAL_OK!r})\n"
        "else:\n    raise SystemExit('Missing-secret startup was accepted')\n"
    )
    cases = (
        (dict(base, OTP_HASH_SECRET=TEST_SECRET), valid, IMPORT_OK),
        (dict(base, JWT_SECRET=TEST_SECRET), valid, IMPORT_OK),
        (base, denied, REFUSAL_OK),
    )
    for env, code, marker in cases:
        result = run([sys.executable, "-c", code], cwd=BACKEND, env=env,
                     capture_output=True, text=True, timeout=CHECK_TIMEOUT_SECONDS)
        if result.returncode != 0 or marker not in result.stdout.splitlines():
            # Never echo arbitrary import logs or environment values into CI.
            raise RuntimeError("Production startup proof failed: expected import/refusal was not verified.")


if __name__ == "__main__":
    verify_startup_guard()
    print("PASS: valid OTP/JWT imports and exact missing-secret refusal verified")
