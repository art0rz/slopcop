export class WorkQueue {
  private active = 0;
  private readonly pending: (() => Promise<void>)[] = [];
  private closed = false;
  constructor(private readonly concurrency: number, private readonly capacity: number, private readonly onError: (error: unknown) => void) {}

  add(task: () => Promise<void>): boolean {
    if (this.closed || (this.active >= this.concurrency && this.pending.length >= this.capacity)) return false;
    this.pending.push(task);
    this.pump();
    return true;
  }
  close(): void { this.closed = true; this.pending.length = 0; }
  private pump(): void {
    while (this.active < this.concurrency) {
      const task = this.pending.shift();
      if (!task) return;
      this.active++;
      void Promise.resolve().then(task).catch(this.onError).finally(() => { this.active--; this.pump(); });
    }
  }
}
