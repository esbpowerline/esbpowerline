"""Build lib/data/companies/audited-accounts.json from the extracted audited statements.

Input: ~/esb-annual-reports/extracted/<slug>/<slug>_FY<yyyy-yy>.json (see that folder's
SCHEMA.md). Each figure there was read by two engines, or by OCR passes plus an
arithmetic tie in the statement itself; nothing is inferred. This script only
reshapes: it drops local file paths, keeps the publisher's own PDF URL, and
rounds crore to two places for display while keeping the raw printed string.

Usage: python -I scripts/build_company_accounts.py <extracted-dir> public/data/company-accounts lib/data/companies/audited-accounts-summary.json
"""
import glob, json, os, sys

COMPANIES = {
    # slug: (display name, short, sector)
    'bpdb': ('Bangladesh Power Development Board', 'BPDB', 'Power — single buyer & generation'),
    'apscl': ('Ashuganj Power Station Company Ltd.', 'APSCL', 'Power — generation'),
    'egcb': ('Electricity Generation Company of Bangladesh Ltd.', 'EGCB', 'Power — generation'),
    'nwpgcl': ('North-West Power Generation Company Ltd.', 'NWPGCL', 'Power — generation'),
    'rpcl': ('Rural Power Company Ltd.', 'RPCL', 'Power — generation'),
    'cpgcbl': ('Coal Power Generation Company Bangladesh Ltd.', 'CPGCBL', 'Power — generation'),
    'pgcb': ('Power Grid Bangladesh PLC', 'PGCB', 'Power — transmission'),
    'breb': ('Bangladesh Rural Electrification Board', 'BREB', 'Power — distribution'),
    'dpdc': ('Dhaka Power Distribution Company Ltd.', 'DPDC', 'Power — distribution'),
    'desco': ('Dhaka Electric Supply Company Ltd.', 'DESCO', 'Power — distribution'),
    'wzpdco': ('West Zone Power Distribution Company Ltd.', 'WZPDCO', 'Power — distribution'),
    'nesco': ('Northern Electricity Supply Company PLC', 'NESCO', 'Power — distribution'),
    'petrobangla': ('Bangladesh Oil, Gas & Mineral Corporation (Petrobangla)', 'Petrobangla', 'Gas — holding corporation'),
    'bapex': ('Bangladesh Petroleum Exploration & Production Company Ltd.', 'BAPEX', 'Gas — exploration & production'),
    'bgfcl': ('Bangladesh Gas Fields Company Ltd.', 'BGFCL', 'Gas — production'),
    'sgfl': ('Sylhet Gas Fields Ltd.', 'SGFL', 'Gas — production'),
    'gtcl': ('Gas Transmission Company Ltd.', 'GTCL', 'Gas — transmission'),
    'rpgcl': ('Rupantarita Prakritik Gas Company Ltd.', 'RPGCL', 'Gas — LNG & CNG'),
    'titas': ('Titas Gas Transmission & Distribution PLC', 'Titas', 'Gas — distribution'),
    'bgdcl': ('Bakhrabad Gas Distribution Company Ltd.', 'BGDCL', 'Gas — distribution'),
    'jgtdsl': ('Jalalabad Gas Transmission & Distribution System PLC', 'JGTDSL', 'Gas — distribution'),
    'kgdcl': ('Karnaphuli Gas Distribution Company Ltd.', 'KGDCL', 'Gas — distribution'),
    'pgcl': ('Pashchimanchal Gas Company Ltd.', 'PGCL', 'Gas — distribution'),
    'sgcl': ('Sundarban Gas Company Ltd.', 'SGCL', 'Gas — distribution'),
}

FIELDS = ['revenue', 'operating_expenses', 'operating_profit', 'finance_cost', 'profit_before_tax',
          'income_tax', 'net_profit', 'total_assets', 'total_liabilities', 'total_equity',
          'cash_and_equivalents', 'government_subsidy']

import re

UNIT_ALIASES = {
    # Same unit, different spelling. Only exact identities; magnitudes never change.
    'mkwh': 'MkWh', 'gwh': 'MkWh', 'millionkwh': 'MkWh', 'kwh': 'kWh',
    'mmcm': 'MMCM', 'millioncubicmeters': 'MMCM', 'millioncubicmetres': 'MMCM', 'millioncubicmeter': 'MMCM',
    'mmscm': 'MMscm', 'mmcf': 'MMcf', 'millioncubicfeet': 'MMcf', 'mmscf': 'MMscf', 'bcf': 'BCF',
    'liter': 'litres', 'litre': 'litres', 'liters': 'litres', 'litres': 'litres', 'ltr': 'litres',
    'thousandliter': 'thousand litres', 'thousandliters': 'thousand litres', 'thousandlitre': 'thousand litres',
    'thousandlitres': 'thousand litres', 'litresinthousand': 'thousand litres',
    'kiloliter': 'thousand litres', 'kilolitre': 'thousand litres',
    'lacliter': 'lakh litres', 'liter(inlac)': 'lakh litres', 'millionliter': 'million litres',
    'thousandbarrel': 'thousand bbl', 'bbl': 'bbl',
    'km': 'km', 'kilometre': 'km', 'kilometer': 'km', 'mva': 'MVA', 'mw': 'MW', '%': '%',
    'nos': 'Nos.', 'number': 'Nos.', 'connections': 'Nos.', 'customers': 'Nos.', 'thousand': 'thousand',
    'tk/kwh': 'Tk/kWh',
}

