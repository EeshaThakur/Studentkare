"""Merge the two branches that each started from the document auto-file follow-up.

#350 (SOS request receipts, a8c4f2e6d190) and #377 (who chose a record's folder,
b4e1c7d9a352) were each written on top of e7a3c1d9b250 and merged separately, which
left two heads and made `alembic upgrade head` fail. This revision joins them; it
changes no schema.

Revision ID: c6f2a9d4e781
Revises: a8c4f2e6d190, b4e1c7d9a352
Create Date: 2026-11-16
"""

revision = "c6f2a9d4e781"
down_revision = ("a8c4f2e6d190", "b4e1c7d9a352")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
