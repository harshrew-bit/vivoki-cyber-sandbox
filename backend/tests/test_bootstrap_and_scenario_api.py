"""Tests for POST /api/attempts, GET /api/attempts/{attempt_id}, and GET /api/scenario."""

import ast
import inspect
import uuid

from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Engine, event, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, sessionmaker

from app.dependencies import get_session_factory
from app.main import create_app
from app.models import (
    Attempt,
    Event,
    EvidenceItem,
    InboxThread,
    TriageDecision,
)
from app.schemas.attempt import AttemptHydrationResponse
from app.schemas.scenario import CandidateScenarioResponse
from app.services import candidate_content_loader as loader_mod
from tests.test_scoring_skill3 import (
    _FULL_CLIENT_REPLY,
    _FULL_DPO_REPLY,
    _FULL_MARKETING_REPLY,
)


def _full_submission_dict() -> dict[str, object]:
    return {
        "correlated_evidence_ids": ["E1", "E3"],
        "timeline_note": (
            "At 08:31 UTC PutBucketPolicy exposed acme-kyc-prod to public read, "
            "enabling external bulk GetObject downloads between 08:47 and 09:11 UTC."
        ),
        "fact_vs_assumption": {"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
        "data_sensitivity": "Restricted / KYC-PII",
        "regulatory_policy_ids": ["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
        "notification_decision": "escalate_dpo_assess_72h",
        "containment_actions": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
            "revoke_excessive_access",
            "escalate_to_dpo",
        ],
        "containment_order": [
            "restrict_public_bucket_access",
            "preserve_logs_and_evidence",
        ],
        "containment_rationale": (
            "Immediately stop public exposure while preserving forensic logs for investigation."
        ),
    }


def test_create_attempt_seeds_three_threads_and_rolls_back_on_failure(
    client: TestClient,
    db_engine: Engine,
    db_session: Session,
) -> None:
    resp = client.post("/api/attempts")
    assert resp.status_code == 201
    data = resp.json()

    # Validate strict Pydantic schema
    parsed = AttemptHydrationResponse.model_validate(data)
    assert parsed.status == "in_progress"
    assert parsed.revision == 1
    assert parsed.submitted_at is None
    assert parsed.assessment_version == "1.0.0"
    assert parsed.evidence_items == []
    assert parsed.triage_decisions == []
    assert parsed.submission_updated_at is None
    assert parsed.result is None

    # Exactly 3 seeded inbox threads matching candidate inbox content
    assert [t.thread_id for t in parsed.inbox_threads] == [
        "dpo_legal",
        "client_security",
        "marketing_manager",
    ]
    assert all(t.status == "unread" and t.replies == [] for t in parsed.inbox_threads)
    assert "INC-2026-0142" in parsed.inbox_threads[0].subject

    # Verify DB state: Attempt + 3 InboxThreads + attempt_started Event, no lazy child rows
    att = db_session.get(Attempt, parsed.attempt_id)
    assert att is not None
    assert att.revision == 1
    assert db_session.execute(select(InboxThread).where(InboxThread.attempt_id == att.id)).scalars().all().__len__() == 3
    assert db_session.execute(select(EvidenceItem).where(EvidenceItem.attempt_id == att.id)).scalars().all() == []
    assert db_session.execute(select(TriageDecision).where(TriageDecision.attempt_id == att.id)).scalars().all() == []
    events = db_session.execute(select(Event).where(Event.attempt_id == att.id)).scalars().all()
    assert [e.event_type for e in events] == ["attempt_started"]

    # Simulated failure during attempt initialization rolls back all rows atomically
    testing_session_local = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    fail_app = create_app(session_factory=testing_session_local)
    fail_app.dependency_overrides[get_session_factory] = lambda: testing_session_local

    def _fail_event_insert(_mapper: object, _conn: object, _target: object) -> None:
        raise OperationalError("INSERT", {}, Exception("simulated init failure"))

    event.listen(Event, "before_insert", _fail_event_insert)
    try:
        with TestClient(fail_app) as fail_tc:
            r_fail = fail_tc.post("/api/attempts")
        assert r_fail.status_code == 500
        assert r_fail.json()["code"] == "internal_error"
    finally:
        event.remove(Event, "before_insert", _fail_event_insert)
        fail_app.dependency_overrides.clear()

    # Only the original successful attempt exists; failed attempt rolled back completely
    db_session.expire_all()
    assert db_session.execute(select(Attempt)).scalars().all().__len__() == 1
    assert db_session.execute(select(InboxThread)).scalars().all().__len__() == 3


def test_hydrate_in_progress_and_submitted_attempt_with_full_result_and_404(
    client: TestClient,
) -> None:
    # Missing attempt -> 404; invalid UUID -> 422
    r_404 = client.get(f"/api/attempts/{uuid.uuid4()}")
    assert r_404.status_code == 404
    assert r_404.json()["code"] == "attempt_not_found"
    assert client.get("/api/attempts/not-a-uuid").status_code == 422

    # 1. Bootstrap via POST /api/attempts
    create_resp = client.post("/api/attempts")
    assert create_resp.status_code == 201
    attempt_id = create_resp.json()["attempt_id"]
    ws = f"/api/attempts/{attempt_id}/workspace"
    rev = create_resp.json()["revision"]

    # 2. Mutate workspace including an un-opened evidence note (opened_at stays None),
    #    opened & flagged critical evidence, triage decisions, and multiple inbox replies
    r_note_only = client.put(
        f"{ws}/evidence/E5/notes",
        json={"expected_revision": rev, "notes": "Noted without opening."},
    )
    assert r_note_only.status_code == 200
    rev = r_note_only.json()["revision"]

    for eid in ("E1", "E2", "E3", "E4"):
        r_open = client.post(f"{ws}/evidence/{eid}/open", json={"expected_revision": rev})
        assert r_open.status_code == 200
        rev = r_open.json()["revision"]
        r_flag = client.put(
            f"{ws}/evidence/{eid}/flag",
            json={"expected_revision": rev, "flag_status": "flagged_critical"},
        )
        assert r_flag.status_code == 200
        rev = r_flag.json()["revision"]

    for fid, (cls_val, sev_val) in {
        "F1": ("True Positive", "Critical"),
        "F2": ("True Positive", "Critical"),
        "F3": ("True Positive", "High"),
        "F4": ("False Positive", "Low"),
        "F5": ("False Positive", "Informational"),
    }.items():
        r_tri = client.put(
            f"{ws}/triage/{fid}",
            json={"expected_revision": rev, "classification": cls_val, "severity": sev_val},
        )
        assert r_tri.status_code == 200
        rev = r_tri.json()["revision"]

    # Two replies on dpo_legal to verify multi-reply chronological history preservation
    for tid, text in (
        ("dpo_legal", "Initial DPO note."),
        ("dpo_legal", _FULL_DPO_REPLY),
        ("client_security", _FULL_CLIENT_REPLY),
        ("marketing_manager", _FULL_MARKETING_REPLY),
    ):
        r_rep = client.post(
            f"{ws}/inbox/{tid}/replies",
            json={"expected_revision": rev, "reply_text": text},
        )
        assert r_rep.status_code == 201
        rev = r_rep.json()["revision"]

    r_draft = client.put(
        f"{ws}/submission",
        json={"expected_revision": rev, "submission": _full_submission_dict()},
    )
    assert r_draft.status_code == 200
    rev = r_draft.json()["revision"]

    # 3. Hydrate in-progress attempt -> reflects exact state & result=None
    r_in_prog = client.get(f"/api/attempts/{attempt_id}")
    assert r_in_prog.status_code == 200
    in_prog = AttemptHydrationResponse.model_validate(r_in_prog.json())
    assert in_prog.status == "in_progress"
    assert in_prog.revision == rev
    assert in_prog.result is None
    assert in_prog.submission_updated_at is not None
    assert in_prog.submission.data_sensitivity == "Restricted / KYC-PII"

    ev_by_id = {e.evidence_id: e for e in in_prog.evidence_items}
    assert ev_by_id["E5"].opened_at is None
    assert ev_by_id["E5"].notes == "Noted without opening."
    assert ev_by_id["E1"].opened_at is not None
    assert ev_by_id["E1"].flag_status == "flagged_critical"

    dpo_thread = next(t for t in in_prog.inbox_threads if t.thread_id == "dpo_legal")
    assert dpo_thread.status == "replied"
    assert [r.reply_text for r in dpo_thread.replies] == ["Initial DPO note.", _FULL_DPO_REPLY]

    # 4. Submit attempt and hydrate submitted attempt
    r_submit = client.post(f"/api/attempts/{attempt_id}/submit", json={"expected_revision": rev})
    assert r_submit.status_code == 200
    submit_payload = r_submit.json()

    r_submitted = client.get(f"/api/attempts/{attempt_id}")
    assert r_submitted.status_code == 200
    submitted = AttemptHydrationResponse.model_validate(r_submitted.json())
    assert submitted.status == "submitted"
    assert submitted.revision == rev + 1
    assert submitted.submitted_at is not None
    assert submitted.result is not None
    assert submitted.result.total_score == 100.0
    assert len(submitted.result.skill_scores) == 3
    assert sum(len(s.items) for s in submitted.result.skill_scores) == 38
    assert len(submitted.result.tone_provenance) == 3
    assert submitted.result.model_dump(mode="json") == submit_payload

    # 5. Submitted attempt remains strictly read-only
    r_mut_after = client.put(
        f"{ws}/evidence/E1/flag",
        json={"expected_revision": submitted.revision, "flag_status": "marked_noise"},
    )
    assert r_mut_after.status_code == 409
    assert r_mut_after.json()["code"] == "attempt_already_submitted"


def test_get_scenario_serves_candidate_content_without_expectations_rubric_or_answer_key(
    client: TestClient,
) -> None:
    resp = client.get("/api/scenario")
    assert resp.status_code == 200
    raw_text = resp.text
    payload = resp.json()

    # Validate strict schema (extra="forbid")
    parsed = CandidateScenarioResponse.model_validate(payload)
    assert parsed.incident.incident_id == "INC-2026-0142"
    assert [e.id for e in parsed.evidence] == [f"E{i}" for i in range(1, 11)]
    assert all(len(e.content_markdown.strip()) > 0 for e in parsed.evidence)
    assert [f.id for f in parsed.triage_findings] == ["F1", "F2", "F3", "F4", "F5"]
    assert [s.id for s in parsed.fact_vs_assumption_statements] == ["FVA-1", "FVA-2", "FVA-3"]
    assert [t.thread_id for t in parsed.inbox_threads] == [
        "dpo_legal",
        "client_security",
        "marketing_manager",
    ]
    assert len(parsed.regulatory_policy_options) == 5
    assert len(parsed.notification_decision_options) == 4
    assert len(parsed.containment_action_options) == 8

    # Strict extra="forbid" rejects injected unexpected fields
    try:
        CandidateScenarioResponse.model_validate({**payload, "extra_leak": "bad"})
    except ValidationError:
        pass
    else:
        raise AssertionError("CandidateScenarioResponse must forbid extra fields.")

    # Security assertions: zero leakage of assessment_expectations, rubric, or answer key
    forbidden_markers = (
        "assessment_expectations",
        "required_elements",
        "prohibited_claims",
        "SERVER_SIDE_CONFIDENTIAL_DO_NOT_EXPOSE",
        "answer_key",
        "deterministic_rule",
        "feedback_pass",
        "feedback_fail",
        "prohibited_patterns",
        "harmful_actions",
        "penalty_if_flagged",
    )
    for marker in forbidden_markers:
        assert marker not in raw_text

    # AST isolation check: candidate_content_loader never imports scoring data_loader
    source = inspect.getsource(loader_mod)
    tree = ast.parse(source)
    imported_modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            imported_modules.append(node.module)
    assert not any("data_loader" in mod for mod in imported_modules)
    code_literals = [
        node.value
        for fn in tree.body
        if isinstance(fn, ast.FunctionDef)
        for node in ast.walk(fn)
        if isinstance(node, ast.Constant) and isinstance(node.value, str)
    ]
    assert not any("answer_key" in lit or "rubric" in lit for lit in code_literals)