def canon_unit(u):
    """Printed unit -> one label per real unit. A trailing '(…)' note is dropped
    from the label (the note stays in unit_printed) unless it carries the unit
    itself, as in 'Liter (in Lac)'. Unknown spellings are kept as printed."""
    if not u:
        return u
    full = re.sub(r'[\s.]', '', str(u)).lower()
    if full in UNIT_ALIASES:
        return UNIT_ALIASES[full]
    base = re.sub(r'[\s.]', '', re.split(r'\s*\(', str(u))[0]).lower()
    return UNIT_ALIASES.get(base, u)

def main(src, out):
    years = {}
    for f in sorted(glob.glob(os.path.join(src, '*', '*.json'))):
        if os.path.basename(f).endswith('-summary.json'):
            continue
        j = json.load(open(f, encoding='utf-8'))
        slug = j['slug']
        if slug not in COMPANIES:
            continue
        figs = {}
        for k in FIELDS:
            v = (j.get('figures') or {}).get(k)
            if not v or v.get('crore') is None:
                continue
            agree = v.get('agree')
            figs[k] = {
                'crore': round(float(v['crore']), 2),
                'label': v.get('label'),
                'raw': v.get('raw'),
                'page': v.get('page'),
                'method': 'visual' if agree == 'visual' else ('ocr' if isinstance(agree, str) and agree.startswith('ocr') else 'text'),
            }
        op = {}
        for k, v in (j.get('operating') or {}).items():
            if v is None:
                continue
            if isinstance(v, dict):
                if v.get('value') is None:
                    continue
                op[k] = {'value': v['value'], 'unit': canon_unit(v.get('unit')), 'unitPrinted': v.get('unit'), 'label': v.get('label'), 'raw': v.get('raw'),
                         'page': v.get('page'), 'method': v.get('method'), 'confirm': v.get('confirm')}
            else:  # round-1 bare numbers (gas volumes, MMCM)
                op[k] = {'value': v, 'unit': 'MMCM' if 'mmcm' in k else None, 'label': None, 'raw': None,
                         'page': None, 'method': None, 'confirm': None}
        checks = [{'name': c['name'], 'ok': c['ok']} for c in j.get('checks', []) if c.get('ok') is not None]
        src_ = j.get('source') or {}
        years.setdefault(slug, []).append({
            'fy': j['fy'], 'periodEnd': j.get('period_end'), 'status': j.get('status', 'ok'),
            'auditor': j.get('auditor'), 'opinion': j.get('opinion'), 'opinionPage': j.get('opinion_page'),
            'opinionBasis': j.get('opinion_basis'), 'unitAsPrinted': j.get('unit_as_printed'),
            'pdfUrl': src_.get('pdf_url'), 'sourcePageUrl': src_.get('source_page_url'), 'sha256': src_.get('sha256'),
            'figures': figs, 'operating': op, 'checks': checks, 'notes': j.get('notes') or [],
        })
    companies = []
    for slug, (name, short, sector) in COMPANIES.items():
        ys = sorted(years.get(slug, []), key=lambda y: y['fy'])
        companies.append({'slug': slug, 'name': name, 'short': short, 'sector': sector, 'years': ys})
    # One file per company, fetched by the Grid Explorer when that company is opened.
    os.makedirs(out, exist_ok=True)
    for c in companies:
        json.dump(c, open(os.path.join(out, f"{c['slug']}.json"), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    # Slim summary for client components (Grid Explorer): no per-figure detail.
    summary = []
    for c in companies:
        ys = [y for y in c['years'] if y['status'] in ('ok', 'flagged')]
        last = ys[-1] if ys else None
        g = lambda y, k: (y['figures'].get(k) or {}).get('crore') if y else None
        summary.append({
            'slug': c['slug'], 'short': c['short'], 'name': c['name'], 'sector': c['sector'],
            'years': len(ys), 'firstFy': ys[0]['fy'] if ys else None, 'lastFy': last['fy'] if last else None,
            'latest': None if not last else {
                'fy': last['fy'], 'revenue': g(last, 'revenue'), 'netProfit': g(last, 'net_profit'),
                'totalAssets': g(last, 'total_assets'), 'opinion': last['opinion'], 'auditor': last['auditor'],
            },
            'netProfit': [{'fy': y['fy'], 'v': g(y, 'net_profit')} for y in ys],
        })
    sp = sys.argv[3]
    json.dump({'generated': 'scripts/build_company_accounts.py', 'companies': summary},
              open(sp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    n = sum(len(c['years']) for c in companies)
    print(f'{len(companies)} companies, {n} company-years -> {out}/, summary -> {sp}')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
