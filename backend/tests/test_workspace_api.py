"""API tests for the seven workspace endpoints and WorkspaceService delegation."""

import ast
from datetime import datetime, timedelta, timezone
import inspect
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.api.routes import workspace as workspace_route_mod
from app.dependencies import get_session_factory, get_workspace_service
from app.main import create_app
from app.models import Attempt, Event, EvidenceItem, InboxReply, InboxThread
from app.repositories import WorkspaceMutationResult


def _seed_attempt(db_session: Session, *, with_thread: bool = True) -> uuid.UUID:
    attempt = Attempt(assessment_version="1.0.0")
    db_session.add(attempt)
    db_session.flush()
    if with_thread:
        db_session.add(
            InboxThread(
                attempt_id=attempt.id,
                thread_id="dpo_legal",
                stakeholder_role="DPO & Legal",
                subject="INC-2026-0142",
                status="unread",
            )
        )
    db_session.commit()
    return attempt.id


def test_all_seven_workspace_routes_succeed_and_advance_revision(
    client: TestClient,
    db_session: Session,
) -> None:
    attempt_id = _seed_attempt(db_session)
    base = f"/api/attempts/{attempt_id}/workspace"

    # 1. Open evidence (rev 1 -> 2)
    r1 = client.post(f"{base}/evidence/E1/open", json={"expected_revision": 1})
    assert r1.status_code == 200
    assert r1.json()["revision"] == 2
    assert r1.json()["evidence_id"] == "E1"
    assert r1.json()["opened_at"] is not None

    # 2. Set evidence flag (rev 2 -> 3)
    r2 = client.put(
        f"{base}/evidence/E1/flag",
        json={"expected_revision": 2, "flag_status": "flagged_critical"},
    )
    assert r2.status_code == 200
    assert r2.json()["revision"] == 3
    assert r2.json()["flag_status"] == "flagged_critical"

    # 3. Update evidence notes (rev 3 -> 4)
    r3 = client.put(
        f"{base}/evidence/E1/notes",
        json={"expected_revision": 3, "notes": "Public bucket policy at 08:31 UTC."},
    )
    assert r3.status_code == 200
    assert r3.json()["revision"] == 4
    assert r3.json()["notes"] == "Public bucket policy at 08:31 UTC."

    # 4. Upsert triage decision (rev 4 -> 5)
    r4 = client.put(
        f"{base}/triage/F1",
        json={
            "expected_revision": 4,
            "classification": "True Positive",
            "severity": "Critical",
            "notes": "Confirmed unauthenticated exposure.",
        },
    )
    assert r4.status_code == 200
    assert r4.json()["revision"] == 5
    assert r4.json()["finding_id"] == "F1"
    assert r4.json()["severity"] == "Critical"

    # 5. Update inbox thread status (rev 5 -> 6)
    r5 = client.patch(
        f"{base}/inbox/dpo_legal/status",
        json={"expected_revision": 5, "status": "open"},
    )
    assert r5.status_code == 200
    assert r5.json()["revision"] == 6
    assert r5.json()["status"] == "open"

    # 6. Create inbox reply (rev 6 -> 7)
    r6 = client.post(
        f"{base}/inbox/dpo_legal/replies",
        json={"expected_revision": 6, "reply_text": "Briefing DPO on acme-kyc-prod."},
    )
    assert r6.status_code == 201
    assert r6.json()["revision"] == 7
    assert r6.json()["thread_id"] == "dpo_legal"
    assert r6.json()["reply_id"] is not None

    # 7. Save submission draft (rev 7 -> 8)
    r7 = client.put(
        f"{base}/submission",
        json={
            "expected_revision": 7,
            "submission": {
                "correlated_evidence_ids": ["E1", "E3"],
                "timeline_note": "08:31Z PutBucketPolicy enabled 08:47Z downloads.",
                "fact_vs_assumption": {"FVA-1": "fact", "FVA-2": "assumption", "FVA-3": "assumption"},
                "data_sensitivity": "Restricted / KYC-PII",
                "regulatory_policy_ids": ["GDPR_ART_33", "SOC2_CC6_1", "INTERNAL_IR_POLICY"],
                "notification_decision": "escalate_dpo_assess_72h",
                "containment_actions": ["restrict_public_bucket_access", "preserve_logs_and_evidence"],
                "containment_order": ["restrict_public_bucket_access", "preserve_logs_and_evidence"],
                "containment_rationale": "Stop public exposure while preserving logs.",
            },
        },
    )
    assert r7.status_code == 200
    assert r7.json()["revision"] == 8
    assert r7.json()["data_sensitivity"] == "Restricted / KYC-PII"


