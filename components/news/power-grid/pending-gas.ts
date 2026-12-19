'use client';

import { useEffect, useState } from 'react';
import type { GasDistributionItem, GasProductionItem } from '@/lib/data/grid/types';
import type { PetrobanglaDaily } from '@/lib/data/petrobangla/types';
import { loadArchiveDay, loadArchiveIndex } from '@/lib/data/petrobangla/loadArchive';
import { distributionCompanyForLabel, productionFieldsForLabel } from './PetrobanglaSectionDetail';

/**
 * Petrobangla's gas day for an energy day PGCB has not filed.
 *
 * The two publishers file separately. Between 14 and 19 Dec 2026 PGCB posted
 * nothing while Petrobangla kept filing, and the explorer answered both with
 * "awaiting PGCB": the gas tables are normally read from PGCB's day file, which
 * did not exist, so published gas figures stayed hidden. These rows are built
 * from Petrobangla's own parsed report instead.
 */
export type PendingGas = {
  production: GasProductionItem[];
  distribution: GasDistributionItem[];
  totalGas: number;
  totalCondensate: number;
  /** Petrobangla's printed window, e.g. "14-15 Dec, 2026". */
  label: string;
};

/** The day file's own labels and order, so both paths print the same table. */
const PRODUCERS = [
  'BGFCL (Titas, Habiganj, Bakhrabad)',
  'SGFL (Sylhet, Rashidpur, Kailashtila)',
  'BAPEX (Shahbazpur, Srikail, Begumganj)',
  'Chevron (Bibiyana, Jalalabad, Moulavibazar)',
  'Tullow (Bangora)',
  'RPGCL (R-LNG Import / LNG Terminal)',
];
const DISTRIBUTORS = [
  'TGTDCL (Dhaka & Mymensingh)',
  'BGDCL (Cumilla & Sylhet)',
  'KGDCL (Chattogram)',
  'JGTDSL (Sylhet region)',
  'PGCL (Rajshahi & Rangpur)',
  'SGCL (Barishal & Khulna)',
];

const round1 = (n: number) => Math.round(n * 10) / 10;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Null when the report is for another day, or carries no production. */
export function pendingGasFrom(day: PetrobanglaDaily, date: string): PendingGas | null {
  // The file name is not evidence of the day covered; the report's own window is.
  if ((day.report.gas_day_start ?? day.report.report_date_start) !== date) return null;

  const sums = PRODUCERS.map((company) => {
    const fields = productionFieldsForLabel(day, company);
    return {
      company,
      fields: fields.length,
      gas: round1(fields.reduce((s, f) => s + (f.gas_mmcfd || 0), 0)),
      condensate: round1(fields.reduce((s, f) => s + (f.condensate_bbld || 0), 0)),
    };
  });
  const totalGas = round1(sums.reduce((s, r) => s + r.gas, 0));
  if (totalGas <= 0) return null;

  const distribution: GasDistributionItem[] = [];
  for (const company of DISTRIBUTORS) {
    const c = distributionCompanyForLabel(day, company);
    const power = c?.power_supply_mmcfd;
    const fertilizer = c?.fertilizer?.supply_mmcfd;
    const others = c?.others_supplementary_mmcfd;
    const total = c?.total_mmcfd;
    if (isNum(power) && isNum(fertilizer) && isNum(others) && isNum(total)) {
      distribution.push({ company, power, fertilizer, others, total });
    }
  }

  return {
    production: sums.map((r) => ({ ...r, share: round1((r.gas / totalGas) * 100) })),
    // All six or none: a table short of a distributor would total to less gas
    // than Petrobangla says it delivered.
    distribution: distribution.length === DISTRIBUTORS.length ? distribution : [],
    totalGas,
    totalCondensate: round1(sums.reduce((s, r) => s + r.condensate, 0)),
    label: day.report.report_date_label,
  };
}

/** Pass null when the day is not awaiting PGCB; nothing is requested then. */
export function usePendingGas(date: string | null): PendingGas | null {
  const [held, setHeld] = useState<{ date: string; gas: PendingGas } | null>(null);

  useEffect(() => {
    if (!date) return;
    let live = true;
    loadArchiveIndex()
      // Ask the index first, so a day Petrobangla has not filed is not a 404.
      .then((index) => (index.days.some((d) => d.date === date && d.parse_status === 'ok') ? loadArchiveDay(date) : null))
      .then((day) => {
        const gas = day ? pendingGasFrom(day, date) : null;
        if (live && gas) setHeld({ date, gas });
      })
      .catch(() => {
        /* unreadable or quarantined: the day stays "awaiting" */
      });
    return () => {
      live = false;
    };
  }, [date]);

  // Keyed by date, so one day's gas is never shown under another's.
  return held && held.date === date ? held.gas : null;
}
