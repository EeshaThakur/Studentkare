"""Dev-only: bulk-set every account's password and PIN to defaults from the environment.

Reads ``DEFAULT_ACCOUNT_PASSWORD`` (for password login) and
``DEFAULT_ACCOUNT_PIN`` (for team-account PIN login) at startup.  When set **and**
the app is running in ``development`` or ``testing`` mode, every account's
credentials are replaced with hashes of those values.

The module logs what it did but never logs the secrets themselves.
"""
from __future__ import annotations

import logging
import os
import time

from sqlalchemy import select

from core import workflow_models as M
from core.app_env import app_env
from services.db_sql import SessionLocal
from services.team_accounts import hash_pin

logger = logging.getLogger(__name__)


def apply_default_password() -> None:
    """Set every account password to ``DEFAULT_ACCOUNT_PASSWORD`` and every
    team-account PIN to ``DEFAULT_ACCOUNT_PIN`` (both dev only)."""
    password_plain = os.getenv("DEFAULT_ACCOUNT_PASSWORD", "")
    pin_plain = os.getenv("DEFAULT_ACCOUNT_PIN", "")
    if not password_plain and not pin_plain:
        return
    if app_env() not in ("development", "testing"):
        logger.warning("[DEFAULT_PASSWORD] Ignored — not a development environment.")
        return

    pw_hash = hash_pin(password_plain) if password_plain else None
    pin_hash = hash_pin(pin_plain) if pin_plain else None

    pw_count = 0
    pin_count = 0

    with SessionLocal() as db:
        if pw_hash:
            for cred in db.scalars(select(M.AccountPassword)):
                cred.password_hash = pw_hash
                cred.failed_attempts = 0
                cred.locked_until = 0.0
                pw_count += 1
            for account in db.scalars(select(M.Account)):
                if account.id not in {c.account_id for c in db.scalars(select(M.AccountPassword))}:
                    db.add(M.AccountPassword(
                        account_id=account.id,
                        password_hash=pw_hash,
                        failed_attempts=0,
                        locked_until=0.0,
                        created_at=time.time(),
                        updated_at=0.0,
                        last_sign_in_at=0.0,
                    ))
                    pw_count += 1

        if pin_hash:
            for cred in db.scalars(select(M.StaffPinCredential)):
                cred.pin_hash = pin_hash
                cred.failed_attempts = 0
                cred.locked_until = 0.0
                pin_count += 1
            for account in db.scalars(select(M.Account)):
                if account.id not in {c.account_id for c in db.scalars(select(M.StaffPinCredential))}:
                    db.add(M.StaffPinCredential(
                        account_id=account.id,
                        pin_hash=pin_hash,
                        failed_attempts=0,
                        locked_until=0.0,
                        created_at=time.time(),
                        rotated_at=0.0,
                        last_sign_in_at=0.0,
                    ))
                    pin_count += 1

        db.commit()

    parts = []
    if pw_count:
        parts.append(f"{pw_count} password(s)")
    if pin_count:
        parts.append(f"{pin_count} PIN(s)")
    if parts:
        logger.info("[DEFAULT_PASSWORD] Set default on %s.", " and ".join(parts))
