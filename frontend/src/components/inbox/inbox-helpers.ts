import type {
  CandidateInboxThreadSchema,
  HydratedInboxReplySchema,
  HydratedInboxThreadSchema,
  InboxThreadStatus,
  ThreadId,
} from "@/lib/api/types";
import type { BadgeTone } from "@/components/shell/StatusBadge";

export interface MergedInboxThread {
  threadId: ThreadId;
  scenario: CandidateInboxThreadSchema;
  status: InboxThreadStatus;
  replies: HydratedInboxReplySchema[];
}

export const THREAD_STATUS_LABELS: Record<InboxThreadStatus, string> = {
  unread: "Unread",
  open: "Open",
  replied: "Replied",
};

export function buildHydratedThreadMap(
  threads: HydratedInboxThreadSchema[],
): Map<ThreadId, HydratedInboxThreadSchema> {
  const map = new Map<ThreadId, HydratedInboxThreadSchema>();
  for (const thread of threads) {
    map.set(thread.thread_id, thread);
  }
  return map;
}

export function sortRepliesChronologically(
  replies: HydratedInboxReplySchema[],
): HydratedInboxReplySchema[] {
  return [...replies].sort((a, b) => {
    if (a.submitted_at === null && b.submitted_at === null) {
      return a.reply_id.localeCompare(b.reply_id);
    }
    if (a.submitted_at === null) {
      return 1;
    }
    if (b.submitted_at === null) {
      return -1;
    }
    const timeA = Date.parse(a.submitted_at);
    const timeB = Date.parse(b.submitted_at);
    if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
      return timeA - timeB;
    }
    if (a.submitted_at !== b.submitted_at) {
      return a.submitted_at.localeCompare(b.submitted_at);
    }
    return a.reply_id.localeCompare(b.reply_id);
  });
}

export function mergeScenarioAndHydratedThreads(
  scenarioThreads: CandidateInboxThreadSchema[],
  hydratedMap: Map<ThreadId, HydratedInboxThreadSchema>,
): MergedInboxThread[] {
  return scenarioThreads.map((scenarioThread) => {
    const hydrated = hydratedMap.get(scenarioThread.thread_id);
    return {
      threadId: scenarioThread.thread_id,
      scenario: scenarioThread,
      status: hydrated?.status ?? "unread",
      replies: sortRepliesChronologically(hydrated?.replies ?? []),
    };
  });
}

export function urgencyBadgeTone(urgency: string): BadgeTone {
  const normalized = urgency.trim().toLowerCase();
  if (normalized === "critical") {
    return "crimson";
  }
  if (normalized === "high") {
    return "amber";
  }
  return "neutral";
}

export function isReplyTextSendable(text: string): boolean {
  return text.trim().length > 0;
}