def test_workspace_routes_validation_and_error_mappings(
    client: TestClient,
    db_session: Session,
) -> None:
    attempt_id = _seed_attempt(db_session, with_thread=False)
    base = f"/api/attempts/{attempt_id}/workspace"

    # Missing expected_revision -> 422
    assert client.post(f"{base}/evidence/E1/open", json={}).status_code == 422
    # Invalid UUID -> 422
    assert (
        client.post(
            "/api/attempts/not-a-uuid/workspace/evidence/E1/open",
            json={"expected_revision": 1},
        ).status_code
        == 422
    )
    # Invalid evidence ID or extra body field -> 422
    assert (
        client.post(
            f"{base}/evidence/E99/open",
            json={"expected_revision": 1},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"{base}/evidence/E1/open",
            json={"expected_revision": 1, "extra_field": True},
        ).status_code
        == 422
    )

    # Whitespace-only reply_text hits WorkspaceValidationError -> 400
    r_bad_reply = client.post(
        f"{base}/inbox/dpo_legal/replies",
        json={"expected_revision": 1, "reply_text": "   "},
    )
    assert r_bad_reply.status_code == 400
    assert r_bad_reply.json()["code"] == "invalid_request"

    # Unknown attempt -> 404
    r_not_found = client.post(
        f"/api/attempts/{uuid.uuid4()}/workspace/evidence/E1/open",
        json={"expected_revision": 1},
    )
    assert r_not_found.status_code == 404
    assert r_not_found.json()["code"] == "attempt_not_found"

    # Missing seeded InboxThread -> 404 workspace_resource_not_found
    r_missing_thread = client.patch(
        f"{base}/inbox/dpo_legal/status",
        json={"expected_revision": 1, "status": "open"},
    )
    assert r_missing_thread.status_code == 404
    assert r_missing_thread.json()["code"] == "workspace_resource_not_found"

    # Stale expected_revision -> 409 revision_conflict
    assert client.post(f"{base}/evidence/E1/open", json={"expected_revision": 1}).status_code == 200
    r_conflict = client.put(
        f"{base}/evidence/E1/flag",
        json={"expected_revision": 1, "flag_status": "flagged_critical"},
    )
    assert r_conflict.status_code == 409
    assert r_conflict.json()["code"] == "revision_conflict"
    assert r_conflict.json()["details"]["current_revision"] == 2

    # Submitted attempt mutation -> 409 attempt_already_submitted
    att = db_session.get(Attempt, attempt_id)
    assert att is not None
    att.submitted_at = datetime.now(timezone.utc)
    att.status = "submitted"
    db_session.commit()

    r_submitted = client.put(
        f"{base}/evidence/E1/flag",
        json={"expected_revision": 2, "flag_status": "marked_noise"},
    )
    assert r_submitted.status_code == 409
    assert r_submitted.json()["code"] == "attempt_already_submitted"


def test_workspace_routes_delegate_strictly_to_workspace_service(db_engine: Engine) -> None:
    source = inspect.getsource(workspace_route_mod)
    tree = ast.parse(source)
    imported_modules: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported_modules.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            imported_modules.append(node.module)

    assert not any(mod.startswith("sqlalchemy") or mod.startswith("app.models") for mod in imported_modules)

    class _FakeItem:
        evidence_id = "E1"
        opened_at = datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc)
        flag_status = "unreviewed"
        notes = None
        updated_at = datetime(2026, 11, 18, 9, 15, tzinfo=timezone.utc)

    class _SpyWorkspaceService:
        def __init__(self) -> None:
            self.calls: list[tuple[uuid.UUID, int, str]] = []

        def open_evidence(self, attempt_id: uuid.UUID, *, expected_revision: int, evidence_id: str):
            self.calls.append((attempt_id, expected_revision, evidence_id))
            return WorkspaceMutationResult(attempt_id=attempt_id, revision=expected_revision + 1, record=_FakeItem())

    spy = _SpyWorkspaceService()
    testing_session_local = sessionmaker(
        bind=db_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
        class_=Session,
    )
    app = create_app(session_factory=testing_session_local)
    app.dependency_overrides[get_session_factory] = lambda: testing_session_local
    app.dependency_overrides[get_workspace_service] = lambda: spy
    att_id = uuid.uuid4()
    with TestClient(app) as tc:
        resp = tc.post(
            f"/api/attempts/{att_id}/workspace/evidence/E1/open",
            json={"expected_revision": 4},
        )
    app.dependency_overrides.clear()

    assert resp.status_code == 200
    assert resp.json()["revision"] == 5
    assert spy.calls == [(att_id, 4, "E1")]


