"""Thin workspace API routes delegating all mutations to WorkspaceService."""

from datetime import datetime, timezone
import uuid

from fastapi import APIRouter, Depends, status

from app.dependencies import get_workspace_service
from app.schemas.workspace import (
    CreateInboxReplyRequest,
    EvidenceMutationResponse,
    InboxReplyMutationResponse,
    InboxThreadMutationResponse,
    OpenEvidenceRequest,
    SaveSubmissionDraftRequest,
    SetEvidenceFlagRequest,
    SubmissionDraftMutationResponse,
    TriageMutationResponse,
    UpdateEvidenceNotesRequest,
    UpdateInboxThreadStatusRequest,
    UpsertTriageDecisionRequest,
)
from app.services.scoring.contracts import EvidenceId, FindingId, ThreadId
from app.services.workspace_service import WorkspaceService

router = APIRouter(
    prefix="/api/attempts/{attempt_id}/workspace",
    tags=["workspace"],
)


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None or dt.utcoffset() is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _optional_utc(dt: datetime | None) -> datetime | None:
    return _utc(dt) if dt is not None else None


@router.post(
    "/evidence/{evidence_id}/open",
    response_model=EvidenceMutationResponse,
    status_code=status.HTTP_200_OK,
)
def open_evidence(
    attempt_id: uuid.UUID,
    evidence_id: EvidenceId,
    body: OpenEvidenceRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> EvidenceMutationResponse:
    """Record opening an evidence artifact and return updated revision/state."""
    result = service.open_evidence(
        attempt_id,
        expected_revision=body.expected_revision,
        evidence_id=evidence_id,
        opened_at=body.opened_at,
    )
    item = result.record
    return EvidenceMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        evidence_id=item.evidence_id,  # type: ignore[arg-type]
        opened_at=_optional_utc(item.opened_at),
        flag_status=item.flag_status,  # type: ignore[arg-type]
        notes=item.notes,
        updated_at=_utc(item.updated_at),
    )


@router.put(
    "/evidence/{evidence_id}/flag",
    response_model=EvidenceMutationResponse,
    status_code=status.HTTP_200_OK,
)
def set_evidence_flag(
    attempt_id: uuid.UUID,
    evidence_id: EvidenceId,
    body: SetEvidenceFlagRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> EvidenceMutationResponse:
    """Update an evidence artifact's flag status and return updated revision/state."""
    result = service.set_evidence_flag(
        attempt_id,
        expected_revision=body.expected_revision,
        evidence_id=evidence_id,
        flag_status=body.flag_status,
    )
    item = result.record
    return EvidenceMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        evidence_id=item.evidence_id,  # type: ignore[arg-type]
        opened_at=_optional_utc(item.opened_at),
        flag_status=item.flag_status,  # type: ignore[arg-type]
        notes=item.notes,
        updated_at=_utc(item.updated_at),
    )


@router.put(
    "/evidence/{evidence_id}/notes",
    response_model=EvidenceMutationResponse,
    status_code=status.HTTP_200_OK,
)
def update_evidence_notes(
    attempt_id: uuid.UUID,
    evidence_id: EvidenceId,
    body: UpdateEvidenceNotesRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> EvidenceMutationResponse:
    """Update analyst notes on an evidence artifact and return updated revision/state."""
    result = service.update_evidence_notes(
        attempt_id,
        expected_revision=body.expected_revision,
        evidence_id=evidence_id,
        notes=body.notes,
    )
    item = result.record
    return EvidenceMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        evidence_id=item.evidence_id,  # type: ignore[arg-type]
        opened_at=_optional_utc(item.opened_at),
        flag_status=item.flag_status,  # type: ignore[arg-type]
        notes=item.notes,
        updated_at=_utc(item.updated_at),
    )


@router.put(
    "/triage/{finding_id}",
    response_model=TriageMutationResponse,
    status_code=status.HTTP_200_OK,
)
def upsert_triage_decision(
    attempt_id: uuid.UUID,
    finding_id: FindingId,
    body: UpsertTriageDecisionRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> TriageMutationResponse:
    """Create or update a finding triage decision and return updated revision/state."""
    result = service.upsert_triage_decision(
        attempt_id,
        expected_revision=body.expected_revision,
        finding_id=finding_id,
        classification=body.classification,
        severity=body.severity,
        notes=body.notes,
    )
    decision = result.record
    return TriageMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        finding_id=decision.finding_id,  # type: ignore[arg-type]
        classification=decision.classification,  # type: ignore[arg-type]
        severity=decision.severity,  # type: ignore[arg-type]
        notes=decision.notes,
        updated_at=_utc(decision.updated_at),
    )


@router.post(
    "/inbox/{thread_id}/replies",
    response_model=InboxReplyMutationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_inbox_reply(
    attempt_id: uuid.UUID,
    thread_id: ThreadId,
    body: CreateInboxReplyRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> InboxReplyMutationResponse:
    """Append a candidate reply to a stakeholder thread and return updated revision."""
    result = service.create_inbox_reply(
        attempt_id,
        expected_revision=body.expected_revision,
        thread_id=thread_id,
        reply_text=body.reply_text,
        submitted_at=body.submitted_at,
    )
    reply = result.record
    return InboxReplyMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        reply_id=reply.id,
        thread_id=thread_id,
        reply_text=reply.reply_text,
        submitted_at=_utc(reply.submitted_at),
    )


@router.patch(
    "/inbox/{thread_id}/status",
    response_model=InboxThreadMutationResponse,
    status_code=status.HTTP_200_OK,
)
def update_inbox_thread_status(
    attempt_id: uuid.UUID,
    thread_id: ThreadId,
    body: UpdateInboxThreadStatusRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> InboxThreadMutationResponse:
    """Update a stakeholder thread's UI status and return updated revision."""
    result = service.update_inbox_thread_status(
        attempt_id,
        expected_revision=body.expected_revision,
        thread_id=thread_id,
        status=body.status,
    )
    thread = result.record
    return InboxThreadMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        thread_id=thread.thread_id,  # type: ignore[arg-type]
        status=thread.status,  # type: ignore[arg-type]
    )


@router.put(
    "/submission",
    response_model=SubmissionDraftMutationResponse,
    status_code=status.HTTP_200_OK,
)
def save_submission_draft(
    attempt_id: uuid.UUID,
    body: SaveSubmissionDraftRequest,
    service: WorkspaceService = Depends(get_workspace_service),
) -> SubmissionDraftMutationResponse:
    """Save a complete 9-field submission draft replacement and return updated revision."""
    result = service.save_submission_draft(
        attempt_id,
        expected_revision=body.expected_revision,
        payload=body.submission,
    )
    sub = result.record
    return SubmissionDraftMutationResponse(
        attempt_id=result.attempt_id,
        revision=result.revision,
        correlated_evidence_ids=list(sub.correlated_evidence_ids),  # type: ignore[arg-type]
        timeline_note=sub.timeline_note,
        fact_vs_assumption=dict(sub.fact_vs_assumption),  # type: ignore[arg-type]
        data_sensitivity=sub.data_sensitivity,
        regulatory_policy_ids=list(sub.regulatory_policy_ids),  # type: ignore[arg-type]
        notification_decision=sub.notification_decision,
        containment_actions=list(sub.containment_actions),  # type: ignore[arg-type]
        containment_order=list(sub.containment_order),  # type: ignore[arg-type]
        containment_rationale=sub.containment_rationale,
        updated_at=_utc(sub.updated_at),
    )
