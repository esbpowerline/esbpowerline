import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import {
  AUDITED_COMPANIES,
  FIGURE_ROWS,
  companyBySlug,
  statementYears,
  formatCrore,
  opinionLabel,
  type AuditedYear,
} from '@/lib/data/companies/audited-accounts';

export const dynamic = 'force-static';
export const dynamicParams = false;

export function generateStaticParams() {
  return AUDITED_COMPANIES.map((c) => ({ company: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const c = companyBySlug(company);
  if (!c) return {};
  return {
    title: `${c.short} audited accounts — revenue, profit, assets, auditor’s opinion`,
    description: `${c.name}: audited figures for every year it has published, read from its own financial statements, with links to the original reports.`,
    alternates: { canonical: `/annual-reports/${c.slug}` },
  };
}

/** Net profit by year as plain bars on a zero line; losses hang below it. */
function ProfitBars({ years }: { years: AuditedYear[] }) {
  const pts = years.map((y) => ({ fy: y.fy, v: y.figures.net_profit?.crore ?? null }));
  const vals = pts.map((p) => p.v).filter((v): v is number => v != null);
  if (vals.length < 2) return null;
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const W = 720, H = 180, pad = 22;
  const span = max - min || 1;
  const y0 = pad + ((max - 0) / span) * (H - pad * 2);
  const bw = (W - 40) / pts.length;
  return (
    <figure className="mt-6">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-3xl" role="img" aria-label="Net profit or loss by year, crore taka">
        <line x1={0} x2={W} y1={y0} y2={y0} stroke="currentColor" strokeOpacity={0.4} />
        {pts.map((p, i) => {
          if (p.v == null) return null;
          const h = (Math.abs(p.v) / span) * (H - pad * 2);
          const x = 20 + i * bw + bw * 0.2;
          return (
            <g key={p.fy}>
              <rect x={x} width={bw * 0.6} y={p.v >= 0 ? y0 - h : y0} height={Math.max(h, 1)}
                className={p.v >= 0 ? 'fill-primary' : 'fill-destructive'} />
              <text x={x + bw * 0.3} y={H - 4} textAnchor="middle" className="fill-muted-foreground" fontSize={10}>{p.fy.slice(2)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="text-xs text-muted-foreground">Net profit / (loss), crore taka, as audited each year.</figcaption>
    </figure>
  );
}

export default async function CompanyAccounts({ params }: { params: Promise<{ company: string }> }) {
  const { company } = await params;
  const c = companyBySlug(company);
  if (!c) notFound();
  const ys = statementYears(c);
  const others = c.years.filter((y) => !ys.includes(y));
  const shownRows = FIGURE_ROWS.filter((r) => ys.some((y) => y.figures[r.key]));

  return (
    <main className="container container--shell py-10">
      <Breadcrumbs crumbs={[{ name: 'Audited Accounts', path: '/annual-reports' }, { name: c.short, path: `/annual-reports/${c.slug}` }]} />
      <header className="max-w-3xl border-b border-border pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">{c.sector}</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">{c.name}</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Audited statements, {ys.length ? `FY ${ys[0].fy} to FY ${ys[ys.length - 1].fy}` : 'none held'} · crore taka · brackets are losses
        </p>
      </header>

      <ProfitBars years={ys} />

      {ys.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">The figures</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr className="border-b-2 border-foreground/80 text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="sticky left-0 bg-background py-2 pr-6 text-left font-semibold">Crore taka</th>
                  {ys.map((y) => (
                    <th key={y.fy} className="py-2 pl-4 text-right font-semibold whitespace-nowrap">FY {y.fy}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r, i) => (
                  <tr key={r.key} className={`border-b border-border/50 ${r.key === 'net_profit' || r.key === 'total_assets' ? 'font-semibold' : ''} ${i > 0 && r.group !== shownRows[i - 1].group ? 'border-t-2 border-t-border' : ''}`}>
                    <th scope="row" className="sticky left-0 bg-background py-2 pr-6 text-left font-medium whitespace-nowrap">{r.label}</th>
                    {ys.map((y) => {
                      const f = y.figures[r.key];
                      return (
                        <td key={y.fy} className={`py-2 pl-4 text-right tabular-nums whitespace-nowrap ${f && f.crore < 0 ? 'text-destructive' : ''}`}
                          title={f ? `Printed as “${f.label ?? r.label}”: ${f.raw} (${y.unitAsPrinted ?? 'Taka'}) · page ${f.page ?? '?'} · read by ${f.method}` : 'Not printed in this year’s statements'}>
                          {formatCrore(f?.crore)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Hover a figure for the line as printed, the raw amount and the page.</p>
        </section>
      )}

      <section className="mt-10">
        <h2 className="text-lg font-semibold">Auditor, opinion and source, year by year</h2>
        <ol className="mt-3 divide-y divide-border/60 border-y border-border/60">
          {[...ys].reverse().map((y) => {
            const passed = y.checks.filter((k) => k.ok).length;
            return (
              <li key={y.fy} className="grid gap-1 py-3 text-sm md:grid-cols-[7rem_1fr_auto] md:gap-6">
                <div className="font-semibold tabular-nums">FY {y.fy}</div>
                <div>
                  <div>{y.auditor ?? 'Auditor not legible in the report'}</div>
                  <div className="text-xs text-muted-foreground">
                    Opinion: <span className={y.opinion === 'qualified' || y.opinion === 'adverse' || y.opinion === 'disclaimer' ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-foreground'}>{opinionLabel(y.opinion)}</span>
                    {y.opinionPage ? ` (page ${y.opinionPage})` : ''}
                    {y.opinionBasis ? <> — {y.opinionBasis}</> : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    Arithmetic checks: {passed} of {y.checks.length} hold{y.status === 'flagged' ? ' · flagged, see notes' : ''}
                    {y.notes.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer">Notes ({y.notes.length})</summary>
                        <ul className="mt-1 list-disc pl-5">{y.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                      </details>
                    )}
                  </div>
                </div>
                <div className="text-xs md:text-right">
                  {y.pdfUrl ? <a href={y.pdfUrl} className="text-primary hover:underline" target="_blank" rel="noopener noreferrer">Original report (PDF)</a> : null}
                  {y.sourcePageUrl ? <div><a href={y.sourcePageUrl} className="text-muted-foreground hover:underline" target="_blank" rel="noopener noreferrer">Where it is published</a></div> : null}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      {others.length > 0 && (
        <section className="mt-8 text-xs text-muted-foreground">
          <h2 className="text-sm font-semibold text-foreground">Reports held without usable statements</h2>
          <ul className="mt-2 list-disc pl-5">
            {others.map((y) => (
              <li key={y.fy}>FY {y.fy}: {y.status === 'no-statements' ? 'the file carries no audited statements' : 'could not be read to the standard above'}{y.notes[0] ? ` — ${y.notes[0]}` : ''}</li>
            ))}
          </ul>
        </section>
      )}

      <p className="mt-10 text-xs text-muted-foreground">
        <Link href="/annual-reports" className="text-primary hover:underline">All companies</Link>
      </p>
    </main>
  );
}
