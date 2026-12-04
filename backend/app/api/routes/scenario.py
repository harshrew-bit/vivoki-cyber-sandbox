"""Candidate-safe static scenario, evidence, and inbox prompt read route."""

from fastapi import APIRouter, status

from app.schemas.scenario import CandidateScenarioResponse
from app.services.candidate_content_loader import get_candidate_scenario_bundle

router = APIRouter(
    prefix="/api",
    tags=["scenario"],
)


@router.get(
    "/scenario",
    response_model=CandidateScenarioResponse,
    status_code=status.HTTP_200_OK,
)
def get_scenario() -> CandidateScenarioResponse:
    """Serve candidate-safe scenario, evidence Markdown, and inbox messages."""
    return get_candidate_scenario_bundle()
