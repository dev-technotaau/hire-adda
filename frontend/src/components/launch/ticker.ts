import { LAUNCH_AT } from '@/lib/launch';

/**
 * Calls back as each second begins, up to the launch and once at it. In the
 * browser only: React subscribes after the page is drawn, so the server never
 * holds a timer.
 */
export function everySecond(tick: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = () => {
    if (Date.now() >= LAUNCH_AT) return;
    timer = setTimeout(
      () => {
        tick();
        next();
      },
      1000 - (Date.now() % 1000),
    );
  };
  next();
  return () => clearTimeout(timer);
}
