/** Prevents a single mounted Director UI from enqueueing duplicate durable jobs. */
export class StudioDirectorSubmissionGate<Job extends { id: string }> {
  private pending: Promise<Job | null> | null = null;
  private activeJob: Job | null = null;

  get isBusy(): boolean {
    return Boolean(this.pending || this.activeJob);
  }

  submit(start: () => Promise<Job | null>): Promise<Job | null> {
    if (this.activeJob) return Promise.resolve(this.activeJob);
    if (this.pending) return this.pending;

    const pending = Promise.resolve()
      .then(start)
      .then((job) => {
        if (job) this.activeJob = job;
        return job;
      })
      .finally(() => {
        if (this.pending === pending) this.pending = null;
      });
    this.pending = pending;
    return pending;
  }

  finish(jobId: string): void {
    if (this.activeJob?.id === jobId) this.activeJob = null;
  }
}

/** Claims terminal handling once even when polling causes repeated renders. */
export function claimStudioDirectorCompletionOnce(
  handledJobIds: Set<string>,
  jobId: string
): boolean {
  if (handledJobIds.has(jobId)) return false;
  handledJobIds.add(jobId);
  return true;
}
