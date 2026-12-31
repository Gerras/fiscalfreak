#!/usr/bin/env python3
"""Local household ledger, deterministic categorization, and spending reports."""
import argparse, calendar, collections, csv, datetime as dt, hashlib, io, json, re
import sqlite3
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
import finance_db
from monthly import planner_inputs
from plan_calculations import prorate_cents

from settings import DATA_DIR
D = dt.date.fromisoformat
def cents(x):
    return int((Decimal(str(x).replace(',', '').replace('$','').strip()) * 100).quantize(Decimal('1')))
def money(x):
    return ('−' if x < 0 else '') + f'${abs(x)/100:,.2f}'
def norm(s):
    return ' '.join(s.lower().strip().split())
def shift(y,m,n):
    v=y*12+m-1+n
    return divmod(v,12)[0],divmod(v,12)[1]+1
def last(y,m): return dt.date(y,m,calendar.monthrange(y,m)[1])
def period(d,cycle):
    if cycle:
        y,m = shift(d.year,d.month,int(d.day>cycle))
        py,pm=shift(y,m,-1)
        return f'{y:04}-{m:02}',dt.date(py,pm,cycle)+dt.timedelta(days=1),dt.date(y,m,cycle)
    return d.strftime('%Y-%m'),d.replace(day=1),last(d.year,d.month)
def load_file(p):
    rows=[]; explicit=[]
    with p.open(encoding='utf-8-sig',newline='') as f:
        rd=csv.DictReader(f); fields=set(rd.fieldnames or [])
        scotia={'Date','Description','Amount','Associated card number','Status','Type of Transaction'} <= fields
        canonical={'date','account','merchant','amount','status'} <= fields
        if not (scotia or canonical): raise ValueError(f'{p.name}: unsupported headers; map to canonical CSV first.')
        for i,r in enumerate(rd,2):
            try:
                if scotia:
                    date=D(r['Date']); amt=cents(r['Amount']); name=norm(r['Description']); account='scotia-visa:'+r['Associated card number'].strip(); status=norm(r['Status']); kind=''
                    typ=norm(r['Type of Transaction'])
                    if (typ=='debit' and amt<0) or (typ=='credit' and amt>0) or typ not in ('debit','credit'): raise ValueError('unexpected debit/credit sign')
                    if r.get('Filter'):
                        match=re.search(r'From date=(\d{4}-\d\d-\d\d), To date=(\d{4}-\d\d-\d\d)',r['Filter'])
                        if match: explicit.append(tuple(map(D,match.groups())))
                else:
                    date=D(r['date']); amt=cents(r['amount']); name=norm(r['merchant']); account=r['account'].strip(); status=norm(r['status']); kind=norm(r.get('kind') or '')
                    if r.get('coverage_start') and r.get('coverage_end'): explicit.append((D(r['coverage_start']),D(r['coverage_end'])))
                if status not in ('posted','pending') or not account or not name: raise ValueError('invalid account, merchant or status')
                if kind not in ('','expense','refund','income','transfer','reward','review'):raise ValueError('invalid kind')
                if (kind=='refund' and amt>0) or (kind=='income' and amt>0) or (kind=='expense' and amt<0):raise ValueError('invalid signed amount for kind')
                rows.append(dict(date=date.isoformat(),account=account,description=name,amount=amt,status=status,kind=kind,source=p.name))
            except Exception as e: raise ValueError(f'{p.name}:{i}: {e}') from e
    coverage={}
    for a in sorted({r['account'] for r in rows}):
        days=[D(r['date']) for r in rows if r['account']==a]
        intervals=set(explicit) or {(min(days),max(days))}
        if any(s>e for s,e in intervals):raise ValueError(f'{p.name}: invalid coverage interval')
        coverage[a]=sorted(intervals)
    return rows,coverage
