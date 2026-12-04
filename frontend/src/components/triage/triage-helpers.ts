import type {
  CandidateTriageFindingSchema,
  ContainmentActionId,
  FindingClassification,
  FindingId,
  FindingSeverity,
  HydratedTriageDecisionSchema,
} from "@/lib/api/types";

export interface ResolvedTriageDecision {
  findingId: FindingId;
  classification: FindingClassification | null;
  severity: FindingSeverity | null;
  notes: string | null;
  updatedAt: string | null;
}

export function buildHydratedTriageMap(
  decisions: HydratedTriageDecisionSchema[],
): Map<FindingId, HydratedTriageDecisionSchema> {
  const map = new Map<FindingId, HydratedTriageDecisionSchema>();
  for (const decision of decisions) {
    map.set(decision.finding_id, decision);
  }
  return map;
}

export function resolveTriageDecision(
  findingId: FindingId,
  hydratedMap: Map<FindingId, HydratedTriageDecisionSchema>,
): ResolvedTriageDecision {
  const record = hydratedMap.get(findingId);
  if (!record) {
    return {
      findingId,
      classification: null,
      severity: null,
      notes: null,
      updatedAt: null,
    };
  }
  return {
    findingId,
    classification: record.classification,
    severity: record.severity,
    notes: record.notes,
    updatedAt: record.updated_at,
  };
}

export function isFindingComplete(decision: ResolvedTriageDecision): boolean {
  return decision.classification !== null && decision.severity !== null;
}

export function countCompletedFindings(
  findings: CandidateTriageFindingSchema[],
  hydratedMap: Map<FindingId, HydratedTriageDecisionSchema>,
): number {
  let count = 0;
  for (const finding of findings) {
    if (isFindingComplete(resolveTriageDecision(finding.id, hydratedMap))) {
      count += 1;
    }
  }
  return count;
}

export function sanitizeContainmentOrder(
  order: readonly ContainmentActionId[],
  selectedActions: readonly ContainmentActionId[],
): ContainmentActionId[] {
  const selectedSet = new Set<ContainmentActionId>(selectedActions);
  const seen = new Set<ContainmentActionId>();
  const clean: ContainmentActionId[] = [];

  for (const actionId of order) {
    if (selectedSet.has(actionId) && !seen.has(actionId)) {
      seen.add(actionId);
      clean.push(actionId);
    }
  }
  for (const selectedId of selectedActions) {
    if (!seen.has(selectedId)) {
      seen.add(selectedId);
      clean.push(selectedId);
    }
  }
  return clean;
}

export function moveActionInOrder(
  order: readonly ContainmentActionId[],
  index: number,
  direction: "up" | "down",
): ContainmentActionId[] {
  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (
    index < 0 ||
    index >= order.length ||
    targetIndex < 0 ||
    targetIndex >= order.length
  ) {
    return [...order];
  }
  const next = [...order];
  const current = next[index]!;
  const swapped = next[targetIndex]!;
  next[index] = swapped;
  next[targetIndex] = current;
  return next;
}

export function arraysEqual<T extends string>(
  a: readonly T[],
  b: readonly T[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((value, idx) => value === b[idx]);
}
