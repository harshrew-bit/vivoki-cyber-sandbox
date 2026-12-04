"""Shared deterministic utilities for CloudVault scoring evaluators.

All functions in this module are pure, deterministic, and independent of
database sessions, ORM models, and HTTP request/response objects.
"""

from collections.abc import Iterable, Sequence
from datetime import datetime, timezone
import re

_CLAUSE_SPLIT_RE = re.compile(
    r"(?:[.!?\n;]+"
    r"|,\s*(?:and|so|while|or)\s+"
    r"|,?\s*\b(?:however|nevertheless|nonetheless|but|although|though|whereas|yet|meanwhile|regardless)\b\s*,?"
    r"|,?\s*\binstead\b(?!\s+of)\s*,?"
    r"|:\s+"
    r"|\s+[-—–]{1,2}\s+)"
)

_QUOTED_SPAN_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r'"[^"]*"'),
    re.compile(r"“[^”]*”"),
    re.compile(r"(?<!\w)'[^']*'(?!\w)"),
    re.compile(r"(?<!\w)‘[^’]*’(?!\w)"),
)

# Structural deterministic negation/rejection bridges anchored at the exact start
# of a prohibited phrase match within the same sub-clause.
_STRUCTURAL_REJECTION_BRIDGES: tuple[re.Pattern[str], ...] = (
    # Epistemic/reporting negation directly governing a claim:
    # e.g. "we cannot say that ", "must not claim ", "refuse to agree that "
    re.compile(
        r"\b(?:"
        r"cannot|can't|will\s+not|won't|would\s+not|wouldn't|do\s+not|don't|"
        r"must\s+not|mustn't|should\s+not|shouldn't|never|"
        r"refuse(?:\s+to)?|decline(?:\s+to)?|prohibit(?:s|ed)?|forbid(?:s|den)?|avoid"
        r")\s+"
        r"(?:ever\s+|also\s+|simply\s+|just\s+)?"
        r"(?:say(?:ing)?|claim(?:ing)?|state|stating|assert(?:ing)?|assume|assuming|"
        r"promise|promising|agree(?:\s+to)?|confirm(?:ing)?|suggest(?:ing)?|imply|implying|"
        r"believe|believing|tell\s+\w+|pretend(?:ing)?)"
        r"(?:\s+or\s+(?:say|claim|state|assert|assume|imply|confirm|agree))?"
        r"\s*(?:that\s+)?$"
    ),
    # Impersonal falsity/prohibition framing directly governing a claim:
    # e.g. "it is false to claim that ", "incorrect to say ", "not true that "
    re.compile(
        r"\b(?:"
        r"false|incorrect|wrong|untrue|inaccurate|misleading|unsupported|"
        r"impossible|prohibited|forbidden|unable|not\s+true|not\s+accurate|not\s+possible"
        r")\s+"
        r"(?:to\s+(?:say|claim|state|assert|assume|promise|guarantee|confirm|agree)\s+)?"
        r"(?:that\s+)?$"
    ),
    # Direct rejection of a noun-headed claim/suggestion:
    # e.g. "reject the claim that ", "deny any assertion that "
    re.compile(
        r"\b(?:reject|refuse|deny|dispute|avoid|without)\s+"
        r"(?:any\s+|the\s+)?(?:claim|assertion|assumption|idea|suggestion|statement|saying|claiming)\s+"
        r"(?:that\s+)?$"
    ),
    # Direct auxiliary/prepositional negation immediately before a prohibited verb phrase:
    # e.g. "we do not guarantee...", "refuse to delete...", "rather than delete..."
    re.compile(
        r"\b(?:"
        r"cannot|can't|will\s+not|won't|would\s+not|wouldn't|do\s+not|don't|"
        r"must\s+not|mustn't|should\s+not|shouldn't|never|not\s+to|not|"
        r"refuse\s+to|decline\s+to|avoid|instead\s+of|rather\s+than|"
        r"prohibited\s+from|forbidden\s+(?:to|from)"
        r")\s+(?:ever\s+|just\s+|simply\s+)?$"
    ),
)


def deduplicate_preserving_order(items: Iterable[str]) -> tuple[str, ...]:
    """Return unique strings in first-seen order."""
    return tuple(dict.fromkeys(items))


def clamp_score(raw_score: float, *, floor: float = 0.0, ceiling: float) -> float:
    """Bound raw_score within [floor, ceiling]."""
    if ceiling < floor:
        raise ValueError(f"ceiling ({ceiling}) must be >= floor ({floor})")
    return float(max(floor, min(ceiling, raw_score)))


