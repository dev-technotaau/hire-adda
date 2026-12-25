'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

/** Someone who asked their browser to save data does without what isn't needed */
const savesData = (): boolean =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;
const neverChanges = () => () => {};

/** A file that is fetched once the page is up, and kept for the next pages */
export interface Later<T> {
  file: T | null;
  load: () => Promise<T>;
}

/**
 * Nothing waits for it, and whatever shows it is whole without. `fresh`: it
 * arrives on this page, so it may fade in; on the next pages it is just there.
 * `without`: it won't come.
 */
export function useLater<T>(
  later: Later<T>,
  wanted: boolean,
): { file: T | null; fresh: boolean; without: boolean } {
  const [first] = useState(() => later.file);
  const [file, setFile] = useState(() => later.file);
  const [failed, setFailed] = useState(false);
  const saves = useSyncExternalStore(neverChanges, savesData, () => false);
  useEffect(() => {
    // Asked again here: while the page starts, `saves` still says what the server drew
    if (!wanted || savesData()) return;
    let here = true;
    later
      .load()
      .then((arrived) => {
        later.file = arrived;
        if (here) setFile(() => arrived);
      })
      .catch(() => {
        // Offline, or a new release in between
        if (here) setFailed(true);
      });
    return () => {
      here = false;
    };
  }, [later, wanted]);
  return { file, fresh: first === null, without: saves || failed };
}
