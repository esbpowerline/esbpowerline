/**
 * EMRD's monthly fuel-price memo → FuelPriceNotice, several times a day on the Pi.
 *
 *   npx tsx scripts/ingest-emrd-fuel.ts            # read, judge, store
 *   npx tsx scripts/ingest-emrd-fuel.ts --dry-run  # read and judge, store nothing
 *
 * Reads the ministry's notice list and BPC's table of selling prices. A memo
 * that keeps the held prices unchanged, with every figure restated and equal,
 * is stored as confirmed and the fuel card has its month at once, without a
 * deploy. Everything else about fuel prices is stored as held with the reason,
 * and the card says it is waiting (lib/data/tariff/emrd-notice.ts has the rule).
 *
 * A held notice is closed by a person: read the document, add the instrument to
 * lib/data/tariff/administered-prices.ts and evidence/fuel/manifest.json, release.
 *
 * Lines starting `NOTIFY<tab>level<tab>subject<tab>body` are for pi-fuel.sh,
 * which sends them on. Exit 1 when the ministry's list could not be read.
 *
 * Environment: ESB_PYTHON (an interpreter with pymupdf), ESB_EMRD_ARCHIVE (where
 * the PDFs are kept; a temporary folder when unset).
 */
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { EMRD_FUEL_MONTHS } from '../lib/data/tariff/administered-prices';
import {
  isFuelPriceTitle,
  monthOfTitle,
  parseBpcPrices,
  parseMemoText,
  parseNoticeList,
  reasonsToHold,
  samePrices,
  type BpcPrices,
  type FuelPrices,
  type ListedNotice,
} from '../lib/data/tariff/emrd-notice';
import { fuelRecord, type StoredFuelNotice } from '../lib/data/tariff/fuel-notices';
import { createScriptPrismaClient } from '../prisma/client';

const LIST = 'https://emrd.gov.bd/pages/notices?page=1&page_size=20';
const BPC = 'https://bpc.gov.bd/pages/static-pages/6922ddb6933eb65569e15fbc';
const UA = 'Mozilla/5.0 (X11; Linux aarch64) esbpowerline-ingest';
const DRY = process.argv.includes('--dry-run');
const MAX_BYTES = 10 * 1024 * 1024;

const notify = (level: 'info' | 'warn' | 'error', subject: string, body: string) =>
  console.log(['NOTIFY', level, subject, body].map((s) => s.replace(/[\t\r\n]+/g, ' ')).join('\t'));

const officialHost = (host: string) => host.endsWith('.gov.bd') || host.endsWith('.oraclecloud15.com');

