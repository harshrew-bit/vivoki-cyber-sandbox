"""Candidate-safe static content loader for scenario, evidence artifacts, and inbox threads.

Security & Integrity Note:
    This loader is strictly isolated from ``app.services.data_loader`` and never
    loads, validates, or exposes ``rubric.json`` or ``answer_key.json``. When
    reading stakeholder inbox JSON files, only allowlisted candidate-facing
    fields are extracted into strict ``extra="forbid"`` Pydantic models,
    physically stripping ``assessment_expectations``.
"""

from functools import lru_cache
import json
from pathlib import Path
from typing import Any

from app.schemas.scenario import (
    CandidateEvidenceItemSchema,
    CandidateInboxThreadSchema,
    CandidateScenarioResponse,
)
from app.services.scoring.contracts import ThreadId

DEFAULT_CANDIDATE_DATA_DIR: Path = Path(__file__).resolve().parent.parent / "data"

_INBOX_ALLOWLIST_KEYS: tuple[str, ...] = (
    "thread_id",
    "incident_id",
    "stakeholder_name",
    "stakeholder_role",
    "stakeholder_email",
    "organization",
    "subject",
    "timestamp_utc",
    "urgency",
    "message_body",
)


def _resolve_safe_data_path(base_dir: Path, relative_path: str) -> Path:
    resolved_base = base_dir.resolve()
    target = (resolved_base / relative_path).resolve()
    if resolved_base not in target.parents:
        raise ValueError(f"Unsafe candidate data path outside data directory: {relative_path!r}")
    if not target.is_file():
        raise FileNotFoundError(f"Missing candidate content file: {relative_path!r}")
    return target


def _read_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object in {path.name}.")
    return data


@lru_cache(maxsize=1)
def _load_candidate_scenario_cached(resolved_dir: str) -> CandidateScenarioResponse:
    base_dir = Path(resolved_dir)
    scenario_raw = _read_json(_resolve_safe_data_path(base_dir, "scenario.json"))

    evidence_items: list[CandidateEvidenceItemSchema] = []
    for entry in scenario_raw["evidence_index"]:
        md_path = _resolve_safe_data_path(base_dir, str(entry["file"]))
        markdown = md_path.read_text(encoding="utf-8")
        evidence_items.append(
            CandidateEvidenceItemSchema(
                id=entry["id"],
                title=entry["title"],
                source_system=entry["source_system"],
                timestamp_utc=entry["timestamp_utc"],
                content_markdown=markdown,
            )
        )

    inbox_threads: list[CandidateInboxThreadSchema] = []
    for entry in scenario_raw["inbox_threads"]:
        inbox_raw = _read_json(_resolve_safe_data_path(base_dir, str(entry["file"])))
        # Strict allowlist: physically discard assessment_expectations and any non-candidate keys.
        filtered = {key: inbox_raw[key] for key in _INBOX_ALLOWLIST_KEYS}
        if filtered["thread_id"] != entry["id"]:
            raise ValueError(
                f"Inbox thread_id {filtered['thread_id']!r} mismatches scenario entry {entry['id']!r}."
            )
        inbox_threads.append(CandidateInboxThreadSchema(**filtered))

    return CandidateScenarioResponse(
        assessment_id=scenario_raw["assessment_id"],
        version=scenario_raw["version"],
        title=scenario_raw["title"],
        organization=scenario_raw["organization"],
        incident=scenario_raw["incident"],
        total_points=scenario_raw["total_points"],
        skills=scenario_raw["skills"],
        evidence=evidence_items,
        fact_vs_assumption_statements=scenario_raw["fact_vs_assumption_statements"],
        triage_findings=scenario_raw["triage_findings"],
        classification_options=scenario_raw["classification_options"],
        severity_options=scenario_raw["severity_options"],
        data_sensitivity_options=scenario_raw["data_sensitivity_options"],
        regulatory_policy_options=scenario_raw["regulatory_policy_options"],
        notification_decision_options=scenario_raw["notification_decision_options"],
        containment_action_options=scenario_raw["containment_action_options"],
        inbox_threads=inbox_threads,
    )


def get_candidate_scenario_bundle(data_dir: Path | None = None) -> CandidateScenarioResponse:
    """Return the validated, candidate-safe static scenario, evidence, and inbox bundle."""
    target_dir = (data_dir if data_dir is not None else DEFAULT_CANDIDATE_DATA_DIR).resolve()
    return _load_candidate_scenario_cached(str(target_dir))


def get_seed_inbox_thread_specs(
    data_dir: Path | None = None,
) -> tuple[tuple[ThreadId, str, str], ...]:
    """Return ``(thread_id, stakeholder_role, subject)`` tuples for seeding a new attempt."""
    bundle = get_candidate_scenario_bundle(data_dir=data_dir)
    return tuple(
        (thread.thread_id, thread.stakeholder_role, thread.subject)
        for thread in bundle.inbox_threads
    )


def clear_candidate_content_cache() -> None:
    """Clear the cached candidate scenario bundle (primarily for isolated tests)."""
    _load_candidate_scenario_cached.cache_clear()
