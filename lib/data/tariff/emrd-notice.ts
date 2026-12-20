/**
 * Reading EMRD's monthly fuel-price memo and BPC's price table by program.
 *
 * EMRD posts a memo near the end of each month on emrd.gov.bd/pages/notices.
 * Its list is clean Unicode, but the PDF's text layer is not: wkhtmltopdf
 * writes glyphs in screen order and drops conjuncts, and which stray character
 * stands in for one ("7পে:াল", "7পে;াল", ":পেAাল" are all পেট্রোল) differs from
 * memo to memo. The digits and the plain letters do survive, so this reads only
 * those and treats everything else as unknown.
 *
 * What is published without a person is deliberately narrow: a memo that says
 * the prices already held stay UNCHANGED for a month, with every figure
 * restated and equal. The program then vouches for the month, never for a new
 * number. A price change, a gazette (Bijoy fonts, unreadable here), or anything
 * that does not read cleanly is held for a person, and the card keeps saying
 * it is waiting.
 *
 * Pure: no network, no database. scripts/ingest-emrd-fuel.ts does both.
 */
import type { FuelId } from '@/lib/data/tariff/administered-prices';

export type FuelPrices = Record<FuelId, number>;

const BN = '০১২৩৪৫৬৭৮৯';
/** Bangla digits to ASCII; everything else untouched. */
export const asciiDigits = (s: string) => s.replace(/[০-৯]/g, (c) => String(BN.indexOf(c)));
/** য়, ড় and ঢ় have two spellings in Unicode; NFC gives them one. */
const tidy = (s: string) => s.normalize('NFC').replace(/[\s\u00a0]+/g, ' ').trim();

const MONTHS: [string, number][] = (
  [
    ['জানুয়ারি', 1], ['জানুয়ারী', 1], ['ফেব্রুয়ারি', 2], ['ফেব্রুয়ারী', 2], ['মার্চ', 3], ['এপ্রিল', 4],
    ['মে', 5], ['জুন', 6], ['জুলাই', 7], ['আগস্ট', 8], ['আগষ্ট', 8], ['সেপ্টেম্বর', 9], ['অক্টোবর', 10],
    ['নভেম্বর', 11], ['ডিসেম্বর', 12],
  ] as [string, number][]
).map(([n, m]) => [n.normalize('NFC'), m]);

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}
const textOf = (html: string) => tidy(decode(html.replace(/<[^>]+>/g, ' ')));
const rowsOf = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').match(/<tr\b[\s\S]*?<\/tr>/g) ?? [];

/** `30-11-2026` or `21/09/2026`, in either digits, to `2026-11-30`; null when it is not a date. */
function isoDate(s: string): string | null {
  const m = /^(\d{2})[-/](\d{2})[-/](20\d{2})$/.exec(asciiDigits(s).trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

export interface ListedNotice {
  title: string;
  /** The list's own publication date. */
  issuedOn: string;
  pdfUrl: string;
}

/** Every dated PDF on a notices page, newest first as the ministry lists them. */
export function parseNoticeList(html: string): ListedNotice[] {
  const out: ListedNotice[] = [];
  for (const tr of rowsOf(html)) {
    const cell = (name: string) => new RegExp(`<td[^>]*data-column="${name}"[^>]*>([\\s\\S]*?)</td>`).exec(tr)?.[1] ?? '';
    const title = textOf(cell('title'));
    const issuedOn = isoDate(textOf(cell('publish_date')));
    const pdfUrl = /href="(https:\/\/[^"]+\.pdf)"/i.exec(cell('files'))?.[1];
    if (title && issuedOn && pdfUrl) out.push({ title, issuedOn, pdfUrl: decode(pdfUrl) });
  }
  return out;
}

/** A notice about what fuel costs (not about supplying it). */
export function isFuelPriceTitle(title: string): boolean {
  const t = tidy(title);
  return /জ্বালানি\s*তেল|ডিজেল|অকটেন|পেট্রোল|কেরোসিন/.test(t) && /মূল্য/.test(t);
}

/** `ডিসেম্বর ২০২৬ মাসে …` → `2026-12`. */
export function monthOfTitle(title: string): string | null {
  const t = asciiDigits(tidy(title));
  for (const [name, m] of MONTHS) {
    const hit = new RegExp(`(?:^|[\\s(])${name}[\\s,/-]*(20\\d{2})`).exec(t);
    if (hit) return `${hit[1]}-${String(m).padStart(2, '0')}`;
  }
  return null;
}

export interface MemoFacts {
  memoNo: string | null;
  /** The date beside the signature. */
  signedOn: string | null;
  prices: FuelPrices | null;
  /** The memo's own word that the prices are kept as they were. */
  unchanged: boolean;
  /** Day and year of the "in force from" clause. */
  fromDay: number | null;
  fromYear: number | null;
  /** The clause names the same month as the subject line (compared glyph for glyph). */
  fromSubjectMonth: boolean;
}

