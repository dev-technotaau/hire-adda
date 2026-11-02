import { updateService } from '../config/service-status';

const SERVICE = 'Kafka Consumer';

export type KafkaConsumerName = 'main' | 'dead-letter';

export type KafkaConsumerState =
  | { state: 'consuming' }
  // On purpose, or Kafka isn't available on this machine.
  | { state: 'off'; why: string }
  // It should be consuming and isn't.
  | { state: 'down'; why: string };

/** What each consumer has reported this leadership. One with no report is still starting. */
const reports = new Map<KafkaConsumerName, KafkaConsumerState>();

/**
 * The leader's row comes from the consumers, not from having started them: one can be retrying
 * long after the leader has moved on, and kafkajs's run() also returns after a failed join.
 */
function publish(): void {
  const main = reports.get('main');
  const deadLetter = reports.get('dead-letter');
  if (main?.state === 'off') {
    updateService(SERVICE, 'disabled', main.why);
  } else if (main?.state === 'down') {
    updateService(SERVICE, 'error', `Leader — not consuming: ${main.why}`);
  } else if (deadLetter?.state === 'down') {
    updateService(SERVICE, 'error', `Leader — dead-letter consumer down: ${deadLetter.why}`);
  } else if (main?.state === 'consuming' && deadLetter) {
    updateService(SERVICE, 'ready', 'Leader — consuming');
  } else {
    updateService(SERVICE, 'ready', 'Leader — starting');
  }
}

export function reportConsumer(name: KafkaConsumerName, report: KafkaConsumerState): void {
  reports.set(name, report);
  publish();
}

/** It has stopped, so its next report starts from nothing. The leader sets the row to standby. */
export function forgetConsumer(name: KafkaConsumerName): void {
  reports.delete(name);
}
