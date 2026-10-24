import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { scrubPii } from '../pipeline/pii';

/**
 * A run's problems: every code is counted on the run, and at most 100 rows
 * per code are kept (master §6.3), with PII-scrubbed excerpts of at most 1 KB.
 */

const PER_CODE = 100;

export interface IssueInput {
  stage: string;
  code: string;
  message: string;
  severity?: 'INFO' | 'WARN' | 'ERROR';
  externalId?: string | null;
  excerpt?: string | null;
}

export class IssueCollector {
  private perCode = new Map<string, number>();
  private buffer: IssueInput[] = [];
  /** code → count, written to the run's rejectCounts */
  readonly counts: Record<string, number> = {};

  constructor(
    private runId: string,
    private sourceId: string,
    private persist = true
  ) {}

  /** Count a code without keeping a row (cheap filters: country, age). */
  count(code: string, by = 1): void {
    this.counts[code] = (this.counts[code] ?? 0) + by;
  }

  add(issue: IssueInput): void {
    this.count(issue.code);
    const n = this.perCode.get(issue.code) ?? 0;
    if (n >= PER_CODE) return;
    this.perCode.set(issue.code, n + 1);
    this.buffer.push(issue);
  }

  get errors(): number {
    return this.buffer.filter((i) => i.severity === 'ERROR').length;
  }

  async flush(): Promise<void> {
    if (!this.persist || this.buffer.length === 0) {
      this.buffer = [];
      return;
    }
    const rows = this.buffer.splice(0).map((i) => ({
      runId: this.runId,
      sourceId: this.sourceId,
      externalId: i.externalId?.slice(0, 200) ?? null,
      stage: i.stage,
      code: i.code.slice(0, 80),
      severity: i.severity ?? 'WARN',
      message: i.message.slice(0, 1000),
      excerpt: i.excerpt ? scrubPii(i.excerpt).text.slice(0, 1024) : null,
    }));
    await prisma.jobIngestIssue.createMany({ data: rows }).catch((err) => {
      logger.warn('Ingest issues could not be saved', {
        err: err instanceof Error ? err.message : err,
      });
    });
  }
}
