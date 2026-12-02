/**
 * The days the calendar has reached that the publishers have not filed yet.
 *
 * Every date bound in the Grid Explorer is anchored to `latestDate`, the newest
 * day actually held. That is right for access control and wrong for the reader:
 * on the morning of 4 September the newest held day is the 2nd or 3rd, the
 * picker stops there, and a reader who knows what day it is concludes the site
 * has stopped updating. It has not. PGCB files energy day D on the morning of
 * D+1, so the newest day that *can* exist is always yesterday, and today's is
 * still being measured.
 *
 * So the picker runs to today, and the days past the archive say who owes them
 * and when they are due. That is the same stance the homepage snapshot takes
 * with `HomeSnapshotStat.awaiting` (see home-snapshot-core.ts): hold the layout,
 * print no figure, name the upstream.
 *
 * The hard part is not generating the days. It is refusing to generate them
 * when they would lie. If ingestion has been broken for a week, listing six
 * "awaiting PGCB" days blames the publisher for our own outage — PGCB filed
 * those reports days ago. So pending days are offered only while the archive is
 * genuinely current, which is exactly the condition `assessFreshness` already
 * calls `'current'`: at most one day behind the newest day that can exist. Past
 * that the freshness note owns the message and this returns nothing.
 */
import { bstToday } from '@/lib/data/grid/ingest-freshness';

export type PendingStatus =
  /** The energy day is still running; it cannot have been filed by anyone. */
  | 'in-progress'
  /** The day is complete and its report is due, but has not appeared. */
  | 'awaiting';

export interface PendingDay {
  /** ISO date, BST. */
  readonly date: string;
  readonly status: PendingStatus;
  /** Who files it. */
  readonly publisher: 'PGCB';
  /** The morning the report is due, ISO. */
  readonly dueDate: string;
  /** One sentence for the reader, stating the publisher's own convention. */
  readonly note: string;
}

const DAY_MS = 86_400_000;

function shift(iso: string, days: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(t)) return iso;
  return new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / DAY_MS);
}

/** Upper bound on generated days, so a dead archive cannot grow the picker without limit. */
const MAX_PENDING = 62;

const NOTE_IN_PROGRESS =
  'This energy day is still running. PGCB measures midnight to midnight and files the report ' +
  'the following morning, so no figures exist for it yet — here or anywhere.';
const NOTE_DUE =
  'This energy day is complete and its report is due from PGCB this morning. ' +
  'The figures appear here as soon as it is filed.';
const NOTE_NOT_IN_ARCHIVE =
  'This energy day is complete, but its report has not reached the archive yet. ' +
  'The figures appear here as soon as it is filed and processed.';

/**
 * Every day after the newest held day, up to and including today (Dhaka).
 *
 * The explorer keeps the calendar's day, the way a clock does: at midnight
 * Dhaka time a new day opens whether or not data has arrived (owner,
 * 2026-12-02). Until then this stopped at the newest held day whenever the
 * archive fell more than a day behind, which left the explorer "stuck" in the
 * previous month. Days older than yesterday no longer say PGCB owes them —
 * that would blame the publisher for a gap that may be ours — they say the
 * report has not reached the archive.
 */
export function pendingDays(latestHeld: string | null | undefined, now: Date = new Date()): PendingDay[] {
  if (!latestHeld) return [];
  const today = bstToday(now);
  const yesterday = shift(today, -1);
  // The archive holds a day that has not finished: a data problem, not a gap.
  if (latestHeld > today) return [];

  let start = shift(latestHeld, 1);
  if (daysBetween(start, today) >= MAX_PENDING) start = shift(today, -(MAX_PENDING - 1));

  const out: PendingDay[] = [];
  for (let d = start; d <= today; d = shift(d, 1)) {
    const inProgress = d === today;
    out.push({
      date: d,
      status: inProgress ? 'in-progress' : 'awaiting',
      publisher: 'PGCB',
      dueDate: shift(d, 1),
      note: inProgress ? NOTE_IN_PROGRESS : d === yesterday ? NOTE_DUE : NOTE_NOT_IN_ARCHIVE,
    });
  }
  return out;
}

/**
 * A date the calendar has not reached. Only reachable by deep link — the picker
 * offers the catalog plus the pending days and nothing else — and before this
 * existed such a link rendered the ordinary empty shell, which invites the
 * reader to think a day exists and we mislaid it.
 */
export function isBeyondToday(isoDate: string, now: Date = new Date()): boolean {
  return isoDate > bstToday(now);
}

/** The pending entry for a date, or null when the date is not pending. */
export function pendingDayFor(
  isoDate: string,
  latestHeld: string | null | undefined,
  now: Date = new Date(),
): PendingDay | null {
  return pendingDays(latestHeld, now).find((p) => p.date === isoDate) ?? null;
}
