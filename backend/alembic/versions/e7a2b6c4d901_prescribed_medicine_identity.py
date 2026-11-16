"""Freeze verified medicine metadata on clinical issue/approval decisions.

Historical rows remain NULL: do not infer an earlier decision from today's master.
"""
import sqlalchemy as sa

from alembic import op

revision = "e7a2b6c4d901"
down_revision = "c6f2a9d4e781"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("care_prescription_items", sa.Column("medicine_identity", sa.JSON(), nullable=True))
    op.add_column("care_substitution_requests", sa.Column("proposed_medicine_id", sa.String(), nullable=True))
    op.add_column("care_substitution_requests", sa.Column("approved_identity", sa.JSON(), nullable=True))


def downgrade() -> None:
    op.drop_column("care_substitution_requests", "approved_identity")
    op.drop_column("care_substitution_requests", "proposed_medicine_id")
    op.drop_column("care_prescription_items", "medicine_identity")