def ingest(paths, db=None):
    merged={}; coverage=collections.defaultdict(list); sources=collections.defaultdict(set)
    exports = finance_db.load_exports(db, paths) if db is not None else (
        (p, *load_file(p)) for p in paths)
    for p, rows, cov in exports:
        for a,intervals in cov.items(): coverage[a].extend(intervals)
        groups=collections.defaultdict(list)
        for r in rows:
            key=tuple(r[k] for k in ('account','date','description','amount'))
            groups[key].append(r)
        for key,rs in groups.items():
            # Match exports by exact fingerprint and occurrence; prefer posted records.
            rs.sort(key=lambda r:r['status']!='posted')
            sources[key].add(p.name)
            prior=merged.get(key,[])
            for i,r in enumerate(rs):
                if i>=len(prior):prior.append(r)
                elif prior[i]['status']=='pending' and r['status']=='posted':prior[i]=r
                elif r['kind'] and prior[i]['kind'] and r['kind']!=prior[i]['kind']:raise ValueError(f'Conflicting explicit kinds for {key}')
                elif r['kind'] and not prior[i]['kind']:prior[i]['kind']=r['kind']
            merged[key]=prior
    result=[]
    for key,rs in merged.items():
        for i,r in enumerate(rs):
            r['source_names'] = sorted(sources[key])
            r['sources']='; '.join(r['source_names'])
            r['id']=hashlib.sha256(repr((*key,i)).encode()).hexdigest()[:20]
            r['occurrences'] = len(rs)
            if len(rs)>1:r['duplicate_flag']='Identical transaction multiplicity retained; verify if needed'
            else:r['duplicate_flag']=''
            result.append(r)
    return sorted(result,key=lambda r:(r['date'],r['account'],r['description'],r['amount'],r['id'])),coverage
def classify(r,rules):
    name=r['description']
    for rule in rules:
        if not re.search(rule['pattern'],name,re.I):continue
        if rule.get('account') and r['account']!=rule['account']:continue
        if rule.get('date') and r['date']!=rule['date']:continue
        if rule.get('start') and r['date']<rule['start']:continue
        if rule.get('end') and r['date']>rule['end']:continue
        if 'amount' in rule and r['amount']!=cents(rule['amount']):continue
        if 'confirmed_count' in rule and r.get('occurrences') == rule['confirmed_count']:
            r['duplicate_flag'] = ''
        r['category']=rule['category'];r['merchant']=rule.get('merchant',name)
        r['classification_note'] = rule.get('review_reason', '')
        # A specific classification can resolve a bank movement staged for review.
        if r['kind'] in ('', 'review') and rule.get('kind'):
            r['kind'] = rule['kind']
        break
    else:r['category']='Uncategorized';r['merchant']=name
    r['kind']=r['kind'] or ('expense' if r['amount']>=0 else 'refund')
    if r['kind'] in ('transfer','income','reward'): r['category']={'transfer':'Transfers','income':'Income','reward':'Rewards'}[r['kind']]
    return r
def covered(intervals,start,end):
    next_day=start
    for a,b in sorted(intervals):
        if b<next_day:continue
        if a>next_day:return False
        next_day=max(next_day,b+dt.timedelta(days=1))
        if next_day>end:return True
    return False
def csv_text(rows):
    fields = ['id', 'date', 'account', 'description', 'merchant', 'category', 'kind',
              'amount_cad', 'status', 'included', 'period', 'sources', 'duplicate_flag', 'review_reason']
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=fields, extrasaction='ignore')
    writer.writeheader()
    for row in rows:
        writer.writerow(dict(row, amount_cad=f'{row["amount"]/100:.2f}'))
    return stream.getvalue()


def recurring_forecast(rec,asof):
    monthly=annual=ending=0
    out=[]
    for r in rec:
        amt=cents(r['amount']); valid=r['status']=='active' or (r['status']=='ending' and asof<=D(r['final_payment']))
        if valid and r['frequency']=='monthly':monthly+=amt
        if valid and r['frequency']=='annual':annual+=amt
        if valid and r['status']=='ending':ending+=amt
        out.append(dict(r,forecast_active=valid))
    return out,monthly,annual,ending
def watched_merchants(rec):
    watched = {}
    for item in rec:
        if item['status'] in ('cancelled', 'one-time'):
            cutoff = item.get('review_after') or item.get('final_payment')
            if not cutoff:
                raise ValueError(f"{item['name']}: set review_after to the last reviewed date")
            watched[norm(item['name'])] = (D(cutoff), item['status'])

    return watched