/** What can be read for certain from page 1 of a memo. */
export function parseMemoText(raw: string): MemoFacts {
  const t = asciiDigits(tidy(raw));
  const price = String.raw`(\d{2,3}\.\d{2}) টাকা\/িলটার`;
  // The four names in the memo's order, each directly before its own figure.
  const p = new RegExp(
    String.raw`িডেজল ${price},? অকেটন ${price},? \S{0,3}পে\S{1,3}াল ${price},? (?:এবং|ও) \S{0,3}কেরািসন ${price}`,
  ).exec(t);
  const subject = /িবষ\S{1,2}: ?(\S+) (20\d{2}) মােস/.exec(t);
  const from = /আগামী (\d{2}) (\S+) (20\d{2})/.exec(t);
  return {
    memoNo: /(?:^|[^\d.])(28\.00\.0000\.\d{3}\.\d{3}\.\d{2}\.\d{4}\.\d{2}\.\d{1,4})(?![\d.])/.exec(t)?.[1] ?? null,
    signedOn: isoDate(/(?:^| )(\d{2}-\d{2}-20\d{2})(?= |$)/.exec(t)?.[1] ?? ''),
    prices: p && {
      'diesel-bpc': Number(p[1]),
      'octane-bpc': Number(p[2]),
      'petrol-bpc': Number(p[3]),
      'kerosene-bpc': Number(p[4]),
    },
    unchanged: /অপিরবিত.{1,2}ত রাখা/.test(t),
    fromDay: from && Number(from[1]),
    fromYear: from && Number(from[3]),
    fromSubjectMonth: Boolean(from && subject && from[2] === subject[1] && from[3] === subject[2]),
  };
}

export interface BpcPrices {
  prices: FuelPrices;
  /** The latest "effective from" among the four. */
  effectiveFrom: string;
}

/** BPC's own table of local selling prices; null unless all four fuels read cleanly. */
export function parseBpcPrices(html: string): BpcPrices | null {
  const names: Record<string, FuelId> = {
    ডিজেল: 'diesel-bpc',
    কেরোসিন: 'kerosene-bpc',
    অকটেন: 'octane-bpc',
    পেট্রোল: 'petrol-bpc',
  };
  const prices: Partial<FuelPrices> = {};
  const dates: string[] = [];
  for (const tr of rowsOf(html)) {
    const cells = (tr.match(/<td\b[\s\S]*?<\/td>/g) ?? []).map(textOf);
    const id = names[cells[1] ?? ''];
    const value = /^(\d{2,3}\.\d{2}) \(টাকা\/লিটার\)$/.exec(asciiDigits(cells[2] ?? ''))?.[1];
    const on = isoDate(cells[3] ?? '');
    if (!id || !value || !on || prices[id] !== undefined) continue;
    prices[id] = Number(value);
    dates.push(on);
  }
  if (Object.keys(prices).length !== 4) return null;
  return { prices: prices as FuelPrices, effectiveFrom: dates.sort().at(-1)! };
}

export const samePrices = (a: FuelPrices, b: FuelPrices) => (Object.keys(a) as FuelId[]).every((k) => a[k] === b[k]);

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/**
 * Why a memo cannot be published without a person. An empty list means it can:
 * the month, the date, the memo number and all four figures were read, the memo
 * says "unchanged", and nothing held disagrees.
 */
export function reasonsToHold(
  notice: ListedNotice,
  memo: MemoFacts,
  ctx: { held: FuelPrices; ruledMonths: readonly string[]; bpc: BpcPrices | null },
): string[] {
  const why: string[] = [];
  const month = monthOfTitle(notice.title);
  if (!month) why.push('its title names no month');
  else if (ctx.ruledMonths.includes(month)) why.push(`${month} already has a notice`);
  if (!memo.memoNo) why.push('the memo number did not read');
  if (memo.signedOn !== notice.issuedOn) why.push('the signature date is not the published date');
  if (!memo.prices) why.push('the four prices did not read');
  else if (!samePrices(memo.prices, ctx.held)) why.push('the prices are not the ones held');
  if (!memo.unchanged) why.push('it does not say the prices are unchanged');
  if (month) {
    if (memo.fromDay !== 1 || memo.fromYear !== Number(month.slice(0, 4)) || !memo.fromSubjectMonth) {
      why.push('it is not in force from the 1st of that month');
    }
    const lead = daysBetween(notice.issuedOn, `${month}-01`);
    if (lead < -15 || lead > 15) why.push('it was issued too far from that month');
  }
  if (ctx.bpc && !samePrices(ctx.bpc.prices, ctx.held)) why.push("BPC's page shows different prices");
  return why;
}
