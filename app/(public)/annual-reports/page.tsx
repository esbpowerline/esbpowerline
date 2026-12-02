import Link from 'next/link';
import { Breadcrumbs } from '@/components/shared/Breadcrumbs';
import {
  AUDITED_COMPANIES,
  statementYears,
  formatCrore,
  opinionLabel,
  type AuditedCompany,
} from '@/lib/data/companies/audited-accounts';

export const dynamic = 'force-static';

export const metadata = {
  title: 'Audited Accounts — Bangladesh power & gas companies',
  description:
    'Revenue, profit or loss, assets and the auditor’s opinion for 24 state power and gas companies, read from their own audited financial statements, with links to every original report.',
  alternates: { canonical: '/annual-reports' },
};

function latest(c: AuditedCompany) {
  const ys = statementYears(c);
  return ys[ys.length - 1];
}

function Row({ c }: { c: AuditedCompany }) {
  const ys = statementYears(c);
  const y = latest(c);
  const np = y?.figures.net_profit?.crore;
  return (
    <tr className="border-b border-border/50 align-baseline">
      <th scope="row" className="py-3 pr-4 text-left font-medium">
        <Link href={`/annual-reports/${c.slug}`} className="hover:underline underline-offset-4">
          {c.short}
        </Link>
        <div className="text-xs font-normal text-muted-foreground">{c.name}</div>
      </th>
      <td className="py-3 pr-4 text-xs text-muted-foreground whitespace-nowrap">{c.sector.split('— ')[1]}</td>
      <td className="py-3 pr-4 tabular-nums whitespace-nowrap">
        {ys.length ? `${ys[0].fy} – ${y.fy}` : '—'}
        <div className="text-xs text-muted-foreground">{ys.length} {ys.length === 1 ? 'year' : 'years'}</div>
      </td>
      <td className="py-3 pr-4 text-right tabular-nums">{formatCrore(y?.figures.revenue?.crore)}</td>
      <td className={`py-3 pr-4 text-right tabular-nums ${np != null && np < 0 ? 'text-destructive' : ''}`}>{formatCrore(np)}</td>
      <td className="py-3 pr-4 text-right tabular-nums">{formatCrore(y?.figures.total_assets?.crore)}</td>
      <td className="py-3 text-xs whitespace-nowrap">{y ? opinionLabel(y.opinion) : '—'}</td>
    </tr>
  );
}

export default function AnnualReportsIndex() {
  const power = AUDITED_COMPANIES.filter((c) => c.sector.startsWith('Power'));
  const gas = AUDITED_COMPANIES.filter((c) => c.sector.startsWith('Gas'));
  const totalYears = AUDITED_COMPANIES.reduce((a, c) => a + statementYears(c).length, 0);
  return (
    <main className="container container--shell py-10">
      <Breadcrumbs crumbs={[{ name: 'Audited Accounts', path: '/annual-reports' }]} />
      <header className="max-w-3xl border-b border-border pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Data verification</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Audited accounts of the power and gas companies</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {AUDITED_COMPANIES.length} state companies, {totalYears} audited years, read from each company’s own
          financial statements — the pages that follow the independent auditor’s report. Every figure links back to
          the report it came from. Amounts in crore taka; brackets are losses.
        </p>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          <strong className="text-foreground">How a figure gets here.</strong> Two independent readings must agree —
          two text engines, or for scanned reports two OCR passes — and the statement’s own arithmetic must hold
          (lines summing to the printed total, assets = liabilities + equity, profit before tax − tax = net profit).
          A line the company did not print is shown as a dash, never as zero.
        </p>
      </header>

      {[['Power', power], ['Gas', gas]].map(([title, list]) => (
        <section key={title as string} className="mt-10">
          <h2 className="text-lg font-semibold">{title as string}</h2>
          <p className="text-xs text-muted-foreground">Latest audited year shown</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b-2 border-foreground/80 text-left text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="py-2 pr-4 font-semibold">Company</th>
                  <th className="py-2 pr-4 font-semibold">Activity</th>
                  <th className="py-2 pr-4 font-semibold">Audited years held</th>
                  <th className="py-2 pr-4 text-right font-semibold">Revenue</th>
                  <th className="py-2 pr-4 text-right font-semibold">Net profit / (loss)</th>
                  <th className="py-2 pr-4 text-right font-semibold">Total assets</th>
                  <th className="py-2 font-semibold">Auditor’s opinion</th>
                </tr>
              </thead>
              <tbody>
                {(list as AuditedCompany[]).map((c) => (
                  <Row key={c.slug} c={c} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <p className="mt-10 max-w-3xl text-xs leading-relaxed text-muted-foreground">
        Years a company does not publish online are listed as gaps on its page, not estimated. BPDB’s cost-head
        breakdown and the sector charts remain on <Link href="/annual-reports/financials" className="text-primary hover:underline">Sector Financials</Link>.
      </p>
    </main>
  );
}
