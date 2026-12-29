# FiscalFreak walkthrough

Follow Maple House from first setup on March 10, 2027 to the April plan. These are proposed screens built with the dashboard’s styles and components. All names, transactions and amounts are fictional. Figures are in CAD.

[Five-step roadmap #11](https://github.com/Gerras/fiscalfreak/issues/11) · 28 desktop screens · 5 phone layouts

1. [Household setup](#1-household-setup) — Build a March plan and see what still needs a statement.
2. [File import](#2-file-import) — Bring in two transaction CSVs and a statement PDF together.
3. [Transaction review](#3-transaction-review) — Classify a merchant, resolve a withdrawal and try the same files again.
4. [Recurring budget](#4-recurring-budget) — Compare real charges with the forecast and schedule a price change.
5. [Monthly cash](#5-monthly-cash) — Check spendable cash, expand expected income and roll into April.

## 1. Household setup

[View issue #12](https://github.com/Gerras/fiscalfreak/issues/12)

<details>
<summary>Meet the raccoon · Welcome and all eight setup pages</summary>

The raccoon finds cash in a trash can on the welcome screen. By the time Maple House saves its first plan, that trash can has become a gold trophy.

![The raccoon finds cash in a bin, builds a cardboard home, sorts coins, counts pay, gets tangled in a receipt, runs on a wheel, hugs a piggy bank, inspects a receipt and wins a golden garbage can.](./onboarding-raccoons.svg)

</details>

**1.1 · Start a new household**

Choose Set up my household. The demo and backup options are separate paths. New households complete a financial plan before opening the dashboard.

![Start a new household — FiscalFreak desktop](./1-0.svg)

**1.2 · Choose the first month**

Name the household Maple House, keep Canadian dollars and choose calendar months starting in March 2027. Save and exit lets you resume later.

![Choose the first month — FiscalFreak desktop](./1-1.svg)

**1.3 · Choose which cash counts**

Confirm $3,000 in Everyday chequing on March 10. Add Maple Visa and Rainy day savings. The $1,200 already in savings stays outside spending cash.

![Choose which cash counts — FiscalFreak desktop](./1-2.svg)

**1.4 · Schedule take-home pay**

Enter $2,500 twice a month, on the 15th and the last day. The two deposits contribute $5,000 to the March forecast. Cash on hand stays at $3,000.

![Schedule take-home pay — FiscalFreak desktop](./1-3.svg)

**1.5 · List what still needs paying**

Add $1,500 rent and $80 internet. Mark Maple Visa as awaiting a statement. The known bills total $1,580 and the card amount stays unknown.

![List what still needs paying — FiscalFreak desktop](./1-4.svg)

**1.6 · Link recurring services**

Link internet to its existing bill and put the $20 Orchard TV subscription on Maple Visa. The recurring budget is $100 a month. Internet appears only once in the plan.

![Link recurring services — FiscalFreak desktop](./1-5.svg)

**1.7 · Set aside savings and a reserve**

Schedule a $200 transfer for March 20 and keep a $500 cushion in chequing. Only the transfer counts as planned savings.

![Set aside savings and a reserve — FiscalFreak desktop](./1-6.svg)

**1.8 · Review the plan**

Expected pay of $5,000 less $1,500 rent, $100 in services and $200 savings leaves $3,200. Acknowledge the missing Visa statement before finishing. Cash after bills stays incomplete.

![Review the plan — FiscalFreak desktop](./1-7.svg)

**1.9 · Finish and open Import files**

Check the three accounts, three bills and two services. The saved plan has created zero purchases. Choose Import files to fill in the missing statement.

![Finish and open Import files — FiscalFreak desktop](./1-8.svg)

**Phone layout · Review the plan**

<img src="./1-7-phone.svg" alt="Review the plan on a phone" width="340">

[Back to the walkthrough](#fiscalfreak-walkthrough)

## 2. File import

[View issue #13](https://github.com/Gerras/fiscalfreak/issues/13)

**2.1 · Drop the files together**

Open Import files in the dashboard header. Drop the CSVs and the PDF into one window, or choose Browse files. The supported formats appear below the drop area.

![Drop the files together — FiscalFreak desktop](./2-0.svg)

**2.2 · Remove a file that failed**

The unsupported old-export.csv blocks confirmation. Choose Remove beside that file. The two good CSVs and statement stay selected.

![Remove a file that failed — FiscalFreak desktop](./2-1.svg)

**2.3 · Check the matches**

Verify four February Visa rows and one March chequing row. The PDF shows a $300 Visa payment due March 17. Choose Import 3 files once the accounts and dates look right.

![Check the matches — FiscalFreak desktop](./2-2.svg)

**2.4 · See what changed**

Five transactions were added. The statement fills the March bill without creating another purchase. Choose Review transactions to resolve the two questions.

![See what changed — FiscalFreak desktop](./2-3.svg)

**Phone layout · Check the matches**

<img src="./2-2-phone.svg" alt="Check the matches on a phone" width="340">

[Back to the walkthrough](#fiscalfreak-walkthrough)

## 3. Transaction review

[View issue #14](https://github.com/Gerras/fiscalfreak/issues/14)

**3.1 · Open the two decisions**

Cedar Market already counts toward February spending but needs a category. The March withdrawal stays outside spending until someone identifies it.

![Open the two decisions — FiscalFreak desktop](./3-0.svg)

**3.2 · Remember Cedar Market**

Choose Groceries and Matching transactions for the exact normalized description. The preview moves $60 to groceries and keeps February net spending at $300. Choose Save and next.

![Remember Cedar Market — FiscalFreak desktop](./3-1.svg)

**3.3 · Explain this withdrawal only**

Confirm that the $40 paid for local transport. Choose This transaction only so future withdrawals still get reviewed. The preview shows March spending rising from $0 to $40.

![Explain this withdrawal only — FiscalFreak desktop](./3-2.svg)

**3.4 · Check the cleared queue**

After saving, zero decisions remain. February is $300 and March is $40, for $340 combined. The opening bank balance already included the withdrawal.

![Check the cleared queue — FiscalFreak desktop](./3-3.svg)

**3.5 · Try the same files again**

Reopen Import files and select the same three files. All show Already imported. Close with Done. Both review decisions and the single $300 bill are preserved.

![Try the same files again — FiscalFreak desktop](./3-4.svg)

**Phone layout · Remember Cedar Market**

<img src="./3-1-phone.svg" alt="Remember Cedar Market on a phone" width="340">

[Back to the walkthrough](#fiscalfreak-walkthrough)

## 4. Recurring budget

[View issue #15](https://github.com/Gerras/fiscalfreak/issues/15)

**4.1 · Inspect active services**

Home internet at $80 and Orchard TV at $20 total $100 per month, or $1,200 per year. The cancelled Lake Radio entry stays visible and contributes nothing.

![Inspect active services — FiscalFreak desktop](./4-0.svg)

**4.2 · Compare with actual charges**

Open Actuals vs budget. The $20 February TV charge matches. March coverage is incomplete and internet is due March 18, so the empty cells need context.

![Compare with actual charges — FiscalFreak desktop](./4-1.svg)

**4.3 · Schedule the April price**

Edit Orchard TV to $25 effective April 1. Check the $105 monthly total and $60 annual increase before saving. March’s plan and the $340 of imported spending stay unchanged.

![Schedule the April price — FiscalFreak desktop](./4-2.svg)

**4.4 · Alternative path — record an ending**

Instead of changing the price, record one last $20 payment on April 10. After that date, only $80 a month remains. The provider still handles cancellation. The walkthrough continues with the price change.

![Alternative path — record an ending — FiscalFreak desktop](./4-3.svg)

**Phone layout · Schedule the April price**

<img src="./4-2-phone.svg" alt="Schedule the April price on a phone" width="340">

[Back to the walkthrough](#fiscalfreak-walkthrough)

## 5. Monthly cash

[View issue #16](https://github.com/Gerras/fiscalfreak/issues/16)

**5.1 · Check cash before payday**

On March 10, $1,000 remains through March 15. For the full month, $3,000 less the $500 reserve, $1,880 of bills and $200 of savings leaves $420. Expected income starts collapsed.

![Check cash before payday — FiscalFreak desktop](./5-0.svg)

**5.2 · Expand expected income**

Open Expected income to see two $2,500 deposits. Adding them to $420 gives a projected $5,420 after the reserve. Available cash remains $420.

![Expand expected income — FiscalFreak desktop](./5-1.svg)

**5.3 · Preview a one-time bill**

Try a $65 bike repair for March 24. The preview drops to $355. Choose Cancel to keep the original plan for the next screen.

![Preview a one-time bill — FiscalFreak desktop](./5-2.svg)

**5.4 · Record a partial rent payment**

Change Still due from $1,500 to $1,000. The old balance may predate the $500 payment, so the cash totals show Unverified. Update chequing to $2,500 to confirm that $420 remains.

![Record a partial rent payment — FiscalFreak desktop](./5-3.svg)

**5.5 · Confirm the first deposit**

Mark the March 15 pay as received and update chequing to $5,000. With $1,380 of bills and $200 of savings outstanding, $2,920 remains after the reserve. Only $2,500 is still expected, keeping the projection at $5,420.

![Confirm the first deposit — FiscalFreak desktop](./5-4.svg)

**5.6 · Carry the plan into April**

Confirm the savings transfer, remaining bills and second pay. Save March with $5,920 in chequing. April carries the $500 reserve and the new $105 recurring budget. The next Visa statement is unknown, so only the April 15 cutoff has a confirmed figure.

![Carry the plan into April — FiscalFreak desktop](./5-5.svg)

**Phone layout · Check cash before payday**

<img src="./5-0-phone.svg" alt="Check cash before payday on a phone" width="340">

[Back to the walkthrough](#fiscalfreak-walkthrough)