def review_reasons(rows, rec, options):
    """Stream rows in date order. Earlier charges can flag a purchase within the selected range."""
    watched = watched_merchants(rec)
    # One-time digital purchases outside the register use their first purchase date.
    # Multiple entries on the same day do not establish a recurring pattern.
    notes = {}
    for row in rows:
        date = D(row['date'])
        if options.end and date > options.end:
            break
        repeat = ''
        if row['kind'] == 'expense' and row['amount'] > 0 and row['status'] == 'posted':
            name = norm(row['merchant'])
            if row['category'] == 'One-time digital purchases':
                watched.setdefault(name, (date, 'one-time'))
            if name in watched:
                cutoff, status = watched[name]
                if date > cutoff:
                    label = 'Charge after cancellation' if status == 'cancelled' else 'Repeat one-time purchase'
                    repeat = f"{label} · {row['merchant']} · check subscription"

        if options.start and date < options.start:
            continue
        reason = ''
        if row['status'] == 'pending' and not options.include_pending:
            reason = 'Pending, excluded'
        elif row['kind'] == 'review':
            reason = 'Review movement or possible subscription; excluded pending classification'
        elif is_spending_transaction(row, options.include_pending):
            if row['category'] == 'Uncategorized' or row['category'].endswith(': review'):
                reason = 'Uncertain category'
        if row['status'] == 'posted' and row.get('classification_note'):
            reason = row['classification_note']
        reason = repeat or reason
        if row['duplicate_flag']:
            reason = (reason + '; ' + row['duplicate_flag']).strip('; ')
        if reason:
            notes[row['id']] = reason
    return notes

def is_spending_transaction(row, include_pending):
    return (row['kind'] in ('expense', 'refund')
            and (row['status'] == 'posted' or include_pending))


def spending_window(db, key):
    """Use the same cycle boundaries and saved selection as the Overview."""
    options = finance_db.read_report_options(db)
    _, start, end = period(D(key + '-01'), options.cycle_day)
    start = max(start, options.start or start)
    end = min(end, options.end or end)
    return start, end, options.include_pending


def read_spending(db, key):
    start, end, include_pending = spending_window(db, key)
    return [row for row in finance_db.read_transactions(db, start=start, end=end)
            if is_spending_transaction(row, include_pending)]


def summary(rows,coverage,args,rec):
    data={}; totals=collections.Counter(); review=[]
    reasons = review_reasons(sorted(rows, key=lambda r: r['date']), rec, args)
    for r in rows:
        date=D(r['date']); key,a,b=period(date,args.cycle_day);r['period']=key
        if (args.start and date<args.start) or (args.end and date>args.end):continue
        d=data.setdefault(key,{'start':a.isoformat(),'end':b.isoformat(),'categories':{},'groceries':{},'merchants':{},'excluded':{},'total':0,'charges':0,'refunds':0,'pending':0,'complete':False})
        r['included']=r['status']=='posted' or args.include_pending
        r['review_reason'] = reasons.get(r['id'], '')
        if r['status']=='pending' and not args.include_pending:
            d['pending']+=r['amount']
        elif not is_spending_transaction(r, args.include_pending):
            d['excluded'][r['kind']]=d['excluded'].get(r['kind'],0)+r['amount']
        else:
            d['total']+=r['amount'];totals['net']+=r['amount']
            d['charges']+=max(0,r['amount']);d['refunds']+=min(0,r['amount'])
            d['categories'][r['category']]=d['categories'].get(r['category'],0)+r['amount']
            d['merchants'][r['merchant']]=d['merchants'].get(r['merchant'],0)+r['amount']
            if r['category']=='Groceries':d['groceries'][r['merchant']]=d['groceries'].get(r['merchant'],0)+r['amount']
        if r['review_reason']:review.append(r)
    for key,d in data.items():
        a,b=D(d['start']),D(d['end'])
        d['complete']=bool(coverage) and all(covered(i,a,b) for i in coverage.values()) and (not args.start or args.start<=a) and (not args.end or args.end>=b)
        assert d['total']==sum(d['categories'].values())==d['charges']+d['refunds']
    as_of = args.as_of or dt.date.today()
    out,monthly,annual,ending=recurring_forecast(rec,as_of)
    # Keep explicit budget distinct from observed merchant totals. Certain annual entries
    # lack a reliable transaction match and should remain blank, not falsely report zero.
    for item in out:
        name=item['name']
        item['actual_by_period']={key:d['merchants'][name] for key,d in data.items() if name in d['merchants']}
    quarterly = [cents(item['amount']) for item in out
                 if item['forecast_active'] and item['frequency'] == 'quarterly']
    yearly = [cents(item['amount']) for item in out
              if item['forecast_active'] and item['frequency'] == 'annual']
    forecast = dict(
        as_of=as_of.isoformat(), monthly=monthly, quarterly=sum(quarterly), annual=annual,
        annual_monthly_equivalent=sum(prorate_cents(amount, 12) for amount in yearly),
        quarterly_monthly_equivalent=sum(prorate_cents(amount, 3) for amount in quarterly),
        ending_monthly=ending, monthly_after_ending=monthly-ending, items=out
    )
    forecast['monthly_equivalent'] = (
        monthly + forecast['quarterly_monthly_equivalent'] + forecast['annual_monthly_equivalent']
    )
    return dict(periods=dict(sorted(data.items())), forecast=forecast,
                coverage={k:[[a.isoformat(),b.isoformat()] for a,b in v] for k,v in coverage.items()},
                review_count=len(review), cycle_day=args.cycle_day, net=totals['net']), review


