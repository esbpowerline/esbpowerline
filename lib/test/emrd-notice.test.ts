import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildOilCardModel } from '@/lib/data/oil/oil-card';
import { EMRD_FUEL_MONTHS } from '@/lib/data/tariff/administered-prices';
import {
  isFuelPriceTitle,
  monthOfTitle,
  parseBpcPrices,
  parseMemoText,
  parseNoticeList,
  reasonsToHold,
} from '@/lib/data/tariff/emrd-notice';
import { fuelRecord, type StoredFuelNotice } from '@/lib/data/tariff/fuel-notices';

/**
 * The real documents: EMRD's memos for October, November and December 2026 and
 * its gazette of 20 Sep (text layers as pymupdf reads them), the ministry's
 * notice list and BPC's price table as served on 20 Dec 2026.
 */
const fixture = (name: string) => readFileSync(path.join(process.cwd(), 'lib/test/fixtures/emrd', name), 'utf8');
const HELD = { 'diesel-bpc': 135, 'octane-bpc': 165, 'petrol-bpc': 160, 'kerosene-bpc': 155 };
const listed = parseNoticeList(fixture('notices.html'));
const december = listed.find((n) => n.issuedOn === '2026-11-30')!;
const bpc = parseBpcPrices(fixture('bpc.html'))!;
const decText = fixture('memo-2026-12.txt');
const ctx = { held: HELD, ruledMonths: ['2026-09', '2026-10', '2026-11'], bpc };

describe("the ministry's list", () => {
  it('finds the fuel-price memos with their dates and PDFs, and nothing else', () => {
    const price = listed.filter((n) => isFuelPriceTitle(n.title));
    expect(price.map((n) => [n.issuedOn, monthOfTitle(n.title)])).toEqual([
      ['2026-11-30', '2026-12'],
      ['2026-10-29', '2026-11'],
    ]);
    const onFile = EMRD_FUEL_MONTHS.map((m) => m.instrument.sourceUrl);
    expect(price.every((n) => onFile.includes(n.pdfUrl))).toBe(true);
  });

  it('reads every month name, in either spelling', () => {
    expect(monthOfTitle('জানুয়ারি ২০২৭ মাসে জ্বালানি তেল')).toBe('2027-01');
    expect(monthOfTitle('জানুয়ারী ২০২৭ মাসে জ্বালানি তেল'.normalize('NFD'))).toBe('2027-01');
    expect(monthOfTitle('ফেব্রুয়ারি, ২০২৭ মাসে')).toBe('2027-02');
    expect(monthOfTitle('মে ২০২৭ মাসে')).toBe('2027-05');
    expect(monthOfTitle('জ্বালানি তেলের মূল্য পুনর্নির্ধারণ')).toBeNull();
  });
});

describe('a memo', () => {
  it.each([
    ['memo-2026-12.txt', '28.00.0000.000.026.35.0116.24.528', '2026-11-30'],
    ['memo-2026-11.txt', '28.00.0000.000.026.35.0116.24.499', '2026-10-29'],
    ['memo-2026-10.txt', '28.00.0000.000.026.35.0116.24.452', '2026-09-30'],
  ])('%s reads as the person read it', (file, memoNo, signedOn) => {
    expect(parseMemoText(fixture(file))).toEqual({
      memoNo,
      signedOn,
      prices: HELD,
      unchanged: true,
      fromDay: 1,
      fromYear: 2026,
      fromSubjectMonth: true,
    });
  });

  it('is confirmed when it keeps the held prices for its month', () => {
    expect(reasonsToHold(december, parseMemoText(decText), ctx)).toEqual([]);
    expect(reasonsToHold(december, parseMemoText(decText), { ...ctx, bpc: null })).toEqual([]);
  });

  it('is held when anything about it is not what it should be', () => {
    const hold = (text: string, over = {}) => reasonsToHold(december, parseMemoText(text), { ...ctx, ...over }).join('; ');
    expect(hold(decText.replace('১৩৫.০০', '১৪৫.০০'))).toContain('not the ones held');
    expect(hold(decText.replace('১৬৫.০০ টাকা', '১৬৫ টাকা'))).toContain('four prices did not read');
    expect(hold(decText.replace('অপিরবিত', 'পিরবিত'))).toContain('does not say the prices are unchanged');
    expect(hold(decText.replace('আগামী ০১', 'আগামী ১৫'))).toContain('in force from the 1st');
    expect(hold(decText.replace('৩০-১১-২০২৬', '২৯-১১-২০২৬'))).toContain('signature date');
    expect(hold(decText, { ruledMonths: ['2026-12'] })).toContain('already has a notice');
    expect(hold(decText, { bpc: { ...bpc, prices: { ...HELD, 'diesel-bpc': 140 } } })).toContain("BPC's page");
    expect(hold(fixture('memo-2026-11.txt'))).toContain('signature date');
  });

  it('never confirms a gazette it cannot read', () => {
    const memo = parseMemoText(fixture('gazette-2026-09-20.txt'));
    expect(memo).toMatchObject({ memoNo: null, prices: null, unchanged: false });
  });
});