def test_server_authoritative_timestamps_reject_client_overrides_and_prevent_ties_via_http(
    client: TestClient,
    db_session: Session,
    monkeypatch,
) -> None:
    from app.repositories import attempt_repository as repo_mod

    attempt_id = _seed_attempt(db_session)
    base = f"/api/attempts/{attempt_id}/workspace"

    # Explicit null, past, and future client timestamps must fail with 422 without mutating revision/DB
    for bad_ts in (None, "2020-01-01T00:00:00Z", "2099-01-01T00:00:00Z"):
        r_bad_open = client.post(
            f"{base}/evidence/E1/open",
            json={"expected_revision": 1, "opened_at": bad_ts},
        )
        assert r_bad_open.status_code == 422

        r_bad_reply = client.post(
            f"{base}/inbox/dpo_legal/replies",
            json={
                "expected_revision": 1,
                "reply_text": "Attempted override",
                "submitted_at": bad_ts,
            },
        )
        assert r_bad_reply.status_code == 422

    db_session.rollback()
    db_session.expire_all()
    assert db_session.get(Attempt, attempt_id).revision == 1  # type: ignore[union-attr]
    assert db_session.execute(select(EvidenceItem)).scalars().all() == []
    assert db_session.execute(select(InboxReply)).scalars().all() == []
    assert db_session.execute(select(Event)).scalars().all() == []
    db_session.rollback()

    # Freeze clock to verify API routes advance monotonically and match events
    frozen_now = datetime(2026, 11, 18, 10, 0, 0, tzinfo=timezone.utc)
    monkeypatch.setattr(repo_mod, "utcnow", lambda: frozen_now)

    r_open_1 = client.post(f"{base}/evidence/E1/open", json={"expected_revision": 1})
    assert r_open_1.status_code == 200
    assert datetime.fromisoformat(r_open_1.json()["opened_at"]) == frozen_now

    # Repeat open preserves original opened_at while recording a later evidence_opened event
    r_open_2 = client.post(f"{base}/evidence/E1/open", json={"expected_revision": 2})
    assert r_open_2.status_code == 200
    assert r_open_2.json()["revision"] == 3
    assert datetime.fromisoformat(r_open_2.json()["opened_at"]) == frozen_now

    # Multiple inbox replies advance monotonically and match event created_at
    r_rep_1 = client.post(
        f"{base}/inbox/dpo_legal/replies",
        json={"expected_revision": 3, "reply_text": "First server-timed reply."},
    )
    assert r_rep_1.status_code == 201
    r_rep_2 = client.post(
        f"{base}/inbox/dpo_legal/replies",
        json={"expected_revision": 4, "reply_text": "Second server-timed reply."},
    )
    assert r_rep_2.status_code == 201
    t_rep_1 = datetime.fromisoformat(r_rep_1.json()["submitted_at"])
    t_rep_2 = datetime.fromisoformat(r_rep_2.json()["submitted_at"])
    assert t_rep_1 == frozen_now
    assert t_rep_2 == frozen_now + timedelta(microseconds=1)

    db_session.rollback()
    db_session.expire_all()
    open_events = db_session.execute(
        select(Event)
        .where(
            Event.attempt_id == attempt_id,
            Event.entity_id == "E1",
            Event.event_type == "evidence_opened",
        )
        .order_by(Event.created_at)
    ).scalars().all()
    assert [ev.created_at.replace(tzinfo=timezone.utc) for ev in open_events] == [
        frozen_now,
        frozen_now + timedelta(microseconds=1),
    ]
    reply_events = db_session.execute(
        select(Event)
        .where(
            Event.attempt_id == attempt_id,
            Event.entity_id == "dpo_legal",
            Event.event_type == "inbox_reply_submitted",
        )
        .order_by(Event.created_at)
    ).scalars().all()
    assert [ev.created_at.replace(tzinfo=timezone.utc) for ev in reply_events] == [
        t_rep_1,
        t_rep_2,
    ]

    # Submitted attempts reject both open_evidence and create_inbox_reply with 409
    att = db_session.get(Attempt, attempt_id)
    assert att is not None
    att.submitted_at = datetime.now(timezone.utc)
    att.status = "submitted"
    db_session.commit()

    r_sub_open = client.post(f"{base}/evidence/E2/open", json={"expected_revision": 5})
    assert r_sub_open.status_code == 409
    assert r_sub_open.json()["code"] == "attempt_already_submitted"

    r_sub_reply = client.post(
        f"{base}/inbox/dpo_legal/replies",
        json={"expected_revision": 5, "reply_text": "Too late"},
    )
    assert r_sub_reply.status_code == 409
    assert r_sub_reply.json()["code"] == "attempt_already_submitted"