def build_report(rows, coverage, options, recurring):
    # Repeat-charge checks need the full ledger, even for a filtered view.
    result, review = summary(rows, coverage, options, recurring)
    selected = [row for row in rows if (not options.start or D(row['date']) >= options.start)
                and (not options.end or D(row['date']) <= options.end)]
    return result, review, selected


def read_report(db, *, with_sources=False):
    """Build reports from one SQLite read transaction without opening exports or writing files."""
    rows, coverage = finance_db.read_ledger(db, with_sources=with_sources)
    return build_report(rows, coverage, finance_db.read_report_options(db),
                        finance_db.read_rules(db, "recurring"))


def write_reports(output, result, review, selected):
    output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output) as folder:
        stage = Path(folder)
        for name, rows in (('ledger.csv', selected), ('review.csv', review)):
            (stage / name).write_text(csv_text(rows), encoding='utf-8', newline='')
        (stage / 'summary.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
        for name in ('ledger.csv', 'review.csv', 'summary.json'):
            (stage / name).replace(output / name)
    return len(selected), len(review), result["net"]


def reconcile(db, paths, *, intake=True):
    """Classify every source and, for intake, persist the complete unfiltered ledger."""
    rows, coverage = ingest(paths, db if intake else None)
    rules = finance_db.read_rules(db, "merchants")
    recurring = finance_db.read_rules(db, "recurring")
    for row in rows:
        classify(row, rules)
    if intake:
        summary(rows, coverage, finance_db.ReportOptions(), recurring)
        finance_db.save_transactions(db, rows)
    return rows, coverage, recurring


def analyze(connection, args=None, *, migrate=False, reports_only=False):
    db = connection.connection.driver_connection
    if reports_only:
        return write_reports(DATA_DIR / 'reports', *read_report(db, with_sources=True))

    imports = DATA_DIR / 'imports' if migrate else args.imports
    intake = imports.resolve() == (DATA_DIR / 'imports').resolve()
    paths = sorted(imports.glob('*.csv'))
    if paths and intake and db.execute("SELECT 1 FROM exports WHERE name=?", (finance_db.DEMO_EXPORT,)).fetchone():
        raise ValueError("Use a separate data directory for personal imports and demo data.")
    if not paths and not intake:
        raise ValueError('No CSVs found in imports. Add bank or credit-card exports.')
    rows, coverage, recurring = reconcile(db, paths, intake=intake)
    if intake:
        planner_inputs(imports, connection, refresh=True, migrate=migrate)
    if migrate:
        return

    options = finance_db.ReportOptions(args.start, args.end, args.cycle_day, args.include_pending, args.as_of)
    if intake and args.output.resolve() == (DATA_DIR / 'reports').resolve():
        finance_db.save_report_options(db, options)
    return write_reports(args.output, *build_report(rows, coverage, options, recurring))


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--imports',type=Path,default=DATA_DIR/'imports');ap.add_argument('--output',type=Path,default=DATA_DIR/'reports')
    ap.add_argument('--start',type=D);ap.add_argument('--end',type=D);ap.add_argument('--cycle-day',type=int,choices=range(1,29));ap.add_argument('--as-of',type=D);ap.add_argument('--include-pending',action='store_true')
    a = ap.parse_args()
    if a.start and a.end and a.start > a.end:
        ap.error('start must not follow end')
    intake = a.imports.resolve() == (DATA_DIR / 'imports').resolve()
    try:
        with finance_db.transaction(write=intake, snapshot=intake) as connection:
            count, flagged, net = analyze(connection, a)
        print(f'{count} normalized transactions; {flagged} flagged; net {money(net)}. Reports: {a.output}')
    except (OSError, sqlite3.Error, ValueError, KeyError, ArithmeticError) as error:
        ap.error(str(error))
if __name__=='__main__':main()
