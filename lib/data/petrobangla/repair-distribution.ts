import type { DistributionCompany, PetrobanglaDaily } from './types';

/**
 * Undo a one-column slip in the parsed distribution table.
 *
 * PGCL and SGCL supply no fertiliser factory, and since 2026-08 the PDF parser
 * has read their rows one column to the left: "others" lands in the fertiliser
 * supply, the row total lands in "others", and the total is left empty. The
 * drill-down then shows gas going to fertiliser plants that do not exist.
 *
 * The row proves the slip itself — power + (slipped others) equals (slipped
 * total) — so it is repaired only when that sum holds. Checked 2026-12-19
 * against the archive: all 276 such rows satisfy it, and every one with a day
 * file beside it reproduces that file's figures. A row that fails the sum is
 * returned as it was.
 */
export function repairDistributionCompany(c: DistributionCompany): DistributionCompany {
  const power = c.power_supply_mmcfd;
  const slippedOthers = c.fertilizer?.supply_mmcfd;
  const slippedTotal = c.others_supplementary_mmcfd;
  if (typeof c.total_mmcfd === 'number') return c;
  if (typeof power !== 'number' || typeof slippedOthers !== 'number' || typeof slippedTotal !== 'number') return c;
  if (Math.abs(power + slippedOthers - slippedTotal) > 0.25) return c;
  return {
    ...c,
    fertilizer: { ...c.fertilizer, supply_mmcfd: 0 },
    others_supplementary_mmcfd: slippedOthers,
    total_mmcfd: slippedTotal,
  };
}

export function repairDistribution(day: PetrobanglaDaily): PetrobanglaDaily {
  const companies = day.distribution?.companies;
  if (!companies?.length) return day;
  return { ...day, distribution: { ...day.distribution, companies: companies.map(repairDistributionCompany) } };
}
