import { ApiClientError } from "@/lib/api/client";

export interface QueuedMutationResult<TResult> {
  result: TResult;
  nextRevision: number;
  markReadOnly?: boolean;
}

interface PendingJob {
  label: string;
  run: (expectedRevision: number) => Promise<number>;
  reject: (reason?: unknown) => void;
}

export class ReadOnlyAttemptError extends Error {
  constructor(message = "This assessment attempt has been submitted and is read-only.") {
    super(message);
    this.name = "ReadOnlyAttemptError";
  }
}

export class ConflictAbortedQueueError extends Error {
  constructor(
    message = "Cancelled queued mutation after a revision conflict so state could be rehydrated safely.",
  ) {
    super(message);
    this.name = "ConflictAbortedQueueError";
  }
}

/**
 * Serializes workspace and submission mutations in strict FIFO order.
 *
 * Each queued task reads the latest confirmed server revision immediately before
 * executing, updates confirmed revision only on server confirmation, locks read-only
 * atomically when a terminal submission completes, and aborts downstream queued tasks
 * on revision conflicts so stale changes are never blindly replayed.
 */
export class SerializedRevisionQueue {
  private confirmedRevision = 0;
  private isReadOnly = false;
  private running = false;
  private readonly pendingJobs: PendingJob[] = [];

  syncState(revision: number, readOnly: boolean): void {
    this.confirmedRevision = revision;
    this.isReadOnly = readOnly;
  }

  getConfirmedRevision(): number {
    return this.confirmedRevision;
  }

  getReadOnly(): boolean {
    return this.isReadOnly;
  }

  getPendingCount(): number {
    return this.pendingJobs.length + (this.running ? 1 : 0);
  }

  clearPending(reason: Error = new ConflictAbortedQueueError()): void {
    while (this.pendingJobs.length > 0) {
      const next = this.pendingJobs.shift();
      next?.reject(reason);
    }
  }

  enqueue<TResult>(
    label: string,
    executor: (expectedRevision: number) => Promise<QueuedMutationResult<TResult>>,
  ): Promise<TResult> {
    if (this.isReadOnly) {
      return Promise.reject(new ReadOnlyAttemptError());
    }
    if (this.confirmedRevision < 1) {
      return Promise.reject(
        new Error("Cannot enqueue mutation before attempt revision is hydrated."),
      );
    }

    return new Promise<TResult>((resolve, reject) => {
      this.pendingJobs.push({
        label,
        reject,
        run: async (expectedRevision: number) => {
          if (this.isReadOnly) {
            throw new ReadOnlyAttemptError();
          }
          const outcome = await executor(expectedRevision);
          this.confirmedRevision = outcome.nextRevision;
          if (outcome.markReadOnly) {
            this.isReadOnly = true;
            this.clearPending(new ReadOnlyAttemptError());
          }
          resolve(outcome.result);
          return outcome.nextRevision;
        },
      });

      void this.drain();
    });
  }

  private async drain(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;

    try {
      while (this.pendingJobs.length > 0) {
        const job = this.pendingJobs.shift();
        if (!job) {
          continue;
        }

        if (this.isReadOnly) {
          job.reject(new ReadOnlyAttemptError());
          continue;
        }

        try {
          await job.run(this.confirmedRevision);
        } catch (error) {
          if (
            error instanceof ApiClientError &&
            (error.isRevisionConflict || error.isAlreadySubmitted)
          ) {
            if (error.isAlreadySubmitted) {
              this.isReadOnly = true;
            }
            this.clearPending(
              error.isAlreadySubmitted
                ? new ReadOnlyAttemptError()
                : new ConflictAbortedQueueError(
                    `Queued action "${job.label}" stopped due to server state conflict.`,
                  ),
            );
          }
          job.reject(error);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
