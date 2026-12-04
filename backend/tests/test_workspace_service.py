"""Tests for WorkspaceService delegation, revision control, validation, and isolation."""

from datetime import datetime, timezone
import inspect
from pathlib import Path
import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.database import create_db_engine
from app.models import (
    AssessmentSubmission,
    Attempt,
    Base,
    Event,
    EvidenceItem,
    InboxThread,
    TriageDecision,
)
from app.repositories import AttemptRepository
from app.schemas.submission import AssessmentSubmissionPayload
from app.services import workspace_service as ws_mod
from app.services.workspace_service import (
    WorkspaceAlreadySubmittedError,
    WorkspaceAttemptNotFoundError,
    WorkspaceConsistencyError,
    WorkspaceRevisionConflictError,
    WorkspaceService,
    WorkspaceValidationError,
)


def _make_repo(tmp_path: Path) -> tuple[object, sessionmaker[Session], AttemptRepository]:
    db_url = f"sqlite:///{tmp_path / f'ws_svc_{uuid.uuid4().hex}.db'}"
    eng = create_db_engine(db_url)
    Base.metadata.create_all(bind=eng)
    factory = sessionmaker(
        bind=eng,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    return eng, factory, AttemptRepository(factory)


def _draft_payload() -> AssessmentSubmissionPayload:
    return AssessmentSubmissionPayload(
        correlated_evidence_ids=["E1", "E3"],
        timeline_note="08:31Z PutBucketPolicy preceded 08:47Z GetObject reads.",
        fact_vs_assumption={"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
        data_sensitivity="Restricted / KYC-PII",
        regulatory_policy_ids=["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
        notification_decision="escalate_dpo_assess_72h",
        containment_actions=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
        containment_order=["restrict_public_bucket_access", "preserve_logs_and_evidence"],
        containment_rationale="Stop public reads while preserving logs.",
    )


def test_workspace_service_delegates_all_seven_methods_and_passes_expected_revision(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    eng, factory, repo = _make_repo(tmp_path)
    try:
        with factory() as session:
            att = Attempt(assessment_version="1.0.0")
            session.add(att)
            session.flush()
            attempt_id = att.id
            session.add(
                InboxThread(
                    attempt_id=attempt_id,
                    thread_id="dpo_legal",
                    stakeholder_role="DPO & Legal",
                    subject="INC-2026-0142",
                    status="unread",
                )
            )
            session.commit()

        calls: list[tuple[str, int]] = []
        for method_name in (
            "open_evidence",
            "set_evidence_flag",
            "update_evidence_notes",
            "upsert_triage_decision",
            "update_inbox_thread_status",
            "create_inbox_reply",
            "save_submission_draft",
        ):
            orig = getattr(repo, method_name)

            def _make_wrapper(name: str, fn):
                def _wrapped(*args, **kwargs):
                    calls.append((name, kwargs["expected_revision"]))
                    return fn(*args, **kwargs)

                return _wrapped

            monkeypatch.setattr(repo, method_name, _make_wrapper(method_name, orig))

        service = WorkspaceService(repo)
        r1 = service.open_evidence(attempt_id, expected_revision=1, evidence_id="E1")
        r2 = service.set_evidence_flag(
            attempt_id,
            expected_revision=r1.revision,
            evidence_id="E1",
            flag_status="flagged_critical",
        )
        r3 = service.update_evidence_notes(
            attempt_id,
            expected_revision=r2.revision,
            evidence_id="E1",
            notes="Verified bucket policy.",
        )
        r4 = service.upsert_triage_decision(
            attempt_id,
            expected_revision=r3.revision,
            finding_id="F1",
            classification="True Positive",
            severity="Critical",
            notes="Confirmed public bucket.",
        )
        r5 = service.update_inbox_thread_status(
            attempt_id,
            expected_revision=r4.revision,
            thread_id="dpo_legal",
            status="open",
        )
        r6 = service.create_inbox_reply(
            attempt_id,
            expected_revision=r5.revision,
            thread_id="dpo_legal",
            reply_text="Escalating INC-2026-0142 for DPO review.",
        )
        r7 = service.save_submission_draft(
            attempt_id,
            expected_revision=r6.revision,
            payload=_draft_payload().model_dump(),
        )

        assert r7.revision == 8
        assert calls == [
            ("open_evidence", 1),
            ("set_evidence_flag", 2),
            ("update_evidence_notes", 3),
            ("upsert_triage_decision", 4),
            ("update_inbox_thread_status", 5),
            ("create_inbox_reply", 6),
            ("save_submission_draft", 7),
        ]

        with factory() as session:
            assert session.get(Attempt, attempt_id).revision == 8  # type: ignore[union-attr]
            assert session.execute(select(EvidenceItem)).scalars().all().__len__() == 1
            assert session.execute(select(TriageDecision)).scalars().all().__len__() == 1
            assert session.execute(select(AssessmentSubmission)).scalars().all().__len__() == 1
            assert session.execute(select(Event)).scalars().all().__len__() == 7
    finally:
        eng.dispose()


def test_workspace_service_error_translation_and_submitted_attempt_protection(
    tmp_path: Path,
) -> None:
    eng, factory, repo = _make_repo(tmp_path)
    try:
        with factory() as session:
            att = Attempt(assessment_version="1.0.0")
            session.add(att)
            session.commit()
            attempt_id = att.id

        service = WorkspaceService(repo)

        # Validation errors rejected before hitting repository
        with pytest.raises(WorkspaceValidationError):
            service.open_evidence(attempt_id, expected_revision=0, evidence_id="E1")
        with pytest.raises(WorkspaceValidationError):
            service.create_inbox_reply(
                attempt_id,
                expected_revision=1,
                thread_id="dpo_legal",
                reply_text="   ",
            )
        with pytest.raises(WorkspaceValidationError):
            service.save_submission_draft(
                attempt_id,
                expected_revision=1,
                payload={"timeline_note": "Incomplete draft"},
            )

        # Missing attempt
        with pytest.raises(WorkspaceAttemptNotFoundError):
            service.open_evidence(uuid.uuid4(), expected_revision=1, evidence_id="E1")

        # Stale revision conflict
        service.open_evidence(attempt_id, expected_revision=1, evidence_id="E1")
        with pytest.raises(WorkspaceRevisionConflictError) as exc_info:
            service.set_evidence_flag(
                attempt_id,
                expected_revision=1,
                evidence_id="E1",
                flag_status="flagged_critical",
            )
        assert exc_info.value.current_revision == 2

        # Missing seeded inbox thread
        with pytest.raises(WorkspaceConsistencyError):
            service.create_inbox_reply(
                attempt_id,
                expected_revision=2,
                thread_id="dpo_legal",
                reply_text="Valid text",
            )

        # Submitted attempt cannot be modified
        with factory() as session:
            att = session.get(Attempt, attempt_id)
            assert att is not None
            att.submitted_at = datetime.now(timezone.utc)
            att.status = "submitted"
            session.commit()

        with pytest.raises(WorkspaceAlreadySubmittedError):
            service.set_evidence_flag(
                attempt_id,
                expected_revision=2,
                evidence_id="E1",
                flag_status="flagged_critical",
            )
    finally:
        eng.dispose()


def test_workspace_service_has_no_direct_orm_writes_or_fastapi_coupling() -> None:
    import ast

    source = inspect.getsource(ws_mod)
    tree = ast.parse(source)
    imported_modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            imported_modules.append(node.module)

    assert not any(mod == "fastapi" or mod.startswith("fastapi.") for mod in imported_modules)
    assert "write_transaction" not in source
    assert "read_transaction" not in source
    assert "session.add" not in source
    assert "session.commit" not in source

    for method_name in ("open_evidence", "set_evidence_flag", "create_inbox_reply"):
        sig = inspect.signature(getattr(WorkspaceService, method_name))
        for forbidden in ("opened_at", "changed_at", "submitted_at"):
            assert forbidden not in sig.parameters
