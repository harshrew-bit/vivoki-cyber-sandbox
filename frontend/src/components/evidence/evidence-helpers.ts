import type {
  CandidateEvidenceItemSchema,
  EvidenceFlagStatus,
  EvidenceId,
  HydratedEvidenceItemSchema,
} from "@/lib/api/types";

export type EvidenceFilterMode =
  | "all"
  | "unopened"
  | "flagged_critical"
  | "marked_noise";

export interface ResolvedEvidenceState {
  openedAt: string | null;
  flagStatus: EvidenceFlagStatus;
  notes: string | null;
  updatedAt: string | null;
}

export const FLAG_DISPLAY_LABELS: Record<EvidenceFlagStatus, string> = {
  unreviewed: "Unreviewed",
  flagged_critical: "Flagged Critical",
  marked_noise: "Marked Noise",
};

export const FLAG_ACTION_LABELS: Record<EvidenceFlagStatus, string> = {
  unreviewed: "Unreviewed",
  flagged_critical: "Flag as Critical",
  marked_noise: "Mark as Noise",
};

export function buildHydratedEvidenceMap(
  items: HydratedEvidenceItemSchema[],
): Map<EvidenceId, HydratedEvidenceItemSchema> {
  const map = new Map<EvidenceId, HydratedEvidenceItemSchema>();
  for (const item of items) {
    map.set(item.evidence_id, item);
  }
  return map;
}

export function resolveEvidenceState(
  evidenceId: EvidenceId,
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>,
): ResolvedEvidenceState {
  const record = hydratedMap.get(evidenceId);
  if (!record) {
    return {
      openedAt: null,
      flagStatus: "unreviewed",
      notes: null,
      updatedAt: null,
    };
  }
  return {
    openedAt: record.opened_at,
    flagStatus: record.flag_status,
    notes: record.notes,
    updatedAt: record.updated_at,
  };
}

export function filterEvidenceCatalogue(
  evidence: CandidateEvidenceItemSchema[],
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>,
  filter: EvidenceFilterMode,
): CandidateEvidenceItemSchema[] {
  if (filter === "all") {
    return evidence;
  }
  return evidence.filter((item) => {
    const state = resolveEvidenceState(item.id, hydratedMap);
    switch (filter) {
      case "unopened":
        return state.openedAt === null;
      case "flagged_critical":
        return state.flagStatus === "flagged_critical";
      case "marked_noise":
        return state.flagStatus === "marked_noise";
    }
  });
}

export function countEvidenceFilters(
  evidence: CandidateEvidenceItemSchema[],
  hydratedMap: Map<EvidenceId, HydratedEvidenceItemSchema>,
): Record<EvidenceFilterMode, number> {
  let unopened = 0;
  let flaggedCritical = 0;
  let markedNoise = 0;

  for (const item of evidence) {
    const state = resolveEvidenceState(item.id, hydratedMap);
    if (state.openedAt === null) {
      unopened += 1;
    }
    if (state.flagStatus === "flagged_critical") {
      flaggedCritical += 1;
    } else if (state.flagStatus === "marked_noise") {
      markedNoise += 1;
    }
  }

  return {
    all: evidence.length,
    unopened,
    flagged_critical: flaggedCritical,
    marked_noise: markedNoise,
  };
}

function parseNumericEvidenceOrder(id: EvidenceId): number {
  const numeric = Number.parseInt(id.slice(1), 10);
  return Number.isNaN(numeric) ? 999 : numeric;
}

export function sortEvidenceChronologically(
  evidence: CandidateEvidenceItemSchema[],
): CandidateEvidenceItemSchema[] {
  return [...evidence].sort((a, b) => {
    const timeA = Date.parse(a.timestamp_utc);
    const timeB = Date.parse(b.timestamp_utc);
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
      return timeA - timeB;
    }
    if (a.timestamp_utc !== b.timestamp_utc) {
      return a.timestamp_utc.localeCompare(b.timestamp_utc);
    }
    return parseNumericEvidenceOrder(a.id) - parseNumericEvidenceOrder(b.id);
  });
}

export function formatUtcTimestamp(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return `${isoTimestamp} (UTC)`;
  }
  const iso = parsed.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}
