#!/usr/bin/env python3
"""Local household ledger, deterministic categorization, and offline reports."""
import argparse, base64, calendar, collections, csv, datetime as dt, hashlib, html, json, re
import sqlite3
from decimal import Decimal
from pathlib import Path
from tempfile import TemporaryDirectory
import finance_db
from monthly import planner_inputs, planner_snapshot

from settings import DATA_DIR, ROOT
D = dt.date.fromisoformat
def cents(x):
    return int((Decimal(str(x).replace(',', '').replace('$','').strip()) * 100).quantize(Decimal('1')))
def money(x):
    return ('−' if x < 0 else '') + f'${abs(x)/100:,.2f}'
def norm(s):
    return ' '.join(s.lower().strip().split())
def esc(x):
    return html.escape(str(x), quote=True)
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
def csvout(path,rows):
    fields=['id','date','account','description','merchant','category','kind','amount_cad','status','included','period','sources','duplicate_flag','review_reason']
    with path.open('w',encoding='utf-8',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader()
        for row in rows:w.writerow(dict(row,amount_cad=f'{row["amount"]/100:.2f}'))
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
def repeat_charge_notes(rows, rec):
    """Check the full ledger before filtering the report to a date range."""
    watched = {}
    for item in rec:
        if item['status'] in ('cancelled', 'one-time'):
            cutoff = item.get('review_after') or item.get('final_payment')
            if not cutoff:
                raise ValueError(f"{item['name']}: set review_after to the last reviewed date")
            watched[norm(item['name'])] = (D(cutoff), item['status'])

    # One-time digital purchases outside the register use their first purchase date.
    # Multiple entries on the same day do not establish a recurring pattern.
    notes = {}
    for row in sorted(rows, key=lambda r: r['date']):
        if row['kind'] != 'expense' or row['amount'] <= 0 or row['status'] != 'posted':
            continue
        name = norm(row['merchant'])
        date = D(row['date'])
        if row['category'] == 'One-time digital purchases':
            watched.setdefault(name, (date, 'one-time'))
        if name in watched:
            cutoff, status = watched[name]
            if date > cutoff:
                reason = 'Charge after cancellation' if status == 'cancelled' else 'Repeat one-time purchase'
                notes[row['id']] = f"{reason} · {row['merchant']} · check subscription"
    return notes

def summary(rows,coverage,args,rec):
    data={}; totals=collections.Counter(); review=[]
    repeat_notes = repeat_charge_notes(rows, rec)
    for r in rows:
        date=D(r['date']); key,a,b=period(date,args.cycle_day);r['period']=key
        if (args.start and date<args.start) or (args.end and date>args.end):continue
        d=data.setdefault(key,{'start':a.isoformat(),'end':b.isoformat(),'categories':{},'groceries':{},'merchants':{},'excluded':{},'total':0,'charges':0,'refunds':0,'pending':0,'complete':False})
        r['included']=r['status']=='posted' or args.include_pending
        r['review_reason']=''
        if r['status']=='pending' and not args.include_pending:
            d['pending']+=r['amount'];r['review_reason']='Pending, excluded'
        elif r['kind'] not in ('expense','refund'):
            d['excluded'][r['kind']]=d['excluded'].get(r['kind'],0)+r['amount']
            if r['kind']=='review':r['review_reason']='Review movement or possible subscription; excluded pending classification'
        else:
            d['total']+=r['amount'];totals['net']+=r['amount']
            d['charges']+=max(0,r['amount']);d['refunds']+=min(0,r['amount'])
            d['categories'][r['category']]=d['categories'].get(r['category'],0)+r['amount']
            d['merchants'][r['merchant']]=d['merchants'].get(r['merchant'],0)+r['amount']
            if r['category']=='Groceries':d['groceries'][r['merchant']]=d['groceries'].get(r['merchant'],0)+r['amount']
            if r['category']=='Uncategorized' or r['category'].endswith(': review'):r['review_reason']='Uncertain category'
        if r['status'] == 'posted' and r.get('classification_note'):
            r['review_reason'] = r['classification_note']
        if r['id'] in repeat_notes:
            r['review_reason'] = repeat_notes[r['id']]
        if r['duplicate_flag']:r['review_reason']=(r['review_reason']+'; '+r['duplicate_flag']).strip('; ')
        if r['review_reason']:review.append(r)
    for key,d in data.items():
        a,b=D(d['start']),D(d['end'])
        d['complete']=bool(coverage) and all(covered(i,a,b) for i in coverage.values()) and (not args.start or args.start<=a) and (not args.end or args.end>=b)
        assert d['total']==sum(d['categories'].values())==d['charges']+d['refunds']
    out,monthly,annual,ending=recurring_forecast(rec,args.as_of)
    # Keep explicit budget distinct from observed merchant totals. Certain annual entries
    # lack a reliable transaction match and should remain blank, not falsely report zero.
    for item in out:
        name=item['name']
        item['actual_by_period']={key:d['merchants'][name] for key,d in data.items() if name in d['merchants']}
    quarterly = sum(cents(item['amount']) for item in out
                    if item['forecast_active'] and item['frequency'] == 'quarterly')
    forecast = dict(
        as_of=args.as_of.isoformat(), monthly=monthly, quarterly=quarterly, annual=annual,
        annual_monthly_equivalent=round(annual / 12),
        quarterly_monthly_equivalent=round(quarterly / 3),
        ending_monthly=ending, monthly_after_ending=monthly-ending, items=out
    )
    forecast['monthly_equivalent'] = (
        monthly + forecast['quarterly_monthly_equivalent'] + forecast['annual_monthly_equivalent']
    )
    return dict(periods=dict(sorted(data.items())), forecast=forecast,
                coverage={k:[[a.isoformat(),b.isoformat()] for a,b in v] for k,v in coverage.items()},
                review_count=len(review), cycle_day=args.cycle_day, net=totals['net']), review

def dashboard(s,review,path,imports=DATA_DIR/'imports', *, history=None, savings_plan=None):
    if history is None and savings_plan is None:
        with finance_db.session() as db:
            history = planner_inputs(imports, db)
            savings_plan = finance_db.read_savings(db)
    p=s['periods']; f=s['forecast']; keys=list(p); cats=sorted({c for d in p.values() for c in d['categories']}); latest=p[keys[-1]] if keys else {'categories':{},'groceries':{},'total':0}
    def table(head, rows, statuses=None):
        header = ''.join(f'<th>{esc(x)}</th>' for x in head)
        body = []
        for index, row in enumerate(rows):
            status = f' data-status="{esc(statuses[index])}"' if statuses is not None else ''
            cells = ''.join(f'<td>{esc(x)}</td>' for x in row)
            body.append(f'<tr{status}>{cells}</tr>')
        return f'<table><thead><tr>{header}</tr></thead><tbody>{"".join(body)}</tbody></table>'
    def bar(label,num,maxi):
        return f'<div class="barrow"><span>{esc(label)}</span><div class="track"><div class="bar" style="width:{max(0,min(100,num/max(1,maxi)*100)):.2f}%"></div></div><b>{money(num)}</b></div>'
    def card(label,value,detail=''):
        return f'<article><small>{esc(label)}</small><strong>{esc(value)}</strong><p>{esc(detail)}</p></article>'
    def change(k,c):
        idx=keys.index(k)
        if idx==0:return '—'
        prev=keys[idx-1]; a,b=p[prev],p[k]
        if not a['complete'] or not b['complete'] or shift(int(prev[:4]),int(prev[5:]),1)!=(int(k[:4]),int(k[5:])):return '—'
        x,y=a['categories'].get(c,0),b['categories'].get(c,0); delta=y-x
        return f'{money(delta)} ({(delta/x)*100:+.1f}%)' if x>0 else money(delta)
    def mrows():
        for k,d in p.items():
            yield [k,d['start']+' – '+d['end'],'Complete' if d['complete'] else 'Partial / unverified',money(d['charges']),money(d['refunds']),money(d['total']),money(d['pending'])]
    top='<div class="cards">'+card('Latest period net spending',money(latest['total']),keys[-1] if keys else 'No transactions')+card('Groceries',money(latest['categories'].get('Groceries',0)),'Latest period')+card('Recurring budget',money(f['monthly_equivalent']),'Including quarterly and annual costs · '+f['as_of'])+card('Review queue',str(s['review_count']),'Review CSV')+'</div>'
    monthchart=''.join(bar(k+(' · partial' if not d['complete'] else ''),d['total'],max([x['total'] for x in p.values()] or [1])) for k,d in p.items())
    categorytable=table(['Category',*keys,'Latest MoM change'],[[c,*[money(p[k]['categories'].get(c,0)) for k in keys],change(keys[-1],c) if keys else '—'] for c in cats])
    grocerytable=table(['Store',*keys],[[c,*[money(p[k]['groceries'].get(c,0)) for k in keys]] for c in sorted({c for d in p.values() for c in d['groceries']})])
    catbar=''.join(bar(c,v,max(latest['categories'].values(),default=1)) for c,v in sorted(latest['categories'].items(),key=lambda kv:-kv[1]))
    recrows=[[r['name'],r['category'],r['frequency'],money(cents(r['amount'])),r['status'],r.get('renewal_month') or r.get('final_payment') or (str(r.get('billing_day')) if r.get('billing_day') else 'Unknown'),r.get('note','')] for r in f['items']]
    subrows=[]
    for r in f['items']:
        actual=r.get('actual_by_period',{})
        if r['forecast_active'] and r['frequency']=='monthly':
            expected=cents(r['amount'])
            if keys and keys[-1] in actual:
                v=actual[keys[-1]]; observation='Matches budget' if v==expected else 'Different from budget: '+money(v-expected)
            elif keys and p[keys[-1]]['complete']:observation='No matched charge in latest complete period; verify'
            else:observation='No matched charge in latest period / incomplete coverage'
        elif r['forecast_active']:
            observation = 'Budgeted ' + r['frequency']
        else:
            observation = 'Excluded from forecast'
        subrows.append([r['name'],money(cents(r['amount'])),r['frequency'],*[money(actual[k]) if k in actual else '—' for k in keys],observation])
    budget_actual=table(['Service','Budget amount','Frequency',*keys,'Latest observation'],subrows)
    excluded=table(['Period' ,'Excluded movement','Signed amount'],[[k,t,money(v)] for k,d in p.items() for t,v in d['excluded'].items()])
    reviewrows=[[r['date'],r['description'],money(r['amount']),r['review_reason']] for r in reversed(review)]
    mode='Estimated statement cycles; transaction dates' if s['cycle_day'] else 'Calendar months · transaction dates'
    doc='''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FiscalFreak</title><style>
    :root{color-scheme:light;--ink:#172d2a;--line:#dce5e1;--accent:#217b69}*{box-sizing:border-box}body{margin:0;background:#f1f5f3;font:15px system-ui,sans-serif;color:var(--ink)}main{max-width:1180px;margin:auto;padding:28px}header{margin-bottom:24px}h1{font-size:32px;letter-spacing:-1px;margin:0}h2{font-size:20px;margin:0 0 15px}p{color:#52625e}section,article{background:white;border:1px solid var(--line);border-radius:14px;padding:20px;margin-bottom:16px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}article{margin:0 0 16px}article strong{display:block;font-size:29px;margin-top:8px}article small,p{color:#53645f}article p{margin-bottom:0}.scroll{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;text-align:left}td,th{padding:9px;border-bottom:1px solid var(--line);vertical-align:top}th{background:#f0f6f3;white-space:nowrap}td:not(:first-child){font-variant-numeric:tabular-nums}.barrow{display:grid;grid-template-columns:minmax(140px,1fr) 3fr 110px;align-items:center;gap:12px;margin:10px 0}.track{height:16px;background:#e9efed;border-radius:5px;overflow:hidden}.bar{height:100%;background:var(--accent);border-radius:5px}.barrow b{text-align:right}a{color:#177765}.muted{font-size:13px}@media(max-width:600px){main{padding:14px}.barrow{grid-template-columns:100px 1fr 85px;gap:7px;font-size:12px}}@media print{body{background:white}section{break-inside:avoid}}
    .tabs {
        display:flex;
        gap:4px;
        padding:5px;
        margin-bottom:16px;
        background:#dfe9e5;
        border-radius:12px;
        overflow-x:auto;
        position:sticky;
        top:0;
        z-index:1;
    }
    .tabs a {
        flex:1 0 auto;
        text-align:center;
        font-weight:600;
        padding:11px 16px;
        border-radius:8px;
        text-decoration:none;
        color:#31574f;
    }
    .tabs a:hover {background:#eef5f2}
    .tabs a[aria-selected="true"] {background:#176857;color:white}
    .tabs a:focus-visible, summary:focus-visible {outline:2px solid #103f35;outline-offset:2px}
    [role="tabpanel"] {scroll-margin-top:72px}
    summary {font-weight:600;cursor:pointer;color:#176857}
    details[open] summary {margin-bottom:16px}
    .review-description {display:block;margin:4px 0 12px;font-size:14px;line-height:1.6;font-weight:400;color:#52625e}
    summary .review-description {margin-bottom:0}
    .scroll {max-height:60vh}
    th {position:sticky;top:0}
    .cards article {min-width:0}
    .status-filter {display:flex;align-items:center;gap:10px;margin:18px 0 12px;font-weight:600}
    .status-filter select {padding:8px 12px;border:1px solid #a8bcb5;border-radius:8px;
        color:var(--ink);background:white;font:inherit;cursor:pointer}
    @media(max-width:600px) {
        .cards {grid-template-columns:repeat(2,minmax(0,1fr))}
        .cards article {padding:12px;margin:0 0 12px}
        .cards strong {font-size:clamp(18px,5vw,24px)}
        .cards p {font-size:13px}
        .tabs a {padding:10px 12px}
        section {padding:14px}
    }
    @media print {
        .tabs {display:none}
        [role="tabpanel"][hidden] {display:block}
        .scroll {max-height:none;overflow:visible}
        th {position:static}
    }
    .wordmark{display:flex;align-items:center;gap:12px}.wordmark h1{letter-spacing:-1.5px;font-weight:800}.wordmark span{color:var(--accent)}.wordmark p{font-size:13px;margin:3px 0 0}
    </style><main><header>'''
    logo = base64.b64encode((ROOT / "frontend/public/assets/fiscalfreak.png").read_bytes()).decode("ascii")
    doc += f'''<div class="wordmark">
    <img id="brand-icon" alt="" src="data:image/png;base64,{logo}" width="60" height="60">
    <div><h1>Fiscal<span>Freak</span></h1><p>Get weirdly into your finances.</p></div></div>'''
    doc+=f'<p>{esc(mode)} · CAD · private local report</p></header>'+top
    def sec(title,body):return '<section><h2>'+esc(title)+'</h2>'+body+'</section>'
    def scroll(t):return '<div class="scroll">'+t+'</div>'
    overview = sec('Monthly spending',monthchart+scroll(table(['Period','Dates','Coverage','Purchases','Refunds','Net spending','Pending excluded'],mrows()))+'<p class="muted">Partial periods are not compared against complete months. Coverage is inferred from export filters or observed date ranges.</p>')
    categories = sec('Category trends',scroll(categorytable))
    categories += '<section><details><summary>Spending by category · latest period</summary>'+catbar+'</details></section>'
    subscriptions = sum(cents(r['amount']) for r in f['items']
                        if r['forecast_active'] and r['frequency'] == 'monthly'
                        and r['category'] == 'Subscriptions')
    costs = (
        f'<p>Monthly subscriptions <b>{money(subscriptions)}</b> · '
        f'Other monthly services <b>{money(f["monthly"]-subscriptions)}</b></p>'
        f'<p>Monthly bills <b>{money(f["monthly"])}</b> · '
        f'Quarterly costs <b>{money(f["quarterly"])}</b> · '
        f'Annual costs <b>{money(f["annual"])}</b></p>'
        f'<p>Monthly equivalent <b>{money(f["monthly_equivalent"])}</b> '
        f'including {money(f["quarterly_monthly_equivalent"])} for quarterly purchases '
        f'and {money(f["annual_monthly_equivalent"])} for annual renewals.</p>'
    )
    if f['ending_monthly']:
        costs += f'<p>Monthly after planned endings <b>{money(f["monthly_equivalent"]-f["ending_monthly"])}</b></p>'
    statuses = [r['status'] for r in f['items']]
    options = ''.join(f'<option value="{esc(status)}">{esc(status.capitalize())}</option>'
                      for status in sorted(set(statuses)))
    status_filter = ('<label class="status-filter" hidden>Status '
                     '<select id="budget-status"><option value="">All statuses</option>'
                     + options + '</select></label>')
    register = table(['Service','Category','Frequency','Amount','Status','Billing / renewal','Notes'],
                     recrows, statuses)
    actuals = sec('Recurring actuals vs budget',scroll(budget_actual)+'<p class="muted">Only matched merchant charges are shown; a dash is not proof of cancellation. Historical amounts are preserved.</p>')
    review_panel = sec('Needs review', '<p><a href="review.csv">Review CSV</a> · <a href="ledger.csv">Full ledger CSV</a></p>'
                       + '<p class="review-description">These transactions need a second look. Check the Reason column for possible duplicates, unclear categories or charges from cancelled subscriptions.</p>'
                       + scroll(table(['Date','Merchant','Amount','Reason'],reviewrows)))
    review_panel += '<h2>Data Quality &amp; Reconciliation</h2>'
    coverage_rows = [[account, ', '.join(f'{start} – {end}' for start, end in sorted(intervals))]
                     for account, intervals in sorted(s['coverage'].items())]
    review_panel += (
        '<section><details><summary>Coverage by account'
        '<span class="review-description">See which dates your imports cover for each account. If a file has no date range, we use its first and last transactions, so a gap may simply mean there was no activity.</span></summary>'
        + scroll(table(['Account', 'Export ranges or observed dates'], coverage_rows))
        + '</details></section>'
        '<section><details><summary>Excluded movements'
        '<span class="review-description">These totals show what we left out of net spending each period, including income, rewards and transfers. We exclude credit card payments so each purchase counts only once.</span></summary>'
        + scroll(excluded) + '</details></section>'
    )
    tabs = [
        ('overview', 'Overview', overview),
        ('categories', 'Categories', categories),
        ('groceries', 'Groceries', sec('Groceries by merchant', scroll(grocerytable))),
        ('budget', 'Recurring budget', sec('Recurring forecast', costs + status_filter + scroll(register))),
        ('actuals', 'Actuals vs budget', actuals),
    ]
    if history:
        monthly = (ROOT / 'monthly.html').read_text(encoding='utf-8')
        data = json.dumps(history).replace('<', r'\u003c')
        tabs.append(('monthly', 'Monthly', monthly.replace('HISTORY_JSON', data)))
    if savings_plan:
        savings = (ROOT / 'savings.html').read_text(encoding='utf-8')
        snapshot = json.dumps(savings_plan).replace('<', r'\u003c')
        tabs.append(('savings', 'Savings & Investments', savings.replace('SAVINGS_JSON', snapshot)))
    tabs.append(('review', f'Review ({len(review)})', review_panel))
    doc += '<nav class="tabs" aria-label="Dashboard sections">'
    for key, label, _ in tabs:
        doc += f'<a id="tab-{key}" href="#{key}" aria-controls="{key}">{esc(label)}</a>'
    doc += '</nav>'
    for key, _, content in tabs:
        doc += f'<div id="{key}" role="tabpanel" aria-labelledby="tab-{key}">{content}</div>'
    doc += '''</main><script>
    const favicon = document.createElement("link");
    favicon.rel = "icon";
    favicon.href = document.getElementById("brand-icon").src;
    document.head.append(favicon);
    const statusFilter = document.getElementById("budget-status");
    const budgetRows = document.querySelectorAll("#budget tbody tr");
    function filterBudget() {
        for (const row of budgetRows) {
            row.hidden = Boolean(statusFilter.value && row.dataset.status !== statusFilter.value);
        }
    }
    statusFilter.closest("label").hidden = false;
    statusFilter.addEventListener("change", filterBudget);
    window.addEventListener("pageshow", filterBudget);
    filterBudget();

    const nav = document.querySelector(".tabs");
    const tabs = [...nav.querySelectorAll("a")];
    nav.setAttribute("role", "tablist");
    function selectTab() {
        const selected = tabs.find(tab => tab.hash === location.hash) || tabs[0];
        for (const tab of tabs) {
            const active = tab === selected;
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-selected", String(active));
            tab.tabIndex = active ? 0 : -1;
            document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
        }
        selected.scrollIntoView({block: "nearest", inline: "nearest"});
    }
    nav.addEventListener("click", event => {
        const tab = event.target.closest("a");
        if (!tab || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        if (location.hash !== tab.hash) history.pushState(null, "", tab.hash);
        selectTab();
    });
    nav.addEventListener("keydown", event => {
        const index = tabs.indexOf(event.target);
        const moves = {
            ArrowLeft: (index + tabs.length - 1) % tabs.length,
            ArrowRight: (index + 1) % tabs.length,
            Home: 0, End: tabs.length - 1, " ": index
        };
        if (!Object.hasOwn(moves, event.key)) return;
        event.preventDefault();
        const next = tabs[moves[event.key]];
        next.focus();
        next.click();
    });
    window.addEventListener("hashchange", selectTab);
    selectTab();
    </script></html>'''
    path.write_text(doc,encoding='utf-8')

def analyze(db, args=None, *, migrate=False, reports_only=False):
    if migrate or reports_only:
        args = argparse.Namespace(imports=DATA_DIR / 'imports', output=DATA_DIR / 'reports',
                                  start=None, end=None, cycle_day=None,
                                  include_pending=False, as_of=dt.date.today())
    intake = args.imports.resolve() == (DATA_DIR / 'imports').resolve()
    paths = [] if reports_only else sorted(args.imports.glob('*.csv'))
    if paths and intake and db.execute("SELECT 1 FROM exports WHERE name=?", (finance_db.DEMO_EXPORT,)).fetchone():
        raise ValueError("Use a separate data directory for personal imports and demo data.")
    if not paths and not intake:
        raise ValueError('No CSVs found in imports. Add bank or credit-card exports.')
    rows, coverage = ingest(paths, db if intake else None)
    rules = finance_db.read_rules(db, "merchants")
    recurring = finance_db.read_rules(db, "recurring")
    for row in rows:
        classify(row, rules)
    if intake and not reports_only:
        # Store all transactions with canonical calendar periods and default pending policy.
        full = argparse.Namespace(start=None, end=None, cycle_day=None, include_pending=False,
                                  as_of=args.as_of)
        summary(rows, coverage, full, recurring)
        finance_db.save_transactions(db, rows)
    history = planner_snapshot(db) if reports_only else planner_inputs(args.imports, db, refresh=intake)
    if migrate:
        return
    result, review = summary(rows, coverage, args, recurring)
    selected = [row for row in rows if (not args.start or D(row['date']) >= args.start)
                and (not args.end or D(row['date']) <= args.end)]
    args.output.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=args.output) as folder:
        stage = Path(folder)
        csvout(stage / 'ledger.csv', selected)
        csvout(stage / 'review.csv', review)
        (stage / 'summary.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
        dashboard(result, review, stage / 'dashboard.html', args.imports,
                  history=history, savings_plan=finance_db.read_savings(db))
        for name in ('ledger.csv', 'review.csv', 'summary.json', 'dashboard.html'):
            (stage / name).replace(args.output / name)
    return len(selected), len(review), result["net"]


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--imports',type=Path,default=DATA_DIR/'imports');ap.add_argument('--output',type=Path,default=DATA_DIR/'reports')
    ap.add_argument('--start',type=D);ap.add_argument('--end',type=D);ap.add_argument('--cycle-day',type=int,choices=range(1,29));ap.add_argument('--as-of',type=D,default=dt.date.today());ap.add_argument('--include-pending',action='store_true')
    a = ap.parse_args()
    if a.start and a.end and a.start > a.end:
        ap.error('start must not follow end')
    intake = a.imports.resolve() == (DATA_DIR / 'imports').resolve()
    try:
        with finance_db.session(write=intake, snapshot=intake) as db:
            count, flagged, net = analyze(db, a)
        print(f'{count} normalized transactions; {flagged} flagged; net {money(net)}. Reports: {a.output}')
    except (OSError, sqlite3.Error, ValueError, KeyError, ArithmeticError) as error:
        ap.error(str(error))
if __name__=='__main__':main()
