"""Create or update a super admin account with password and PIN.

Usage (on the server, with the backend env loaded):
    python -m scripts.setup_super_admin kktejas@icloud.com "K K Tejas" Omhanuma@0504 050400

This creates an individual SUPER_ADMIN account with:
- Verified email contact (so OTP/password sign-in works)
- Password credential (care_account_passwords)
- PIN credential (care_staff_pin_credentials) so staff-sign-in works

If the account already exists, it updates password and PIN.
"""
from __future__ import annotations

import os
import sys
import time
import uuid

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select

from core import workflow_models as M
from services.db_sql import SessionLocal
from services.team_accounts import hash_pin


def main() -> None:
    if len(sys.argv) < 5:
        print("Usage: python -m scripts.setup_super_admin <email> <full_name> <password> <pin>")
        print("Example: python -m scripts.setup_super_admin kktejas@icloud.com 'K K Tejas' Omhanuma@0504 050400")
        sys.exit(1)

    email = sys.argv[1]
    full_name = sys.argv[2]
    password = sys.argv[3]
    pin = sys.argv[4]

    if len(pin) != 6 or not pin.isdigit():
        print("ERROR: PIN must be exactly 6 digits.")
        sys.exit(1)

    pw_hash = hash_pin(password)
    pin_hash = hash_pin(pin)
    now = time.time()

    with SessionLocal() as db:
        existing = db.scalar(select(M.Account).where(M.Account.identifier == email))
        if existing is not None:
            print(f"Account already exists: id={existing.id}, role={existing.role}, active={existing.active}")
            existing.active = True
            existing.role = "SUPER_ADMIN"

            cred = db.get(M.AccountPassword, existing.id)
            if cred is None:
                db.add(M.AccountPassword(
                    account_id=existing.id, password_hash=pw_hash,
                    failed_attempts=0, locked_until=0.0,
                    created_at=now, updated_at=0.0, last_sign_in_at=0.0))
                print(f"  -> Added password credential.")
            else:
                cred.password_hash = pw_hash
                cred.failed_attempts = 0
                cred.locked_until = 0.0
                cred.updated_at = now
                print(f"  -> Updated password.")

            pin_cred = db.get(M.StaffPinCredential, existing.id)
            if pin_cred is None:
                db.add(M.StaffPinCredential(
                    account_id=existing.id, pin_hash=pin_hash,
                    failed_attempts=0, locked_until=0.0,
                    created_at=now, rotated_at=0.0, last_sign_in_at=0.0))
                print(f"  -> Added PIN credential.")
            else:
                pin_cred.pin_hash = pin_hash
                pin_cred.failed_attempts = 0
                pin_cred.locked_until = 0.0
                pin_cred.rotated_at = now
                print(f"  -> Updated PIN.")

            # Ensure contact row is verified
            contact = db.scalar(select(M.AccountContact).where(
                M.AccountContact.account_id == existing.id,
                M.AccountContact.kind == "EMAIL"))
            if contact is None:
                db.add(M.AccountContact(
                    id=str(uuid.uuid4()), account_id=existing.id,
                    kind="EMAIL", value=email, verified_at=now))
                print(f"  -> Added verified email contact.")

            # Add NamedSuperAdmin row if missing
            if db.get(M.NamedSuperAdmin, existing.id) is None:
                db.add(M.NamedSuperAdmin(
                    account_id=existing.id, created_by="cli-setup",
                    created_at=now, totp_signed_in_at=0.0))
                print(f"  -> Added NamedSuperAdmin entry.")

            db.commit()
            print(f"\nUpdated. Login with email={email}, password={password}, PIN={pin}")
            return

        # Create new account
        account_id = str(uuid.uuid4())
        account = M.Account(
            id=account_id, identifier=email, channel="EMAIL",
            full_name=full_name, role="SUPER_ADMIN", active=True,
            profile={}, created_at=now, is_team_account=False,
            partner_kind="", staff_campus="",
        )
        db.add(account)
        db.flush()

        db.add(M.AccountContact(
            id=str(uuid.uuid4()), account_id=account_id, kind="EMAIL",
            value=email, verified_at=now,
        ))
        db.add(M.AccountPassword(
            account_id=account_id, password_hash=pw_hash,
            failed_attempts=0, locked_until=0.0,
            created_at=now, updated_at=0.0, last_sign_in_at=0.0,
        ))
        db.add(M.StaffPinCredential(
            account_id=account_id, pin_hash=pin_hash,
            failed_attempts=0, locked_until=0.0,
            created_at=now, rotated_at=0.0, last_sign_in_at=0.0,
        ))
        db.add(M.NamedSuperAdmin(
            account_id=account_id, created_by="cli-setup",
            created_at=now, totp_signed_in_at=0.0,
        ))
        db.commit()
        print(f"Created super admin account:")
        print(f"  ID: {account_id}")
        print(f"  Email: {email}")
        print(f"  Full name: {full_name}")
        print(f"  Role: SUPER_ADMIN")
        print(f"  Password: {password}")
        print(f"  PIN: {pin}")
        print(f"\nLogin options:")
        print(f"  1. Staff sign-in: email={email}, PIN={pin}")
        print(f"  2. Password sign-in (if enabled): email={email}, password={password}")


if __name__ == "__main__":
    main()