/** GET with the certificate checked. Redirects stay on https and on the government's own hosts. */
function get(url: string, ca?: string[], hops = 0): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !officialHost(u.hostname)) return reject(new Error(`refused address ${u.origin}`));
    const req = https.get(u, { headers: { 'user-agent': UA }, ca, signal: AbortSignal.timeout(45_000) }, (res) => {
      const { statusCode = 0, headers } = res;
      if (statusCode >= 300 && statusCode < 400 && headers.location) {
        res.resume();
        if (hops >= 3) return reject(new Error('too many redirects'));
        return resolve(get(new URL(headers.location, u).href, ca, hops + 1));
      }
      if (statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${statusCode} from ${u.hostname}`));
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BYTES) req.destroy(new Error('answer too large'));
        else parts.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(parts)));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

/**
 * bpc.gov.bd leaves its intermediate certificate out. A browser fetches it from
 * the address the certificate names; so does this, and accepts it only when a
 * root Node already trusts signed it. Verification is never turned off for the
 * page itself.
 */
async function withMissingIssuer(host: string): Promise<string[]> {
  const leaf = await new Promise<X509Certificate>((resolve, reject) => {
    const s = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: 15_000 }, () => {
      const raw = s.getPeerCertificate(false)?.raw;
      s.destroy();
      if (raw) resolve(new X509Certificate(raw));
      else reject(new Error('no certificate'));
    });
    s.on('timeout', () => s.destroy(new Error('timed out')));
    s.on('error', reject);
  });
  const at = /CA Issuers - URI:(http:\/\/\S+)/.exec(leaf.infoAccess ?? '')?.[1];
  if (!at) throw new Error('the certificate names no issuer address');
  const der = await new Promise<Buffer>((resolve, reject) => {
    http
      .get(at, { signal: AbortSignal.timeout(15_000) }, (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > 64 * 1024) res.destroy(new Error('issuer too large'));
          else parts.push(c);
        });
        res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(parts)) : reject(new Error(`issuer HTTP ${res.statusCode}`))));
        res.on('error', reject);
      })
      .on('error', reject);
  });
  const issuer = new X509Certificate(der);
  const signs = (by: X509Certificate, cert: X509Certificate) => cert.checkIssued(by) && cert.verify(by.publicKey);
  const rooted = tls.rootCertificates.some((pem) => signs(new X509Certificate(pem), issuer));
  if (!signs(issuer, leaf) || !rooted) throw new Error('the issuer does not lead to a trusted root');
  return [...tls.rootCertificates, issuer.toString()];
}

async function readBpc(): Promise<BpcPrices | null> {
  try {
    let page: Buffer;
    try {
      page = await get(BPC);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') throw e;
      page = await get(BPC, await withMissingIssuer(new URL(BPC).hostname));
    }
    const read = parseBpcPrices(page.toString('utf8'));
    console.log(read ? `bpc: ${Object.values(read.prices).join(' / ')} from ${read.effectiveFrom}` : 'bpc: the price table did not read');
    return read;
  } catch (e) {
    console.log(`bpc: not reached (${e instanceof Error ? e.message : e})`);
    return null;
  }
}

async function readMemo(n: ListedNotice): Promise<{ text: string; sha256: string }> {
  const pdf = await get(n.pdfUrl);
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF');
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  const dir = process.env.ESB_EMRD_ARCHIVE || mkdtempSync(path.join(tmpdir(), 'emrd-'));
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `emrd-${n.issuedOn}-${sha256.slice(0, 12)}.pdf`);
  writeFileSync(file, pdf);
  const text = execFileSync(process.env.ESB_PYTHON || 'python3', [path.join(__dirname, 'pdf_page_text.py'), file], {
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, PYTHONUTF8: '1' },
  });
  return { text, sha256 };
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const columns = (p: FuelPrices | null) => ({
  diesel: p?.['diesel-bpc'] ?? null,
  octane: p?.['octane-bpc'] ?? null,
  petrol: p?.['petrol-bpc'] ?? null,
  kerosene: p?.['kerosene-bpc'] ?? null,
});

async function main() {
  const now = new Date();
  const dhaka = new Date(now.getTime() + 6 * 3_600_000);
  const today = isoOf(dhaka);
  const prisma = createScriptPrismaClient();
  try {
    const rows = await prisma.fuelPriceNotice.findMany();
    const stored: StoredFuelNotice[] = rows.map((r) => ({
      key: r.key,
      state: r.state as StoredFuelNotice['state'],
      month: r.month,
      memoNo: r.memoNo,
      issuedOn: isoOf(r.issuedOn),
      effectiveFrom: isoOf(r.effectiveFrom),
      prices:
        r.diesel && r.octane && r.petrol && r.kerosene
          ? {
              'diesel-bpc': Number(r.diesel),
              'octane-bpc': Number(r.octane),
              'petrol-bpc': Number(r.petrol),
              'kerosene-bpc': Number(r.kerosene),
            }
          : null,
    }));
    const before = new Map(stored.map((s) => [s.key, s.state]));

    const save = async (
      n: StoredFuelNotice,
      more: { title: string; reason: string | null; sha256: string | null; bpcAgreed: boolean | null },
    ) => {
      const i = stored.findIndex((s) => s.key === n.key);
      if (i < 0) stored.push(n);
      else stored[i] = n;
      if (DRY) return;
      const data = {
        state: n.state,
        month: n.month,
        memoNo: n.memoNo,
        issuedOn: day(n.issuedOn),
        effectiveFrom: day(n.effectiveFrom),
        ...columns(n.prices),
        ...more,
        checkedAt: now,
      };
      await prisma.fuelPriceNotice.upsert({ where: { key: n.key }, create: { key: n.key, ...data }, update: data });
    };

    const bpc = await readBpc();
    const listed = parseNoticeList((await get(LIST)).toString('utf8'));
    if (!listed.length) throw new Error("the ministry's notice list did not read");
    console.log(`emrd: ${listed.length} notices listed, newest ${listed[0].issuedOn}`);

    // Newer than the last instrument a person read; oldest first, so two
    // months posted close together are taken in order.
    const lastRead = EMRD_FUEL_MONTHS.at(-1)!.instrument;
    const due = listed
      .filter((n) => isFuelPriceTitle(n.title) && n.issuedOn >= lastRead.issuedOn)
      .filter((n) => !EMRD_FUEL_MONTHS.some((m) => m.instrument.sourceUrl === n.pdfUrl))
      .filter((n) => before.get(n.pdfUrl) !== 'confirmed')
      .sort((a, b) => a.issuedOn.localeCompare(b.issuedOn));

    for (const n of due) {
      const { months } = fuelRecord(stored);
      const held = months.at(-1)!.prices;
      const month = monthOfTitle(n.title);
      let why: string[];
      let sha256: string | null = null;
      let memo: ReturnType<typeof parseMemoText> | null = null;
      try {
        const doc = await readMemo(n);
        sha256 = doc.sha256;
        memo = parseMemoText(doc.text);
        why = reasonsToHold(n, memo, { held, ruledMonths: months.map((m) => m.month), bpc });
      } catch (e) {
        why = [`the document could not be read (${e instanceof Error ? e.message : e})`];
      }
      const first = month ? `${month}-01` : n.issuedOn;
      const ok = why.length === 0;
      await save(
        {
          key: n.pdfUrl,
          state: ok ? 'confirmed' : 'held',
          month,
          memoNo: memo?.memoNo ?? null,
          issuedOn: n.issuedOn,
          effectiveFrom: first > n.issuedOn ? first : n.issuedOn,
          prices: memo?.prices ?? null,
        },
        { title: n.title, reason: ok ? null : why.join('; '), sha256, bpcAgreed: bpc ? samePrices(bpc.prices, held) : null },
      );
      console.log(`  ${n.issuedOn} ${month ?? '(no month)'} ${ok ? 'confirmed' : `held: ${why.join('; ')}`}`);
      if (ok) notify('info', `fuel card: ${month} notice confirmed`, `Memo ${memo!.memoNo}: prices unchanged.`);
      else if (before.get(n.pdfUrl) !== 'held') {
        notify('warn', 'fuel card: a price notice needs you', `${n.issuedOn}, ${n.title}. ${why.join('; ')}. ${n.pdfUrl}`);
      }
    }

    // BPC's table moves with every price change, whatever form the notice took.
    if (bpc) {
      const { months } = fuelRecord(stored);
      const current = months.at(-1)!;
      const open = stored.filter((s) => s.key.startsWith('bpc:') && s.state === 'held');
      if (samePrices(bpc.prices, current.prices)) {
        for (const s of open) {
          await save({ ...s, state: 'cleared' }, { title: 'BPC price table', reason: null, sha256: null, bpcAgreed: true });
        }
      } else {
        const from = bpc.effectiveFrom > current.instrument.effectiveFrom ? bpc.effectiveFrom : today;
        const figures = Object.values(bpc.prices).join(' / ');
        if (!open.some((s) => s.prices && samePrices(s.prices, bpc.prices))) {
          await save(
            { key: `bpc:${from}:${figures.replace(/ /g, '')}`, state: 'held', month: null, memoNo: null, issuedOn: today, effectiveFrom: from, prices: bpc.prices },
            { title: 'BPC price table', reason: 'BPC shows prices that are not the ones held', sha256: null, bpcAgreed: false },
          );
          notify('warn', 'fuel card: BPC shows new pump prices', `${figures} (diesel, kerosene, octane, petrol order as on ${BPC}), in force from ${from}. The card waits until the notice is added.`);
        }
      }
    }

    const { months, openFrom } = fuelRecord(stored);
    const thisMonth = today.slice(0, 7);
    const ruled = months.some((m) => m.month === thisMonth);
    console.log(`${thisMonth}: ${ruled ? 'on file' : 'NOT on file'}${openFrom.length ? `; ${openFrom.length} notice(s) waiting for a person` : ''}`);
    // Once a day, from the 2nd: the memo normally comes out before the month begins.
    if (!ruled && Number(today.slice(8)) >= 2 && dhaka.getUTCHours() === 11) {
      notify('warn', `fuel card: no ${thisMonth} notice yet`, `Nothing confirmed for this month on ${LIST}. The fuel card is waiting.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
