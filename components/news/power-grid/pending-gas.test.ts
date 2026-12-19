import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GridDailyData } from '@/lib/data/grid/types';
import type { DistributionCompany, PetrobanglaDaily } from '@/lib/data/petrobangla/types';
import { repairDistribution, repairDistributionCompany } from '@/lib/data/petrobangla/repair-distribution';
import { pendingGasFrom } from './pending-gas';

const DATA = path.join(process.cwd(), 'public', 'data');
const read = <T,>(rel: string): T => JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8')) as T;

/** Recent days held from both publishers: the day file is the answer key. */
const days = fs
  .readdirSync(path.join(DATA, 'petrobangla', 'daily'))
  .map((f) => f.slice(0, 10))
  .filter((d) => d >= '2026-10-01' && fs.existsSync(path.join(DATA, 'daily', `${d}.json`)))
  .sort();

describe('pendingGasFrom', () => {
  it('prints the same figures the day file prints, once PGCB files', () => {
    let compared = 0;
    for (const d of days) {
      const held = read<GridDailyData>(`daily/${d}.json`);
      if (!(held.gasProductionData ?? []).some((g) => g.gas > 0)) continue;
      const doc = read<PetrobanglaDaily>(`petrobangla/daily/${d}.json`);
      if (doc.meta.parse_status !== 'ok') continue;
      const gas = pendingGasFrom(repairDistribution(doc), d);
      expect(gas, d).not.toBeNull();
      expect(gas!.production.map((r) => r.company), d).toEqual(held.gasProductionData!.map((r) => r.company));
      gas!.production.forEach((r, i) => expect(Math.abs(r.gas - held.gasProductionData![i].gas), `${d} ${r.company}`).toBeLessThanOrEqual(0.11));
      expect(Math.abs(gas!.totalGas - doc.production.grand_total.gas_mmcfd), d).toBeLessThanOrEqual(0.5);
      expect(gas!.distribution.map((r) => r.company), d).toEqual(held.gasDistributionData!.map((r) => r.company));
      gas!.distribution.forEach((r, i) => {
        const h = held.gasDistributionData![i];
        for (const k of ['power', 'fertilizer', 'others', 'total'] as const) {
          expect(Math.abs(r[k] - h[k]), `${d} ${r.company} ${k}`).toBeLessThanOrEqual(0.11);
        }
      });
      compared += 1;
    }
    expect(compared).toBeGreaterThan(30);
  });

  it('refuses a report that covers another day', () => {
    const d = days[days.length - 1];
    expect(pendingGasFrom(read<PetrobanglaDaily>(`petrobangla/daily/${d}.json`), '2026-01-01')).toBeNull();
  });
});

describe('repairDistributionCompany', () => {
  const row = (fert: number | null, others: number | null, total: number | null) =>
    ({
      company: 'PGCL', company_code: 'PGCL', power_plants: [], power_demand_mmcfd: 247, power_supply_mmcfd: 31,
      fertilizer: { company: null, demand_mmcfd: 0, supply_mmcfd: fert }, others_supplementary_mmcfd: others, total_mmcfd: total,
    }) as unknown as DistributionCompany;

  it('moves a slipped row back when its own sum proves the slip', () => {
    const r = repairDistributionCompany(row(33.5, 64.5, null));
    expect([r.fertilizer.supply_mmcfd, r.others_supplementary_mmcfd, r.total_mmcfd]).toEqual([0, 33.5, 64.5]);
  });

  it('leaves complete rows and unproven rows alone', () => {
    const whole = row(0, 33.5, 64.5);
    const unproven = row(33.5, 90, null);
    expect(repairDistributionCompany(whole)).toBe(whole);
    expect(repairDistributionCompany(unproven)).toBe(unproven);
  });
});
