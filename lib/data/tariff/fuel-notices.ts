/**
 * EMRD's fuel decisions as the card reads them: the instruments read by a
 * person and written in administered-prices.ts, plus the months the Pi has
 * since confirmed as unchanged (FuelPriceNotice, scripts/ingest-emrd-fuel.ts).
 *
 * The code wins: a month it states is never replaced by a stored row.
 */
import {
  EMRD_FUEL_MONTHS,
  type FuelMonthRate,
} from '@/lib/data/tariff/administered-prices';
import { samePrices, type FuelPrices } from '@/lib/data/tariff/emrd-notice';

export interface StoredFuelNotice {
  /** The PDF's address, or `bpc:<date>` for a change seen only on BPC's page. */
  key: string;
  state: 'confirmed' | 'held' | 'cleared';
  month: string | null;
  memoNo: string | null;
  issuedOn: string;
  /** First day it applies to. */
  effectiveFrom: string;
  prices: FuelPrices | null;
}

export interface FuelRecord {
  /** One instrument per decision, in date order. */
  months: FuelMonthRate[];
  /** First days of price notices no one has read yet. */
  openFrom: string[];
}

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (iso: string) => `${Number(iso.slice(8))} ${NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

export function fuelRecord(stored: readonly StoredFuelNotice[] = []): FuelRecord {
  const months: FuelMonthRate[] = [...EMRD_FUEL_MONTHS];
  for (const n of stored) {
    if (n.state !== 'confirmed' || !n.month || !n.memoNo || !n.prices) continue;
    if (months.some((m) => m.month === n.month)) continue;
    const [y, m] = n.month.split('-');
    months.push({
      month: n.month,
      changed: false,
      prices: n.prices,
      instrument: {
        issuer: 'EMRD',
        reference: `EMRD memo on ${NAMES[Number(m) - 1]} ${y} fuel prices, ${longDate(n.issuedOn)}`,
        memoNo: n.memoNo,
        issuedOn: n.issuedOn,
        effectiveFrom: n.effectiveFrom,
        evidenceId: `emrd-memo-${n.issuedOn}-${n.memoNo.split('.').at(-1)}`,
        sourceUrl: n.key,
      },
    });
  }
  // A stored row only ever extends prices already in force. If the code has
  // since moved to a new price, an "unchanged" row written against the old one
  // must not bring the old price back.
  months.sort((a, b) => a.instrument.effectiveFrom.localeCompare(b.instrument.effectiveFrom));
  const sound = months.filter((m, i) => EMRD_FUEL_MONTHS.includes(m) || (i > 0 && samePrices(m.prices, months[i - 1].prices)));

  const lastRead = EMRD_FUEL_MONTHS.at(-1)!.instrument.effectiveFrom;
  const openFrom = stored
    .filter(
      (n) =>
        n.state === 'held' &&
        n.effectiveFrom > lastRead &&
        !EMRD_FUEL_MONTHS.some((m) => m.instrument.sourceUrl === n.key),
    )
    .map((n) => n.effectiveFrom)
    .sort();
  return { months: sound, openFrom };
}
