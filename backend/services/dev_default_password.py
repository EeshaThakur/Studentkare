"""Dev-only: bulk-set every account's password and PIN to defaults from the environment,
and optionally create/update a specific named super admin account.

Reads ``DEFAULT_ACCOUNT_PASSWORD`` (for password login) and
``DEFAULT_ACCOUNT_PIN`` (for team-account PIN login) at startup.  When set **and**
the app is running in ``development`` or ``testing`` mode, every account's
credentials are replaced with hashes of those values.

When ``SETUP_SUPER_ADMIN_EMAIL`` is also set, creates/updates that email as a
SUPER_ADMIN with the given password and PIN.  This is intentionally opt-in per
deployment so no account is ever created without explicit env vars.

The module logs what it did but never logs the secrets themselves.
"""
from __future__ import annotations

import logging
import os
import time
import uuid

from sqlalchemy import select

from core import workflow_models as M
from core.app_env import app_env
from services.db_sql import SessionLocal
from services.team_accounts import hash_pin

logger = logging.getLogger(__name__)


def apply_default_password() -> None:
    """Set every account password to ``DEFAULT_ACCOUNT_PASSWORD`` and every
    team-account PIN to ``DEFAULT_ACCOUNT_PIN`` (both dev only).

    If ``SETUP_SUPER_ADMIN_EMAIL`` is set, also create/update that person as
    a SUPER_ADMIN with the password, PIN, verified email contact, and a
    NamedSuperAdmin entry.
    """
    password_plain = os.getenv("DEFAULT_ACCOUNT_PASSWORD", "")
    pin_plain = os.getenv("DEFAULT_ACCOUNT_PIN", "")
    setup_email = os.getenv("SETUP_SUPER_ADMIN_EMAIL", "")
    if not password_plain and not pin_plain and not setup_email:
        return
    if app_env() not in ("development", "testing"):
        logger.warning("[DEFAULT_PASSWORD] Ignored — not a development environment.")
        return

    pw_hash = hash_pin(password_plain) if password_plain else None
    pin_hash = hash_pin(pin_plain) if pin_plain else None

    pw_count = 0
    pin_count = 0
    setup_done = False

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
                        failed_attempts=0, locked_until=0.0,
                        created_at=time.time(), updated_at=0.0, last_sign_in_at=0.0,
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
                        failed_attempts=0, locked_until=0.0,
                        created_at=time.time(), rotated_at=0.0, last_sign_in_at=0.0,
                    ))
                    pin_count += 1

        if setup_email:
            _setup_super_admin(db, setup_email, pw_hash, pin_hash)
            setup_done = True

        db.commit()

    parts = []
    if pw_count:
        parts.append(f"{pw_count} password(s)")
    if pin_count:
        parts.append(f"{pin_count} PIN(s)")
    if setup_done:
        parts.append(f"super admin {setup_email} setup")
    if parts:
        logger.info("[DEFAULT_PASSWORD] Set default on %s.", " and ".join(parts))


def _setup_super_admin(db: DBSession, email: str, pw_hash: str | None, pin_hash: str | None) -> None:
    """Create or update a SUPER_ADMIN account with password, PIN, and contact."""
    email = email.strip().lower()
    now = time.time()

    account = db.scalar(select(M.Account).where(M.Account.identifier == email))
    if account is not None:
        account.active = True
        account.role = "SUPER_ADMIN"
    else:
        account = M.Account(
            id=str(uuid.uuid4()),
            identifier=email,
            channel="EMAIL",
            full_name=email.split("@")[0],
            role="SUPER_ADMIN",
            active=True,
            profile={},
            created_at=now,
            is_team_account=False,
            partner_kind="",
            staff_campus="",
        )
        db.add(account)
        db.flush()

    if pw_hash:
        cred = db.get(M.AccountPassword, account.id)
        if cred is None:
            db.add(M.AccountPassword(
                account_id=account.id, password_hash=pw_hash,
                failed_attempts=0, locked_until=0.0,
                created_at=now, updated_at=0.0, last_sign_in_at=0.0,
            ))
        else:
            cred.password_hash = pw_hash
            cred.failed_attempts = 0
            cred.locked_until = 0.0

    if pin_hash:
        pin_cred = db.get(M.StaffPinCredential, account.id)
        if pin_cred is None:
            db.add(M.StaffPinCredential(
                account_id=account.id, pin_hash=pin_hash,
                failed_attempts=0, locked_until=0.0,
                created_at=now, rotated_at=0.0, last_sign_in_at=0.0,
            ))
        else:
            pin_cred.pin_hash = pin_hash
            pin_cred.failed_attempts = 0
            pin_cred.locked_until = 0.0

    # Ensure verified email contact
    contact = db.scalar(select(M.AccountContact).where(
        M.AccountContact.account_id == account.id,
        M.AccountContact.kind == "EMAIL",
    ))
    if contact is None:
        db.add(M.AccountContact(
            id=str(uuid.uuid4()), account_id=account.id,
            kind="EMAIL", value=email, verified_at=now,
        ))

    # Ensure NamedSuperAdmin row
    if db.get(M.NamedSuperAdmin, account.id) is None:
        db.add(M.NamedSuperAdmin(
            account_id=account.id, created_by="setup-super-admin",
            created_at=now, totp_signed_in_at=0.0,
        ))