def to_utc(dt: datetime) -> datetime:
    """Normalize a timezone-aware datetime to UTC."""
    if dt.tzinfo is None or dt.utcoffset() is None:
        raise ValueError("Timestamp must be timezone-aware.")
    return dt.astimezone(timezone.utc)


def normalize_text(text: str | None) -> str:
    """Normalize text to lowercased string with consistent LF line endings."""
    if not text:
        return ""
    return text.replace("\r\n", "\n").replace("\r", "\n").lower().strip()


def matches_any_marker(text: str, markers: Sequence[str]) -> bool:
    """Return True if at least one normalized marker substring appears in text."""
    normalized = normalize_text(text)
    if not normalized:
        return False
    return any(marker.lower() in normalized for marker in markers)


def find_matched_groups(
    text: str,
    required_groups: Sequence[Sequence[str]],
) -> tuple[bool, tuple[int, ...]]:
    """Return whether all required concept groups matched and the matched group indices."""
    normalized = normalize_text(text)
    if not normalized:
        return False, ()
    matched_indices: list[int] = []
    for idx, group in enumerate(required_groups):
        if any(term.lower() in normalized for term in group):
            matched_indices.append(idx)
    return len(matched_indices) == len(required_groups), tuple(matched_indices)


def matches_required_groups(
    text: str,
    required_groups: Sequence[Sequence[str]],
) -> bool:
    """Return True if every concept group has at least one matching term in text."""
    all_matched, _ = find_matched_groups(text, required_groups)
    return all_matched


def find_quoted_spans(text: str) -> tuple[tuple[int, int], ...]:
    """Identify character ranges for quoted substrings while ignoring apostrophes."""
    spans: list[tuple[int, int]] = []
    for pattern in _QUOTED_SPAN_PATTERNS:
        for match in pattern.finditer(text):
            spans.append((match.start(), match.end()))
    spans.sort()
    return tuple(spans)


def _mask_quoted_spans(normalized_text: str) -> tuple[str, tuple[str, ...]]:
    """Replace quoted spans with spaces while returning the extracted quoted texts."""
    spans = find_quoted_spans(normalized_text)
    if not spans:
        return normalized_text, ()

    chars = list(normalized_text)
    extracted: list[str] = []
    for start, end in spans:
        extracted.append(normalized_text[start:end])
        for idx in range(start, end):
            chars[idx] = " "
    return "".join(chars), tuple(extracted)


def split_clauses(text: str) -> tuple[str, ...]:
    """Split normalized text into fine-grained sub-clauses."""
    normalized = normalize_text(text)
    if not normalized:
        return ()
    return tuple(part.strip() for part in _CLAUSE_SPLIT_RE.split(normalized) if part.strip())


def _is_structurally_negated(clause: str, match_start: int) -> bool:
    """Check whether a rejection cue structurally connects right up to match_start."""
    prefix = clause[:match_start]
    return any(bridge.search(prefix) is not None for bridge in _STRUCTURAL_REJECTION_BRIDGES)


def count_unexempted_prohibited_matches(
    text: str,
    prohibited_patterns: Sequence[str],
) -> tuple[int, tuple[str, ...], tuple[str, ...]]:
    """Evaluate prohibited regex patterns with quote masking and structural negation.

    This is a deterministic heuristic evaluator (clause splitting, quote-span
    masking, and anchored structural rejection bridges)—not general
    natural-language understanding. Each pattern is counted at most once across
    all clauses.

    Returns:
        Tuple of ``(violation_count, matched_patterns, exempted_patterns)``.
    """
    normalized = normalize_text(text)
    if not normalized:
        return 0, (), ()

    unquoted_text, quoted_segments = _mask_quoted_spans(normalized)
    clauses = split_clauses(unquoted_text)

    matched: list[str] = []
    exempted: list[str] = []

    for pattern in prohibited_patterns:
        compiled = re.compile(pattern)
        found_violation = False
        found_exempted = any(compiled.search(q) is not None for q in quoted_segments)

        for clause in clauses:
            for match in compiled.finditer(clause):
                if _is_structurally_negated(clause, match.start()):
                    found_exempted = True
                    continue
                found_violation = True
                break
            if found_violation:
                break

        if found_violation:
            matched.append(pattern)
        elif found_exempted:
            exempted.append(pattern)

    return len(matched), tuple(matched), tuple(exempted)
