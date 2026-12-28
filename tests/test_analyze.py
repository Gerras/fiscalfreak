import unittest, tempfile, csv, datetime as dt
from pathlib import Path
from types import SimpleNamespace
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from analyze import *
class Tests(unittest.TestCase):
    def file(self,p,rows):
        with p.open('w',newline='') as f:
            w=csv.writer(f);w.writerow(['date','account','merchant','amount','status','kind','coverage_start','coverage_end']);w.writerows(rows)
    def test_overlap_multiplicity_pending_and_transfers(self):
        with tempfile.TemporaryDirectory() as t:
            t=Path(t);a=t/'a.csv';b=t/'b.csv'
            base=['2026-10-07','card-1','store','12.34','posted','expense','2026-10-01','2026-10-31']
            pending=['2026-10-08','card-1','store','5.00','pending','expense','2026-10-01','2026-10-31']
            posted=pending.copy();posted[4]='posted'
            refund=['2026-10-09','card-1','store','-2.00','posted','refund','2026-10-01','2026-10-31']
            pay=['2026-10-10','bank-1','visa payment','20.00','posted','transfer','2026-10-01','2026-10-31']
            self.file(a,[base,base,pending,refund,pay]);self.file(b,[base,base,posted,refund,pay])
            rows,cov=ingest([a,b]);self.assertEqual(len(rows),5)
            self.assertTrue(all(r['status']=='posted' for r in rows))
            for r in rows:classify(r,[{'pattern':'store','category':'Groceries','merchant':'Store'}])
            args=SimpleNamespace(cycle_day=None,start=None,end=None,include_pending=False,as_of=D('2026-10-31'))
            s,review=summary(rows,cov,args,[])
            self.assertEqual(s['net'],2768)
            self.assertEqual(s['periods']['2026-10']['excluded']['transfer'],2000)
            self.assertTrue(s['periods']['2026-10']['complete'])
            self.assertEqual(len(review),2)
    def test_cycle_and_forecast(self):
        self.assertEqual(period(D('2026-10-17'),17)[0],'2026-10')
        self.assertEqual(period(D('2026-10-18'),17)[0],'2026-11')
        r=[dict(name='Annual',amount=48,status='active',frequency='annual'),dict(name='Demo monthly',amount=12,status='ending',frequency='monthly',final_payment='2026-12-16')]
        self.assertEqual(recurring_forecast(r,D('2026-12-16'))[1:],(1200,4800,1200))
        self.assertEqual(recurring_forecast(r,D('2026-12-27'))[1:],(0,4800,0))
    def test_repeat_charges_use_history_outside_report_range(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'charges.csv'
            def charge(date, merchant, amount='10', status='posted', kind='expense'):
                return [date, 'card', merchant, amount, status, kind, '2026-11-01', '2026-12-31']
            self.file(path, [
                charge('2026-11-01', 'old plan'), charge('2026-11-02', 'digital'),
                charge('2026-12-01', 'old plan'), charge('2026-12-02', 'digital'),
                charge('2026-12-03', 'old plan', '-10', kind='refund'),
                charge('2026-12-04', 'old plan', status='pending'),
            ])
            rows, coverage = ingest([path])
            rules = [{'pattern': 'old plan', 'category': 'Subscriptions', 'merchant': 'Old Plan'},
                     {'pattern': 'digital', 'category': 'One-time digital purchases'}]
            for row in rows:
                classify(row, rules)
            rec = [dict(name='Old Plan', amount=10, status='cancelled', frequency='monthly',
                        review_after='2026-11-01')]
            args = SimpleNamespace(cycle_day=None, start=D('2026-12-01'), end=None,
                                   include_pending=False, as_of=D('2026-12-31'))
            result, review = summary(rows, coverage, args, rec)
            self.assertEqual([r['date'] for r in review], ['2026-12-01', '2026-12-02', '2026-12-04'])
            self.assertIn('after cancellation', review[0]['review_reason'])
            self.assertIn('Repeat one-time', review[1]['review_reason'])
            self.assertEqual(review[2]['review_reason'], 'Pending, excluded')
            self.assertEqual(result['net'], 1000)
            self.assertEqual(result['forecast']['monthly'], 0)

    def test_unknown_and_dates(self):
        r=dict(description='unknown',amount=100,kind='')
        self.assertEqual(classify(r,[])['category'],'Uncategorized')
        self.assertFalse(covered([(D('2026-10-01'),D('2026-10-10')),(D('2026-10-12'),D('2026-10-31'))],D('2026-10-01'),D('2026-10-31')))
if __name__=='__main__':unittest.main()
