import { Worker as BullWorker, type Processor, type WorkerOptions } from 'bullmq';
import { runAsJob } from '../audit/context';
import { countSystemRun, noteJobFailure } from '../audit/system-activity';

/**
 * BullMQ's Worker, run as the system in the audit trail (6 Nov 2026).
 *
 * Every job runs inside an audit context (audit/context.ts `runAsJob`): an
 * entry a job writes, however deep, says it was the system and which job
 * (`job:<queue>` or `job:<queue>/<job name>`), not "no one". Each run is
 * counted for the hourly summary, and a job's first failure in an hour gets
 * an entry of its own (audit/system-activity.ts). The job's result and
 * errors pass through unchanged.
 */
export class Worker<
  DataType = any, // eslint-disable-line @typescript-eslint/no-explicit-any
  ResultType = any, // eslint-disable-line @typescript-eslint/no-explicit-any
  NameType extends string = string,
> extends BullWorker<DataType, ResultType, NameType> {
  constructor(
    name: string,
    processor?: string | URL | null | Processor<DataType, ResultType, NameType>,
    opts?: WorkerOptions
  ) {
    const audited: typeof processor =
      typeof processor === 'function'
        ? (job, token, signal) => {
            const jobName = job.name && job.name !== '__default__' && job.name !== name;
            const source = jobName ? `${name}/${job.name}` : name;
            return runAsJob(source, async () => {
              try {
                const result = await processor(job, token, signal);
                countSystemRun('job', source, true, result);
                return result;
              } catch (error) {
                countSystemRun('job', source, false);
                void noteJobFailure(source, error);
                throw error;
              }
            });
          }
        : processor;
    super(name, audited, opts);
  }
}
