"""Who chose a health record's folder ("Choose for me").

Plan: docs/plans/tier1-record-import-2026-11-16.md, part B (approved 2026-11-16 by Krishna
Chintakayala).

``care_documents.category_source``: "" = the student picked the folder at upload (every
existing row), "auto" = they asked us to choose and have not confirmed or moved it,
"student" = they confirmed or moved it. A constant default, so no table rewrite.

Revision ID: b4e1c7d9a352
Revises: e7a3c1d9b250
Create Date: 2026-11-16
"""
import sqlalchemy as sa

from alembic import op

revision = "b4e1c7d9a352"
down_revision = "e7a3c1d9b250"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("care_documents", sa.Column("category_source", sa.String(16), nullable=False, server_default=""))


def downgrade() -> None:
    op.drop_column("care_documents", "category_source")
