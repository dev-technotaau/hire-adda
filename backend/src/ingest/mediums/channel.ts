/**
 * A bounded async queue between a parser and the pipeline: the parser waits
 * when the pipeline falls behind, so a large feed never sits in memory. When
 * the consumer stops early, the next push throws and the parser stops.
 */
export class ConsumerStopped extends Error {
  constructor() {
    super('the consumer stopped reading');
    this.name = 'ConsumerStopped';
  }
}

export class AsyncQueue<T> {
  private buffer: T[] = [];
  private finished = false;
  private stoppedByConsumer = false;
  private failure: unknown = null;
  private readers: Array<() => void> = [];
  private writers: Array<() => void> = [];

  constructor(private capacity = 500) {}

  async push(item: T): Promise<void> {
    while (this.buffer.length >= this.capacity && !this.finished) {
      await new Promise<void>((resolve) => this.writers.push(resolve));
    }
    if (this.stoppedByConsumer) throw new ConsumerStopped();
    if (this.finished) return;
    this.buffer.push(item);
    this.readers.shift()?.();
  }

  /** The producer is done (or failed). */
  close(error?: unknown): void {
    this.finished = true;
    if (error && !(error instanceof ConsumerStopped)) this.failure = error;
    this.readers.splice(0).forEach((r) => r());
    this.writers.splice(0).forEach((w) => w());
  }

  async *drain(): AsyncGenerator<T> {
    try {
      for (;;) {
        if (this.buffer.length) {
          const item = this.buffer.shift()!;
          this.writers.shift()?.();
          yield item;
          continue;
        }
        if (this.finished) {
          if (this.failure) throw this.failure;
          return;
        }
        await new Promise<void>((resolve) => this.readers.push(resolve));
      }
    } finally {
      if (!this.finished) {
        this.stoppedByConsumer = true;
        this.close();
      }
    }
  }
}
