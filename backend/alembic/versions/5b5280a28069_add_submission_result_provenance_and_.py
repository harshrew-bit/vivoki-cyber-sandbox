"""add_submission_result_provenance_and_revision

Revision ID: 5b5280a28069
Revises: 04c8a079a4dc
Create Date: 2026-12-04 16:07:22.488492

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '5b5280a28069'
down_revision: Union[str, Sequence[str], None] = '04c8a079a4dc'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema while preserving existing attempt and child score records."""
    dialect_name = op.get_bind().dialect.name

    # 1. Add Attempt.revision with initial value 1 without dropping/recreating
    #    attempts on SQLite (dropping attempts with PRAGMA foreign_keys=ON would
    #    cascade-delete child rows in skill_scores/evidence_items/events).
    if dialect_name == 'sqlite':
        op.execute(
            sa.text(
                'ALTER TABLE attempts ADD COLUMN revision INTEGER NOT NULL DEFAULT 1 '
                'CONSTRAINT ck_attempts_revision_positive CHECK (revision >= 1)'
            )
        )
    else:
        op.add_column(
            'attempts',
            sa.Column('revision', sa.Integer(), nullable=False, server_default=sa.text('1')),
        )
        op.create_check_constraint(
            op.f('ck_attempts_revision_positive'),
            'attempts',
            'revision >= 1',
        )
        op.alter_column('attempts', 'revision', existing_type=sa.Integer(), server_default=None)

    # 2. Create assessment_submissions
    op.create_table(
        'assessment_submissions',
        sa.Column('attempt_id', sa.Uuid(), nullable=False),
        sa.Column('correlated_evidence_ids', sa.JSON(), nullable=False),
        sa.Column('timeline_note', sa.Text(), nullable=False),
        sa.Column('fact_vs_assumption', sa.JSON(), nullable=False),
        sa.Column('data_sensitivity', sa.String(length=64), nullable=True),
        sa.Column('regulatory_policy_ids', sa.JSON(), nullable=False),
        sa.Column('notification_decision', sa.String(length=64), nullable=True),
        sa.Column('containment_actions', sa.JSON(), nullable=False),
        sa.Column('containment_order', sa.JSON(), nullable=False),
        sa.Column('containment_rationale', sa.Text(), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "data_sensitivity IS NULL OR data_sensitivity IN "
            "('Public', 'Internal', 'Confidential / Commercial', "
            "'Restricted / KYC-PII', 'Restricted / PHI & Cardholder')",
            name=op.f('ck_assessment_submissions_data_sensitivity_valid'),
        ),
        sa.CheckConstraint(
            "notification_decision IS NULL OR notification_decision IN "
            "('escalate_dpo_assess_72h', 'escalate_dpo_auto_notify', "
            "'notify_clients_immediately', 'internal_only_no_escalation')",
            name=op.f('ck_assessment_submissions_notification_decision_valid'),
        ),
        sa.ForeignKeyConstraint(
            ['attempt_id'],
            ['attempts.id'],
            name=op.f('fk_assessment_submissions_attempt_id_attempts'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_assessment_submissions')),
        sa.UniqueConstraint('attempt_id', name='uq_assessment_submissions_attempt_id'),
    )
    with op.batch_alter_table('assessment_submissions', schema=None) as batch_op:
        batch_op.create_index('ix_assessment_submissions_attempt_id', ['attempt_id'], unique=False)

    # 3. Create assessment_results
    op.create_table(
        'assessment_results',
        sa.Column('attempt_id', sa.Uuid(), nullable=False),
        sa.Column('assessment_version', sa.String(length=32), nullable=False),
        sa.Column('total_score', sa.Float(), nullable=False),
        sa.Column('max_total_score', sa.Float(), nullable=False),
        sa.Column('grading_summary_mode', sa.String(length=32), nullable=False),
        sa.Column('llm_points_awarded', sa.Float(), nullable=False),
        sa.Column('fallback_points_awarded', sa.Float(), nullable=False),
        sa.Column('scored_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.CheckConstraint('max_total_score = 100', name=op.f('ck_assessment_results_max_total_score_100')),
        sa.CheckConstraint(
            'total_score >= 0 AND total_score <= max_total_score',
            name=op.f('ck_assessment_results_total_score_within_bounds'),
        ),
        sa.CheckConstraint(
            "grading_summary_mode IN "
            "('deterministic_only', 'deterministic_fallback', 'hybrid_partial_llm', 'hybrid_all_llm')",
            name=op.f('ck_assessment_results_grading_summary_mode_valid'),
        ),
        sa.CheckConstraint(
            'llm_points_awarded >= 0 AND llm_points_awarded <= 6',
            name=op.f('ck_assessment_results_llm_points_within_bounds'),
        ),
        sa.CheckConstraint(
            'fallback_points_awarded >= 0 AND fallback_points_awarded <= 6',
            name=op.f('ck_assessment_results_fallback_points_within_bounds'),
        ),
        sa.ForeignKeyConstraint(
            ['attempt_id'],
            ['attempts.id'],
            name=op.f('fk_assessment_results_attempt_id_attempts'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_assessment_results')),
        sa.UniqueConstraint('attempt_id', name='uq_assessment_results_attempt_id'),
    )
    with op.batch_alter_table('assessment_results', schema=None) as batch_op:
        batch_op.create_index('ix_assessment_results_attempt_id', ['attempt_id'], unique=False)

    # 4. Create tone_grading_provenance
    op.create_table(
        'tone_grading_provenance',
        sa.Column('attempt_id', sa.Uuid(), nullable=False),
        sa.Column('thread_id', sa.String(length=64), nullable=False),
        sa.Column('criterion_id', sa.String(length=32), nullable=False),
        sa.Column('evaluation_mode', sa.String(length=32), nullable=False),
        sa.Column('awarded_points', sa.Float(), nullable=False),
        sa.Column('max_points', sa.Float(), nullable=False),
        sa.Column('llm_attempted', sa.Boolean(), nullable=False),
        sa.Column('fallback_triggered', sa.Boolean(), nullable=False),
        sa.Column('fallback_reason', sa.String(length=32), nullable=False),
        sa.Column('model_identifier', sa.String(length=128), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.CheckConstraint(
            "thread_id IN ('dpo_legal', 'client_security', 'marketing_manager')",
            name=op.f('ck_tone_grading_provenance_thread_id_valid'),
        ),
        sa.CheckConstraint(
            "criterion_id IN ('S3-DPO-TONE', 'S3-CLI-TONE', 'S3-MKT-TONE')",
            name=op.f('ck_tone_grading_provenance_criterion_id_valid'),
        ),
        sa.CheckConstraint(
            "(thread_id = 'dpo_legal' AND criterion_id = 'S3-DPO-TONE') OR "
            "(thread_id = 'client_security' AND criterion_id = 'S3-CLI-TONE') OR "
            "(thread_id = 'marketing_manager' AND criterion_id = 'S3-MKT-TONE')",
            name=op.f('ck_tone_grading_provenance_thread_criterion_pair_valid'),
        ),
        sa.CheckConstraint(
            "evaluation_mode IN ('llm', 'deterministic_fallback')",
            name=op.f('ck_tone_grading_provenance_evaluation_mode_valid'),
        ),
        sa.CheckConstraint('max_points = 2', name=op.f('ck_tone_grading_provenance_max_points_2')),
        sa.CheckConstraint(
            'awarded_points >= 0 AND awarded_points <= max_points',
            name=op.f('ck_tone_grading_provenance_awarded_points_within_bounds'),
        ),
        sa.CheckConstraint(
            "fallback_reason IN "
            "('none', 'disabled', 'missing_api_key', 'empty_reply', 'ambiguous_reply', "
            "'capacity_exceeded', 'cancelled_before_start', 'internal_error', "
            "'timeout', 'http_error', 'malformed_response')",
            name=op.f('ck_tone_grading_provenance_fallback_reason_valid'),
        ),
        sa.CheckConstraint(
            "("
            "  evaluation_mode = 'llm' "
            "  AND llm_attempted IS TRUE "
            "  AND fallback_triggered IS FALSE "
            "  AND fallback_reason = 'none'"
            ") OR ("
            "  evaluation_mode = 'deterministic_fallback' "
            "  AND fallback_triggered IS TRUE "
            "  AND ("
            "    (fallback_reason IN ('timeout', 'http_error', 'malformed_response') AND llm_attempted IS TRUE) "
            "    OR ("
            "      fallback_reason IN ('disabled', 'missing_api_key', 'empty_reply', 'ambiguous_reply', "
            "                          'capacity_exceeded', 'cancelled_before_start', 'internal_error') "
            "      AND llm_attempted IS FALSE"
            "    )"
            "  )"
            ")",
            name=op.f('ck_tone_grading_provenance_provenance_consistency_valid'),
        ),
        sa.ForeignKeyConstraint(
            ['attempt_id'],
            ['attempts.id'],
            name=op.f('fk_tone_grading_provenance_attempt_id_attempts'),
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_tone_grading_provenance')),
        sa.UniqueConstraint('attempt_id', 'thread_id', name='uq_tone_provenance_attempt_thread'),
        sa.UniqueConstraint('attempt_id', 'criterion_id', name='uq_tone_provenance_attempt_criterion'),
    )
    with op.batch_alter_table('tone_grading_provenance', schema=None) as batch_op:
        batch_op.create_index('ix_tone_grading_provenance_attempt_id', ['attempt_id'], unique=False)

    # 5. Extend skill_scores preserving existing child score_items rows
    if dialect_name == 'sqlite':
        op.execute(
            sa.text(
                "ALTER TABLE skill_scores ADD COLUMN skill_name VARCHAR(128) NOT NULL DEFAULT ''"
            )
        )
        op.execute(
            sa.text('ALTER TABLE skill_scores ADD COLUMN raw_score FLOAT NOT NULL DEFAULT 0')
        )
    else:
        op.add_column('skill_scores', sa.Column('skill_name', sa.String(length=128), nullable=True))
        op.add_column('skill_scores', sa.Column('raw_score', sa.Float(), nullable=True))

    op.execute(
        sa.text(
            "UPDATE skill_scores "
            "SET raw_score = score, "
            "    skill_name = CASE skill_id "
            "        WHEN 'skill_1' THEN 'Threat & Evidence Analysis' "
            "        WHEN 'skill_2' THEN 'Compliance & Risk Triage' "
            "        ELSE 'Stakeholder & Crisis Communication' "
            "    END"
        )
    )

    if dialect_name != 'sqlite':
        op.alter_column(
            'skill_scores', 'skill_name', existing_type=sa.String(length=128), nullable=False
        )
        op.alter_column('skill_scores', 'raw_score', existing_type=sa.Float(), nullable=False)
        op.create_check_constraint(
            op.f('ck_skill_scores_raw_score_lte_max_score'),
            'skill_scores',
            'raw_score <= max_score',
        )

    # 6. Extend score_items preserving existing rows
    with op.batch_alter_table('score_items', schema=None) as batch_op:
        batch_op.add_column(sa.Column('passed', sa.Boolean(), nullable=True))

    op.execute(sa.text('UPDATE score_items SET passed = (awarded_points >= max_points)'))

    with op.batch_alter_table('score_items', schema=None) as batch_op:
        batch_op.alter_column('passed', existing_type=sa.Boolean(), nullable=False)
        batch_op.drop_constraint(op.f('ck_score_items_max_points_nonnegative'), type_='check')
        batch_op.create_check_constraint(
            op.f('ck_score_items_max_points_within_bounds'),
            'max_points >= 0 AND max_points <= 4',
        )
        batch_op.create_check_constraint(
            op.f('ck_score_items_awarded_points_within_criterion_floor'),
            "("
            "  criterion_id IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') "
            "  AND awarded_points >= -3"
            ") OR ("
            "  criterion_id NOT IN ('S1-C1', 'S1-C2', 'S2-P1', 'S2-P2', 'S2-P3', 'S2-P4') "
            "  AND awarded_points >= 0"
            ")",
        )


def downgrade() -> None:
    """Downgrade schema cleanly back to 04c8a079a4dc."""
    dialect_name = op.get_bind().dialect.name

    with op.batch_alter_table('score_items', schema=None) as batch_op:
        batch_op.drop_constraint(
            op.f('ck_score_items_awarded_points_within_criterion_floor'),
            type_='check',
        )
        batch_op.drop_constraint(
            op.f('ck_score_items_max_points_within_bounds'),
            type_='check',
        )
        batch_op.create_check_constraint(
            op.f('ck_score_items_max_points_nonnegative'),
            'max_points >= 0',
        )
        batch_op.drop_column('passed')

    if dialect_name == 'sqlite':
        op.execute(sa.text('ALTER TABLE skill_scores DROP COLUMN raw_score'))
        op.execute(sa.text('ALTER TABLE skill_scores DROP COLUMN skill_name'))
    else:
        op.drop_constraint(
            op.f('ck_skill_scores_raw_score_lte_max_score'),
            'skill_scores',
            type_='check',
        )
        op.drop_column('skill_scores', 'raw_score')
        op.drop_column('skill_scores', 'skill_name')

    with op.batch_alter_table('tone_grading_provenance', schema=None) as batch_op:
        batch_op.drop_index('ix_tone_grading_provenance_attempt_id')
    op.drop_table('tone_grading_provenance')

    with op.batch_alter_table('assessment_results', schema=None) as batch_op:
        batch_op.drop_index('ix_assessment_results_attempt_id')
    op.drop_table('assessment_results')

    with op.batch_alter_table('assessment_submissions', schema=None) as batch_op:
        batch_op.drop_index('ix_assessment_submissions_attempt_id')
    op.drop_table('assessment_submissions')

    if dialect_name == 'sqlite':
        op.execute(sa.text('ALTER TABLE attempts DROP COLUMN revision'))
    else:
        op.drop_constraint(op.f('ck_attempts_revision_positive'), 'attempts', type_='check')
        op.drop_column('attempts', 'revision')
