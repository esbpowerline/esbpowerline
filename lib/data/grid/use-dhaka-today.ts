'use client';

import { useEffect, useState } from 'react';
import { bstToday } from '@/lib/data/grid/ingest-freshness';

const BST_OFFSET_MS = 6 * 60 * 60_000;
const DAY_MS = 86_400_000;

/** Milliseconds until the next midnight in Dhaka (UTC+6), plus a second's margin. */
function msToDhakaMidnight(now = Date.now()): number {
  const local = now + BST_OFFSET_MS;
  return DAY_MS - (local % DAY_MS) + 1000;
}

/**
 * Today's date in Dhaka, which turns over by itself at 12 AM.
 *
 * `initial` is the server's idea of today, so the first client render matches
 * the ISR HTML; the effect corrects it straight after hydration if the page was
 * rendered before midnight. A timer fires at Dhaka midnight, and a tab that was
 * asleep re-checks when it becomes visible again.
 */
export function useDhakaToday(initial?: string): string {
  const [today, setToday] = useState<string>(() => initial ?? bstToday());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => setToday((prev) => {
      const now = bstToday();
      return now === prev ? prev : now;
    });
    const arm = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { sync(); arm(); }, msToDhakaMidnight());
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') { sync(); arm(); }
    };
    sync();
    arm();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  return today;
}

/** A Date standing for "now" within `today`, for date helpers that take one. */
export function nowFor(today: string): Date {
  // Noon Dhaka on that day: unambiguous for any bstToday() comparison.
  return new Date(Date.parse(`${today}T06:00:00Z`));
}
