'use client';

/**
 * Macro Trends → Annual Reports: the audited accounts of 24 state power and gas
 * companies, in the explorer's own cards, tables and tooltips.
 *
 * Every figure is read from the company's own audited statements (the pages
 * after the Independent Auditor's Report). Two readings had to agree — two text
 * engines, or two OCR passes on a scan — and the statement's own arithmetic had
 * to hold. Nothing is inferred: a line the company did not print is a dash.
 * Everything here is therefore Published (P); the explorer adds no arithmetic.
 *
 * The summary table is bundled; a company's full record is fetched when it is
 * opened (lib/data/companies/audited-accounts.ts).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, ReferenceLine } from 'recharts';
import { Building2, FileCheck2, Gauge } from 'lucide-react';
import type { ChartTheme } from '@/hooks/useChartTheme';
import { chartGridProps } from '@/lib/data/grid/chart-axis';
import { SERIES_COLORS } from '@/lib/data/grid/chart-palette';
import { GRID_EXPLORER_CHART_MARGIN, GRID_Y_AXIS_WIDTH, GridRechartsLegend, formatAxisCrore } from '@/components/news/PowerGridChartUI';
import { GridCardFooter, GridProvenanceTag } from '@/components/news/power-grid/GridExplorerUI';
import { ChartDataTable } from '@/components/news/power-grid/ChartDataTable';
import { CustomDropdown } from '@/components/news/power-grid/shared';
import { useChartAnimation } from './useChartAnimation';
import { cn } from '@/lib/utils';
import {
  AUDITED_SUMMARY,
  FIGURE_ROWS,
  OPERATING_LABELS,
  fetchAuditedCompany,
  formatCrore,
  opinionLabel,
  statementYears,
  type AuditedCompany,
} from '@/lib/data/companies/audited-accounts';

const isQualified = (o: string | null | undefined) => o === 'qualified' || o === 'adverse' || o === 'disclaimer';

function OpinionText({ o }: { o: string | null | undefined }) {
  return (
    <span className={cn('font-semibold', isQualified(o) ? 'text-amber-600 dark:text-amber-400' : o ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')}>
      {opinionLabel(o)}
    </span>
  );
}

const fmtOp = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('en-IN', { maximumFractionDigits: 0 }) : v.toLocaleString('en-IN', { maximumFractionDigits: 2 }));

export function CompanyAccountsPanel({ chartTheme, initialCompany = 'bpdb' }: { chartTheme: ChartTheme; initialCompany?: string }) {
  const animate = useChartAnimation();
  const [slug, setSlug] = useState(initialCompany);
  const [company, setCompany] = useState<AuditedCompany | null>(null);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const ddRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    setCompany(null);
    setError(false);
    fetchAuditedCompany(slug).then((c) => live && setCompany(c)).catch(() => live && setError(true));
    return () => { live = false; };
  }, [slug]);

  const power = AUDITED_SUMMARY.filter((c) => c.sector.startsWith('Power'));
  const gas = AUDITED_SUMMARY.filter((c) => c.sector.startsWith('Gas'));
  const summary = AUDITED_SUMMARY.find((c) => c.slug === slug);
  const options = [...power, ...gas].map((c) => ({ value: c.slug, label: `${c.short} — ${c.sector.split('— ')[1]}` }));

  const ys = useMemo(() => (company ? statementYears(company) : []), [company]);
  const chartData = ys.map((y) => ({
    fy: y.fy.replace(/^20/, ''),
    revenue: y.figures.revenue?.crore ?? null,
    netProfit: y.figures.net_profit?.crore ?? null,
    y,
  }));
  const rows = FIGURE_ROWS.filter((r) => ys.some((y) => y.figures[r.key]));
  // One row per (measure, unit as printed): a few reports switch units between
  // years (BAPEX gas MMscm → MMcf, APSCL generation printed in kWh), and no
  // conversion factor is stated, so unlike units never share a row.
  const opRows = useMemo(() => {
    const keys = [...Object.keys(OPERATING_LABELS), ...new Set(ys.flatMap((y) => Object.keys(y.operating ?? {})))];
    const seen = new Set<string>();
    const out: { k: string; unit: string | null }[] = [];
    for (const k of keys) {
      for (const y of ys) {
        const f = y.operating?.[k];
        if (!f) continue;
        const id = `${k}|${f.unit ?? ''}`;
        if (!seen.has(id)) { seen.add(id); out.push({ k, unit: f.unit ?? null }); }
      }
    }
    return out;
  }, [ys]);
  const opLabel = (k: string) => OPERATING_LABELS[k] ?? k.replace(/_(mmcm|mkwh|pct|mw|km|mva)$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const withheldYears = company ? company.years.filter((y) => !ys.includes(y)) : [];

  const totalYears = AUDITED_SUMMARY.reduce((a, c) => a + c.years, 0);

  return (
    <div className="space-y-6">
      {/* 1 — every company at a glance */}
      <div className="grid-explorer-chart-card card">
        <div className="grid-explorer-chart-card__head grid-explorer-chart-card__head--border">
          <FileCheck2 className="h-5 w-5 shrink-0 text-emerald-500" />
          <div className="min-w-0">
            <h3 className="grid-explorer-chart-card__title">Audited Accounts — {AUDITED_SUMMARY.length} State Power &amp; Gas Companies</h3>
            <p className="grid-explorer-chart-card__sub">
              {totalYears} audited years, read from each company&apos;s own financial statements · latest year shown · <span className="text-primary font-semibold text-xs">Crore BDT, brackets are losses</span>
            </p>
          </div>
        </div>
        {[['Power', power], ['Gas', gas]].map(([title, list]) => (
          <div key={title as string} className="mt-4">
            <div className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider px-1 mb-1.5">{title as string}</div>
            <div className="grid-explorer-table-wrap grid-explorer-table-wrap--compact">
              <table className="grid-explorer-table grid-explorer-datatable">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Years held</th>
                    <th className="text-right">Revenue <GridProvenanceTag kind="P" /></th>
                    <th className="text-right">Net profit / (loss) <GridProvenanceTag kind="P" /></th>
                    <th className="text-right">Total assets <GridProvenanceTag kind="P" /></th>
                    <th>Auditor&apos;s opinion</th>
                  </tr>
                </thead>
                <tbody>
                  {(list as typeof AUDITED_SUMMARY).map((c) => (
                    <tr key={c.slug} className={cn('cursor-pointer', c.slug === slug && 'bg-primary/5')} onClick={() => setSlug(c.slug)}>
                      <td>
                        <button type="button" className="text-left font-semibold text-foreground hover:text-primary" onClick={() => setSlug(c.slug)} aria-pressed={c.slug === slug}>
                          {c.short}
                        </button>
                        <div className="text-[10px] text-muted-foreground">{c.sector.split('— ')[1]}</div>
                      </td>
                      <td className="tabular-nums whitespace-nowrap">{c.firstFy ? `${c.firstFy} – ${c.lastFy}` : '—'} <span className="text-muted-foreground">({c.years})</span></td>
                      <td className="text-right tabular-nums">{formatCrore(c.latest?.revenue)}</td>
                      <td className={cn('text-right tabular-nums', (c.latest?.netProfit ?? 0) < 0 && 'text-destructive')}>{formatCrore(c.latest?.netProfit)}</td>
                      <td className="text-right tabular-nums">{formatCrore(c.latest?.totalAssets)}</td>
                      <td className="whitespace-nowrap">{c.latest ? <><OpinionText o={c.latest.opinion} /> <span className="text-muted-foreground">FY {c.latest.fy}</span></> : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        <GridCardFooter>
          <span>Source: each company&apos;s audited financial statements, as published on its own website</span>
          <span>Two independent readings agree and the statement&apos;s own totals hold, or the figure is left out. Not independently audited by ESB PowerLine.</span>
        </GridCardFooter>
      </div>

      {/* 2 — the selected company */}
      <div className="grid-explorer-chart-card card">
        <div className="grid-explorer-chart-card__head grid-explorer-chart-card__head--border flex-wrap gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2 className="h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <h3 className="grid-explorer-chart-card__title">{summary?.name ?? slug}</h3>
              <p className="grid-explorer-chart-card__sub">
                {summary?.sector} · {ys.length ? `FY ${ys[0].fy} to FY ${ys[ys.length - 1].fy}` : '…'} · <span className="text-primary font-semibold text-xs">Revenue and net profit / (loss), Crore BDT</span>
              </p>
            </div>
          </div>
          <div className="w-full sm:w-80 sm:ml-auto">
            <CustomDropdown
              value={slug}
              onChange={(v) => { setSlug(v); setOpen(false); }}
              options={options}
              placeholder="Company"
              isOpen={open}
              setIsOpen={setOpen}
              dropdownRef={ddRef}
              icon={<Building2 className="h-3.5 w-3.5 text-primary shrink-0" />}
              prefixLabel="Company:"
              boundedList
              align="right"
            />
          </div>
        </div>

        {error ? (
          <p className="mt-4 text-xs text-muted-foreground">This company&apos;s record could not be loaded.</p>
        ) : !company ? (
          <div className="grid-explorer-chart-area grid-explorer-chart-area--lg mt-4"><div className="grid-explorer-skeleton" /></div>
        ) : (
          <>
            <div className="grid-explorer-chart-area grid-explorer-chart-area--lg mt-4 grid-explorer-chart-area--h-standard">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart role="img" aria-label={`${company.short} revenue and net profit by year, chart`} accessibilityLayer={false} data={chartData} margin={GRID_EXPLORER_CHART_MARGIN.topLegend}>
                  <CartesianGrid {...chartGridProps(chartTheme.gridStroke)} />
                  <XAxis dataKey="fy" tick={{ fontSize: 10, fill: chartTheme.axisTick }} axisLine={false} tickLine={false} />
                  <YAxis width={GRID_Y_AXIS_WIDTH.wide} tick={{ fontSize: 10, fill: chartTheme.axisTick }} axisLine={false} tickLine={false} tickMargin={4} tickFormatter={formatAxisCrore} />
                  <ReferenceLine y={0} stroke={chartTheme.axisTick} strokeOpacity={0.5} />
                  <Tooltip
                    cursor={{ fill: chartTheme.hoverFill, radius: 6 }}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const y = payload[0].payload.y as (typeof ys)[number];
                      const line = (k: 'revenue' | 'net_profit' | 'total_assets', label: string) => {
                        const f = y.figures[k];
                        return (
                          <div className="flex justify-between gap-3">
                            <span className="text-muted-foreground inline-flex items-center gap-1"><GridProvenanceTag kind="P" />{label}:</span>
                            <span className={cn('font-bold tabular-nums', f && f.crore < 0 ? 'text-destructive' : 'text-foreground')}>{f ? `${formatCrore(f.crore)} Cr` : 'Not printed'}</span>
                          </div>
                        );
                      };
                      return (
                        <div className="grid-hover-panel p-3.5 md:p-4 text-card-foreground text-xs md:text-sm leading-relaxed w-72 md:w-80 max-w-[calc(100vw-2rem)] select-none bg-card">
                          <div className="font-bold text-foreground border-b border-border/40 pb-1.5 mb-2 flex items-center justify-between gap-2">
                            <span>{company.short} FY {y.fy}</span>
                            <span className="text-[9px] md:text-[10px] uppercase font-bold text-emerald-500 tracking-wider">Audited</span>
                          </div>
                          <div className="space-y-1.5 text-[11px] md:text-xs">
                            {line('revenue', 'Revenue')}
                            {line('net_profit', 'Net profit / (loss)')}
                            {line('total_assets', 'Total assets')}
                          </div>
                          <div className="mt-2 pt-1.5 border-t border-border/20 text-[9px] md:text-[10px] text-muted-foreground">
                            {y.auditor ?? 'Auditor not legible'} · opinion <OpinionText o={y.opinion} />
                          </div>
                        </div>
                      );
                    }}
                  />
                  <GridRechartsLegend verticalAlign="top" height={36} wrapperStyle={{ fontSize: '11px' }} />
                  <Bar isAnimationActive={animate} dataKey="revenue" name="Revenue" fill={SERIES_COLORS.domesticGas} radius={[2, 2, 0, 0]} maxBarSize={22} />
                  <Bar isAnimationActive={animate} dataKey="netProfit" name="Net profit / (loss)" fill={SERIES_COLORS.powerBudget} radius={[2, 2, 0, 0]} maxBarSize={22}>
                    {chartData.map((d) => (
                      <Cell key={d.fy} fill={(d.netProfit ?? 0) < 0 ? chartTheme.fuel('HFO') : SERIES_COLORS.powerBudget} />
                    ))}
                  </Bar>
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <ChartDataTable
              caption={`${company.short} revenue and net profit by year, chart`}
              categoryHeader="Year"
              categories={chartData.map((d) => d.fy)}
              series={[
                { label: 'Revenue', unit: 'Cr Tk', values: chartData.map((d) => d.revenue) },
                { label: 'Net profit / (loss)', unit: 'Cr Tk', values: chartData.map((d) => d.netProfit) },
              ]}
            />

            {/* statements, year by year */}
            <div className="mt-6 text-[10px] uppercase font-bold text-muted-foreground tracking-wider px-1 mb-1.5">Audited statements · Crore BDT</div>
            <div className="grid-explorer-table-wrap grid-explorer-table-wrap--compact">
              <table className="grid-explorer-table grid-explorer-datatable">
                <thead>
                  <tr>
                    <th className="sticky left-0 bg-card z-[1]">Line</th>
                    {ys.map((y) => <th key={y.fy} className="text-right whitespace-nowrap">FY {y.fy}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={cn((r.key === 'net_profit' || r.key === 'total_assets') && 'font-semibold')}>
                      <td className="sticky left-0 bg-card z-[1] whitespace-nowrap">{r.label} <GridProvenanceTag kind="P" /></td>
                      {ys.map((y) => {
                        const f = y.figures[r.key];
                        return (
                          <td key={y.fy} className={cn('text-right tabular-nums whitespace-nowrap', f && f.crore < 0 && 'text-destructive')}
                            title={f ? `Printed as “${f.label ?? r.label}”: ${f.raw} (${y.unitAsPrinted ?? 'Taka'}) · page ${f.page ?? '?'} · read by ${f.method}` : 'Not printed in this year’s statements'}>
                            {formatCrore(f?.crore)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="sticky left-0 bg-card z-[1] whitespace-nowrap">Auditor&apos;s opinion</td>
                    {ys.map((y) => <td key={y.fy} className="text-right whitespace-nowrap" title={y.opinionBasis ?? ''}><OpinionText o={y.opinion} /></td>)}
                  </tr>
                  <tr>
                    <td className="sticky left-0 bg-card z-[1] whitespace-nowrap">Report</td>
                    {ys.map((y) => (
                      <td key={y.fy} className="text-right whitespace-nowrap">
                        {y.pdfUrl ? <a href={y.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">PDF</a> : '—'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">Hover a figure for the line as printed, the raw amount and its page. Hover an opinion for the auditor&apos;s stated basis.</p>

            {/* technical / operating */}
            {opRows.length > 0 && (
              <>
                <div className="mt-6 flex items-center gap-1.5 text-[10px] uppercase font-bold text-muted-foreground tracking-wider px-1 mb-1.5">
                  <Gauge className="h-3.5 w-3.5" /> Technical &amp; operating figures, as printed in the annual report
                </div>
                <div className="grid-explorer-table-wrap grid-explorer-table-wrap--compact">
                  <table className="grid-explorer-table grid-explorer-datatable">
                    <thead>
                      <tr>
                        <th className="sticky left-0 bg-card z-[1]">Measure</th>
                        {ys.map((y) => <th key={y.fy} className="text-right whitespace-nowrap">FY {y.fy}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {opRows.map(({ k, unit }) => (
                        <tr key={`${k}|${unit ?? ''}`}>
                          <td className="sticky left-0 bg-card z-[1] whitespace-nowrap">{opLabel(k)} {unit ? <span className="text-muted-foreground">({unit})</span> : null} <GridProvenanceTag kind="P" /></td>
                          {ys.map((y) => {
                            const f = y.operating?.[k];
                            const hit = f && (f.unit ?? null) === unit ? f : null;
                            return (
                              <td key={y.fy} className="text-right tabular-nums whitespace-nowrap"
                                title={hit ? `${hit.label ? `Printed as “${hit.label}”` : ''}${hit.raw ? `: ${hit.raw}` : ''}${hit.page ? ` · page ${hit.page}` : ''}${hit.confirm ? ` · confirmed by ${hit.confirm}` : ''}` : 'Not printed in this unit this year'}>
                                {hit ? fmtOp(hit.value) : '—'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {/* notes */}
            <details className="mt-5 px-1 text-[11px] text-muted-foreground">
              <summary className="cursor-pointer font-semibold text-foreground">Auditor, opinion basis and notes, year by year</summary>
              <ol className="mt-2 space-y-2.5">
                {[...ys].reverse().map((y) => (
                  <li key={y.fy} className="border-t border-border/40 pt-2">
                    <div><strong className="text-foreground">FY {y.fy}</strong> · {y.auditor ?? 'Auditor not legible'} · <OpinionText o={y.opinion} />{y.opinionPage ? ` (page ${y.opinionPage})` : ''} · arithmetic checks {y.checks.filter((c) => c.ok).length}/{y.checks.length}</div>
                    {y.opinionBasis ? <div className="mt-0.5">{y.opinionBasis}</div> : null}
                    {y.notes.length ? <ul className="mt-0.5 list-disc pl-4">{y.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
                  </li>
                ))}
                {withheldYears.map((y) => (
                  <li key={y.fy} className="border-t border-border/40 pt-2">
                    <strong className="text-foreground">FY {y.fy}</strong> · {y.status === 'no-statements' ? 'the published file carries no audited statements' : 'could not be read to the standard'}{y.notes[0] ? ` — ${y.notes[0]}` : ''}
                  </li>
                ))}
              </ol>
            </details>

            <GridCardFooter>
              <span>Source: {company.name}, audited financial statements and annual reports — each year links its own PDF above</span>
              <span>Figures as printed, converted to crore by the unit on that page. Operating figures confirmed by a second printing or the table&apos;s own arithmetic. Not independently audited.</span>
            </GridCardFooter>
          </>
        )}
      </div>
    </div>
  );
}
