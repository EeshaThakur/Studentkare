"""Dev-only: bulk-set every account's password to a default from the environment.

Reads ``DEFAULT_ACCOUNT_PASSWORD`` at startup.  When set **and** the app is
running in ``development`` mode, every account's password is replaced with a
hash of that value.  This is intentionally opt-in per environment so a
production deploy with a leaked ``.env`` does not re-hash credentials.

The module logs what it did but never logs the password itself.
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
    """Set every account password to ``DEFAULT_ACCOUNT_PASSWORD`` (dev only)."""
    plaintext = os.getenv("DEFAULT_ACCOUNT_PASSWORD", "")
    if not plaintext:
        return
    if app_env() not in ("development", "testing"):
        logger.warning("[DEFAULT_PASSWORD] Ignored — not a development environment.")
        return

    phash = hash_pin(plaintext)
    count = 0
    with SessionLocal() as db:
        for cred in db.scalars(select(M.AccountPassword)):
            cred.password_hash = phash
            cred.failed_attempts = 0
            cred.locked_until = 0.0
            count += 1
        for account in db.scalars(select(M.Account)):
            if account.id not in {c.account_id for c in db.scalars(select(M.AccountPassword))}:
                db.add(M.AccountPassword(
                    account_id=account.id,
                    password_hash=phash,
                    failed_attempts=0,
                    locked_until=0.0,
                    created_at=time.time(),
                    updated_at=0.0,
                    last_sign_in_at=0.0,
                ))
                count += 1
        db.commit()
    logger.info("[DEFAULT_PASSWORD] Set default password on %d account(s).", count)
