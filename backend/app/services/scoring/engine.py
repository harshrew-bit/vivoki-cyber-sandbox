"""Pure deterministic assessment engine orchestrating Skill 1, Skill 2, and Skill 3.

Executes strictly synchronously with zero database, FastAPI, HTTP, or LLM
provider dependencies, producing a ``DeterministicAssessmentBaseline`` that
must pass through the tone coordinator before yielding a final ``ScoringResult``.
"""

from app.services.data_loader import get_rubric
from app.services.scoring.contracts import (
    THREAD_TO_TONE_CRITERION,
    AssessmentSnapshot,
    DeterministicAssessmentBaseline,
    ThreadEligibility,
    ThreadId,
)
from app.services.scoring.skill1 import evaluate_skill_1
from app.services.scoring.skill2 import evaluate_skill_2
from app.services.scoring.skill3 import classify_thread_reply, evaluate_skill_3

_STAKEHOLDER_THREADS: tuple[ThreadId, ...] = (
    "dpo_legal",
    "client_security",
    "marketing_manager",
)


class ScoringEngineError(RuntimeError):
    """Raised when assessment invariants or evaluator orchestration fail."""


def evaluate_deterministic_assessment(
    snapshot: AssessmentSnapshot,
) -> DeterministicAssessmentBaseline:
    """Evaluate all three skills deterministically and return an immutable baseline."""
    if not isinstance(snapshot, AssessmentSnapshot):
        raise ScoringEngineError("snapshot must be a validated AssessmentSnapshot instance.")

    try:
        rubric = get_rubric()
        expected_version = str(rubric["version"])
        if snapshot.assessment_version != expected_version:
            raise ScoringEngineError(
                f"Snapshot assessment_version {snapshot.assessment_version!r} does not match "
                f"active rubric version {expected_version!r}."
            )

        s1 = evaluate_skill_1(snapshot)
        s2 = evaluate_skill_2(snapshot)
        s3 = evaluate_skill_3(snapshot)

        tone_criterion_ids = set(THREAD_TO_TONE_CRITERION.values())
        fallback_points_awarded = sum(
            item.awarded_points
            for item in s3.items
            if item.criterion_id in tone_criterion_ids
        )

        thread_eligibility: dict[ThreadId, ThreadEligibility] = {
            tid: classify_thread_reply(tid, snapshot.inbox_reply_history)[1]
            for tid in _STAKEHOLDER_THREADS
        }

        total_score = float(s1.score + s2.score + s3.score)
        return DeterministicAssessmentBaseline(
            attempt_id=snapshot.attempt_id,
            assessment_version=snapshot.assessment_version,
            skill_scores=(s1, s2, s3),
            deterministic_total_score=total_score,
            llm_points_awarded=0.0,
            fallback_points_awarded=float(fallback_points_awarded),
            thread_eligibility=thread_eligibility,
        )
    except ScoringEngineError:
        raise
    except Exception as exc:
        raise ScoringEngineError(f"Deterministic assessment evaluation failed: {exc}") from exc