describe("BPC's table", () => {
  it('gives the four prices and the day they began, and not jet fuel', () => {
    expect(bpc).toEqual({ prices: HELD, effectiveFrom: '2026-09-21' });
    expect(parseBpcPrices(fixture('bpc.html').replace('অকটেন', 'অন্য'))).toBeNull();
  });
});

describe('the card, with what the Pi stored', () => {
  const january: StoredFuelNotice = {
    key: 'https://example.gov.bd/january.pdf',
    state: 'confirmed',
    month: '2027-01',
    memoNo: '28.00.0000.000.026.35.0116.24.560',
    issuedOn: '2026-12-31',
    effectiveFrom: '2027-01-01',
    prices: HELD,
  };
  const chip = (day: string, notices: StoredFuelNotice[]) => buildOilCardModel([], { day, notices }).pump.chip;

  it('takes the month from a confirmed memo, without a release', () => {
    expect(chip('2027-01-01', [])).toBe('EMRD · December rate · awaiting January notice');
    expect(chip('2027-01-01', [january])).toBe('EMRD · January rate');
    expect(chip('2026-12-31', [january])).toBe('EMRD · December rate');
    const m = buildOilCardModel([], { day: '2027-01-05', notices: [january] });
    expect(m.pump.instrument).toEqual({
      reference: 'EMRD memo on January 2027 fuel prices, 31 December 2026',
      memoNo: january.memoNo,
      effectiveFrom: '2027-01-01',
    });
    expect(m.pump.tiles.every((t) => t.state === 'unchanged' && t.since === '21 Sep')).toBe(true);
  });

  it('keeps waiting on a held memo, and says so for a change inside a month', () => {
    expect(chip('2027-01-01', [{ ...january, state: 'held' }])).toBe('EMRD · December rate · awaiting January notice');
    const change: StoredFuelNotice = { ...january, key: 'bpc:2027-01-11', state: 'held', month: null, memoNo: null, effectiveFrom: '2027-01-11' };
    expect(chip('2027-01-10', [january, change])).toBe('EMRD · January rate');
    expect(chip('2027-01-11', [january, change])).toBe('EMRD · January rate · awaiting price-change notice');
    expect(chip('2027-01-11', [january, { ...change, state: 'cleared' }])).toBe('EMRD · January rate');
  });

  it('never lets a stored row replace the code or bring an old price back', () => {
    const fake = { ...january, month: '2026-12', effectiveFrom: '2026-12-01', prices: { ...HELD, 'diesel-bpc': 1 } };
    expect(fuelRecord([fake]).months).toEqual(EMRD_FUEL_MONTHS);
    expect(fuelRecord([{ ...january, prices: { ...HELD, 'diesel-bpc': 1 } }]).months).toEqual(EMRD_FUEL_MONTHS);
  });
});
