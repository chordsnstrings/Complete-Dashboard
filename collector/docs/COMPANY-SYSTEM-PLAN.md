# One app that runs the whole company: audit and build plan

Written 2026-12-25. **Nothing here is built.** This is the plan to approve before any code.

> **Changed the same day, after your answer that security fixes come later.** Until sign-in is required, nothing personal and no named pay is typed into the app. So the order below is adjusted:
> - **Can start now:** the correction and "incomplete" work in C0; C1 with **one payroll total and one Salik total per month, no names**; the car file (C5) and the garage (C6). C1 done this way still gives **Gross Profit**.
> - **Waits for sign-in:** pay per person, the pay run, the live salary (C2), the driver's own page (C4), and ID papers, IBANs and contracts. The pay **engine** can be built and tested on made-up drivers meanwhile, so it is ready the day sign-in is on.
> - **Already fixed since the audit** (section 1.4): a part-recorded payroll no longer reads as the whole month (fault 1), and a year's money workbook no longer exhausts the server (fault 6). Both wait for a deploy.

> **Your answers of 25 December are built into this version:** who pays for charging, what "extra charging" is, tolls, the three kinds of driver, self-paid charging, and what "black trips" are. Each is marked **Answered** where it is used (section 5.3). Unauthorized trips have their own section, 5A.
>
> **One small job has a date on it: 1 January.** The app must start keeping each charging wallet's balance every day before then, or January's opening credit is lost (section 5.3). It needs no names and no new page.

The operator asked for three things:

1. "a comprehensive system for all costs attributed to the drivers including vehicle management system … one complete app that will run the complete company … how to ensure everything gets the right input, both manual and through api".
2. "give the drivers live salary calculations as of today and what is possible by the end of the month so that they can reach their target".
3. New salary rules, given the same day, and answers to the first questions about them. They are in section 5.3, with the questions still open.
4. "Unauthorized Trips and the money that they bring. we will work on this comprehensively as well." That is section 5A.

**How to read the marks.** Every claim about the app carries one:

- **[code]** read in the source code today.
- **[prod]** measured on the live app today, by reading only.
- **[notes]** taken from the project's own notes, measured earlier. The date is given where it matters.
- **[web 1]** from an outside page. The numbers match the list at the end, which also says how well each was checked.
- **[assumed]** not proven. Treat it as a question.

Parts headed **Technical** are for whoever builds it. You can skip them.

---

## 0. The answer on one page

**Where we are.** The app already measures what comes in. For November 2026 it reads Gross Revenue AED 1,612,446.31 and Net Revenue AED 1,285,101.14 [prod]. It measures one cost: charging, AED 141,410.21 with VAT [prod]. It holds no salary, no Salik, no fine, no lease, no insurance cost and no repair cost. So nobody can say from the app whether the company made money.

**The cheapest big step.** Two figures stand between today and Gross Profit: driver pay, and the Salik the fleet pays. Both can be in the app for one month with a small build and two documents from you: the payroll for that month and the Salik statement.

**What to build, in one picture.**

| Part | What it is | State today |
|---|---|---|
| The driver account | What a driver owes the company, and what the company owes him | Built, **empty** |
| The cost book | What the company spent, on which car or person, and who bears it | Does not exist |
| Pay | Three plans: company drivers on a share, hotel drivers on a salary, investors who pay the company | The recording page exists, **empty**. No calculation |
| Unauthorized trips | Ask, decide, recover the money, write off | Found and shown every day. **Nobody can answer, decide or record money** |
| The car file | Everything about one car, from purchase to sale | Trips, trackers and registration expiry only |
| The garage | Visits, work done, invoices, downtime | Fully planned (docs/GARAGE-PLAN.md), nothing built |
| Company money | Suppliers, bills, bank, overheads, hotel invoices, month close | Platform payouts and hotel payments only |

**The order.**

| Phase | Name | What it unlocks |
|---|---|---|
| C0 | Safe to hold this data | Pay and ID papers can be kept here at all |
| C1 | The cost book, Salik total and recorded payroll | **Gross Profit, for the first time** |
| CU | Unauthorized trips and the money they bring | Recovered money, and fairness to drivers |
| C2 | Pay plans and the live salary (staff only, in shadow) | Driver pay every day, **before tolls** |
| C3 | Tolls per driver first, then fines | **The first real payslip.** Your toll rule needs this |
| C4 | The driver's own pay page | "As of today" and "possible by month end" on his phone |
| C5 | The car file: finance, insurance, registration, documents | Operating cost per car |
| C6 | The garage | Repairs, downtime, repeat work |
| C7 | Suppliers, bills, bank, overheads, month close | **Operating Profit** |
| C8 | Hotels, leave and end of service, tax packs, investor cars | The full company |
| C9 | Automatic feeds and extras | Less typing |

**Your pay rules are in** (section 5.3). Company drivers earn 20, 25, 30 or 35% of the whole month's base, with charging at AED 1.26 per kWh. Pay jumps by AED 350, 625 and 750 at the three marks, which is exactly what a driver should be shown. Tolls the platforms did not refund come off in full, after the share. Hotel drivers have a salary. Investors pay the company.

**What the answers changed**
- **The order of the build.** Tolls per driver must be ready before the first real payslip.
- **Net Revenue may be too high.** If investors keep what they earn, their fares are not the company's. The size cannot be measured until investors are marked.
- **Unauthorized trips are a build of their own.** November had 1,230 journeys with no booking, worth up to AED 85,363 [prod]. Only about 3 in 10 stand up to a strict test.

**The four answers that matter most now**
1. **Investors (I1 to I6):** who they are, whether they keep their fares, and how much they pay.
2. **U1:** does a driver earn a share of a trip the company had to find?
3. **P3:** is unused charging credit taken off when it is topped up, or only when it is used? Recommend when used.
4. **P13:** one finished past month for one driver of each kind, with the exact figure paid.

---

## 1. What the app already holds

"Empty" means the screen and the table exist and nobody has entered anything. That is the cheapest work to finish.

### 1.1 Driver costs

| Item | Table | Route | Page | Data on production | What is missing |
|---|---|---|---|---|---|
| Pay | `driver_ledger`, type `salary` | `POST /api/ledger/entry` | Salary | **Empty.** 0 entries of any type [prod] | The entries; a check that the month is complete; any calculation |
| Pay basis per person | `driver.pay_basis` | none | none | **Nothing in the code writes or reads it** [code] | Replaced by pay plans (section 5) |
| Commission, bonus, reimbursement, paid out | `driver_ledger`, four more types | same | none of their own | Empty | The Income Statement counts only `salary` and would ignore the other pay types [code] |
| Driver category | `driver_category_change` | `/api/driver-category` | Driver category | **Empty.** 0 of 323 people set [prod] | Someone from HR or operations to set all of them |
| Tier A, B, C | `tier_threshold_set`, `driver_tier_month` | `/api/driver-category/thresholds` | Driver category, Tiers tab | **Empty.** No threshold set exists [prod], so nobody has a tier | Perhaps nothing: your new share bands may replace it (section 5.3) |
| Money from unauthorized trips | `occupancy_segment` holds the journeys, rewritten on every pass | read-only routes | Unauthorized trips | 1,230 journeys in November [prod]. **No answer, decision or money is recorded anywhere** | Everything in section 5A |
| Advances and repayments | `driver_ledger`, `advance` book | `/api/ledger/entry` | Advances | Empty | The entries; monthly instalments; the driver's written consent |
| The advance limit | `ledger_policy` | `/api/ledger/policy` | The lending line | Empty. "no threshold has ever been stored" [prod] | One number |
| Cash held and handed in | `driver_ledger`, `cash` book | `/api/ledger/entry` | Cash handed in, Starting balances | Empty | A start-day count, then every hand-in |
| How a driver settles his cash | `driver.cash_rule` | none | none | **Several places read it; no page can set it** [code] | A place to set it |
| Charging | `charging_session`, `charging_user`, `charging_link` | `/api/charging/*` | Charging | **Full.** November: 4,584 sessions, 112,230.5 kWh, AED 141,410.21 with VAT [prod] | The company tops up the wallets (your answer). Nothing marks a driver's own top-up. 24 fleet customers unplaced and 51 matches waiting for review [prod] |
| Unused charging credit | `charging_user.balance` | `/api/charging/wallets` | Charging; the driver's Money tab | **Today's balance only:** AED 16,852.96 in 243 linked wallets [prod]. Written over at each reading [code] | A balance kept for every day; every company top-up |
| Salik charged to a driver | `driver_ledger`, type `salik` | `/api/ledger/entry` | none of its own | Empty | Everything: no feed, no import, no page |
| Traffic fine charged to a driver | `driver_ledger`, type `traffic_fine` | same | none of its own | Empty | Everything: no fine number, no car, no date and time |
| Damage charged to a driver | `driver_ledger`, type `damage` | same | none of its own | Empty | The accident record it should link to |
| Receipts | `driver_ledger_receipt` | `POST /api/ledger/receipt` | inside the forms | Empty | Images only, 1 MB at most, dated to expire after 12 months [code]. PDFs are refused. Tax records need longer (section 4.8) |
| Wage sheets | none; a preview only | `POST /api/wage-sheet/preview` | Salary, "Read a wage sheet" | Keeps nothing, by design [code] | An import, if you want past months |
| Visa, Emirates ID, medical, permits (**cost**) | none | none | none | Nothing | Everything |
| The same papers (**expiry dates**) | `hr_roster_row` | `/api/hr-roster` | HR roster | One upload, exported 2026-09-23, 143 people [prod] | Three months old. 88 of 143 have a paper expired or due within 90 days; 52 RTA permits, 10 visas, 9 Emirates IDs, 9 passports and 6 licences read as expired [prod]. Some will have been renewed since: a fresh export will tell |
| Training, accommodation, uniform, SIM, leave, end of service | none | none | none | Nothing | Everything. The HR import **deliberately throws away** joining date, contract dates, bank name and IBAN [code] |

### 1.2 Vehicles

| Item | Table | Route | Page | Data on production | What is missing |
|---|---|---|---|---|---|
| The car list | `vehicle` (key: plate), `vehicle_profile` (Uber's and Yango's records) | `/api/vehicles/directory` | Vehicles | 139 cars: 79 Tesla, 45 BYD, 11 Polestar, 2 Toyota, 2 Lexus [prod] | Purchase, owner, status, start and end dates |
| Registration expiry | `vehicle_document` | `/api/compliance/vehicles` | Compliance | 139 cars. **16 expired** (11 in mid-October [notes]); 3 more due within 30 days [prod] | It is the only paper held per car. No insurance paper. The expired ones have no date, so the automatic warning skips them [code] |
| Who had which car, by day | `vehicle_driver_day` | `/api/vehicle/drivers` | Car page, Drivers tab | Full, built from bookings | It cannot see a car that moved without a booking, or a handover |
| Handover gaps | same | `/api/vehicles/handover` | Vehicles | Full | Photos, condition, odometer, signature |
| Mileage | `telemetry_snapshot.odometer` (CABMAN only) | none of its own | none | Partial. FMS sends an odometer but only the seat count is kept [notes]. CABMAN data has stopped for the Ecosine cars since about 11 December [notes] | One odometer line per car per day |
| Downtime | none | none | none | "No booking on this day" can be computed. The reason is recorded nowhere [notes] | The garage plan's board |
| Charging per car | `charging_session.plate` | `/api/charging/vehicle`, `/api/charging/car-days` | Charging, car page | Full for the charges that could be placed on a car | About a quarter of charges sit on no car: 310 of 1,234 for 1–13 December [notes] |
| Income per car | trips, statements | `/api/vehicle/earnings` | Car page, Money per car | Full | Not yet on Net Revenue (REVAMP phase R2) |
| Daily holding cost | a setting, AED 120 | none | Action list | **A guess in a setting, not a measurement** [code] | The real cost of each car (C5) |
| Garage visits, repairs, tyres, services, accidents, claims | none | none | none | Nothing in the app. Outside it: a workbook of **239 invoices, AED 423,841.96**, and a log of 357 jobs, already cleaned and checked [notes] | The garage build (C6) |
| Purchase, lease, finance, depreciation, insurance cost, disposal | none | none | none | Nothing | Everything |

### 1.3 The rest of the company

| Item | Table | Page | Data on production | What is missing |
|---|---|---|---|---|
| Net Revenue | many, through one function | Income Statement | Full [prod] | Nothing for the total |
| Platform payouts to the bank | `platform_payout` | Payouts, Bank reconciliation | Full, **as the platforms report them** [notes] | The bank's own statement is never read. "Bank reconciliation" compares the platforms with themselves |
| Hotel payments received | `hotel_payment` | Where the money is | Not checked whether any is recorded | At 30 November hotels owed **AED 242,313.92 on 2,348 trips**, of which AED 85,144.99 is older than 90 days [prod] |
| Hotel invoices | none | none | Nothing | No invoice exists in the app |
| Card machine money | `card_payment`, `ni_report` | Card panels | Full | The bank's card fee and its VAT **are already stored** and are **not** on the Income Statement [code] |
| Suppliers, bills, overheads, office staff | none | none | Nothing | Everything |
| Two-person approval | `access_proposal` | Approvals | Built for the cash-sheet import and for merging people, besides access and fleet changes [code] | Extend to costs and pay |
| Audit log | `access_audit`, `driver_ledger_audit` | Access | Working. Entries are chained so a change shows [code] | Use it for every new action |
| Roles | 14 roles, 19 kinds of data | Access | Built. **Not switched on:** sign-in is optional [prod] | The switch, and staff accounts |
| Month close | none | none | Nothing | Everything |

### 1.4 Faults found on the way, to fix before money is entered

1. **One salary entry would read as the whole month.** The Income Statement adds whatever salary entries it finds. Record one driver of 126 and "Driver pay" becomes a figure instead of "missing" [code]. **Fixed 2026-12-25, waiting for a deploy.** Today Salik still hides Gross Profit; the day Salik arrives, Gross Profit would be wrong and look right.
2. **A wrong salary cannot be corrected.** Each entry type has a fixed direction. So a salary can only be reversed by an entry of a *different* type, no page offers a reverse button, and the Income Statement would still count the wrong one [code]. The Salary page tells the user to make "a reversing entry" that nothing can make.
3. **The cash rule is read but can never be set** [code]. Without it the app cannot know whether cash a driver holds should come off his pay.
4. **Expired registrations are not warned about** when the platform clears the date [code]. That is all 16 of them today.
5. **A fine has nowhere to live.** It needs its number, the car, the time, and what the company paid. The app can hold only the amount charged to the driver.
6. **A year's money workbook takes the app down.** On 25 December, asking for twelve months of the money export restarted the server and stopped the app for about a minute [prod]. **Fixed 2026-12-25, waiting for a deploy:** the same file now needs about a quarter of the memory. Every report in this plan must be built in the background (section 10).

---

## 2. What a complete system needs

Codes: **D** driver, **V** vehicle, **O** company. The same codes are used in section 3.
"Now" means it is in phases C0 to C7. "Later" means C8 or C9. "Out" means the app should not do it.

### 2.1 Costs attributed to a driver

| Code | Item | Say | Why |
|---|---|---|---|
| D1 | Pay: the share of the month's base, tips, any fixed part | **Now, first** | The largest missing cost, and your live-salary request |
| D2 | Charging, and credit left in the wallets | **Now** | Sessions are collected already. Daily balances and company top-ups are not kept |
| D3 | Salik, line by line, with the refund beside it | **Now, first** | The second missing half of Gross Profit, and your toll rule needs it per driver |
| D4 | Traffic fines | **Now** | Money, safety, and a paper trail for any deduction |
| D5 | Parking | **Now**, as a simple cost line | Small amounts. Do not build a parking system |
| D6 | Advances and loans | **Now** | Built. Needs instalments and signed consent |
| D7 | Cash held | **Now** | Built. Needs the start-day count and the cash rule |
| D8 | Other deductions | **Now**, under strict limits | The law limits what may be deducted (section 5.10) |
| D9 | Damage and insurance excess | **Now**, with the garage | One operator quoted AED 2,000 plus 15% of the claim when his driver is at fault [web 1] |
| D10 | Visa, Emirates ID, medical, work permit | **Now** | A real cost per person. **Never charge recruitment cost to a driver:** the law forbids it [web 2] |
| D11 | RTA driver permit and licence renewals | **Now** | 52 permits read as expired in the last export |
| D12 | Training | **Now**, as a simple cost line | |
| D13 | Accommodation and staff transport | **Now** | A monthly cost shared over the people who live there |
| D14 | Uniform, SIM, phone | **Now**, as a simple cost line plus "issued to" | So it comes back when he leaves |
| D15 | Leave, sick days, absence | **Now** (days), later (money) | Pay cannot be worked out without the days |
| D16 | End of service, air ticket | **Later** | A debt that builds up daily. Needs the basic wage and the joining date |
| D17 | Medical insurance | **Now** | Yearly cost per person |

### 2.2 Vehicle management

| Code | Item | Say | Why |
|---|---|---|---|
| V1 | The car's identity: VIN, plate history, fleet, status | **Now** | Every other line hangs on it |
| V2 | Purchase, lease or loan, with the instalment plan | **Now** | Probably the largest vehicle cost [assumed] |
| V3 | Depreciation and disposal | **Now** (depreciation), later (sale) | Buying a car is not a cost of one month. Its wear is a cost of every month |
| V4 | Insurance | **Now** | No policy is held today |
| V5 | Registration, RTA permits, renewals | **Now** | 16 expired |
| V6 | Servicing | **Now** (visits), later (due by km) | Needs an odometer first |
| V7 | Tyres | **Now** | The most common job: 108 of 357 [notes] |
| V8 | Repairs | **Now** | AED 423,842 of invoices already in hand [notes] |
| V9 | Accidents and claims | **Now** | Fault, police report, claim, money recovered |
| V10 | Cleaning | **Now**, as a simple cost line | |
| V11 | Inspection and handover with photos | **Now** | The only proof of damage, and the only record when no booking was running |
| V12 | Who had the car, when | **Now** | Extends what exists |
| V13 | Mileage | **Now**, one line a day | |
| V14 | Downtime with a reason | **Now** | Garage plan |
| V15 | Trackers, seat sensors, tags | **Now**, as a monthly cost line | |
| V16 | Investor cars | **Later** | Needs your deal terms (decision 6) |

### 2.3 The rest of the company

| Code | Item | Say | Why |
|---|---|---|---|
| O1 | Suppliers and bills | **Now** | One place for every invoice, so nothing is paid twice |
| O2 | Office overheads: rent, licences, software, telecom | **Now** | Needed for Operating Profit |
| O3 | Office staff cost | **Now**, one total a month | Detail stays with payroll |
| O4 | Invoices to hotels, and who has not paid | **Later** for invoices; **now** for recording payments | AED 85,145 is over 90 days old |
| O5 | Bank and cash reconciliation | **Now** | The only outside proof that the figures are true |
| O6 | Card machine fees | **Now** | Already stored. Only needs a line on the statement |
| O7 | VAT support | **Later** | A clean list for your tax adviser, not a filing |
| O8 | Corporate tax support | **Later** | Same |
| O9 | Documents and expiry reminders | **Now** | |
| O10 | Approvals | **Now** | |
| O11 | Unauthorized trips and their money | **Now** | Your answer of 25 December. Section 5A |
| O12 | Investor accounts: what they owe, what is passed on to them | **Now** for who they are; the accounts with C2 | Until then Net Revenue may be too high |

### 2.4 What should stay out

- **The legal books.** The app is not an accounting package: no full double-entry ledger, no VAT or corporate tax filing. It keeps the detail and gives the accountant a clean monthly file.
- **Moving money.** No bank payment, no wallet top-up and no salary transfer from the app. It prepares the file; a person sends it at the bank.
- **Sending e-invoices.** From 2027 these must go through an accredited provider (section 3.3). The app should export to one, not become one.
- **Copying government websites.** No robot signing in to the police or RTA sites. Use files the company downloads, or an agreed feed.
- **Automatic deductions.** The app may propose a charge to a driver. A person decides, every time.
- **Recruitment, chat, dispatch, a passenger app.** Not this product.

---

## 3. Where each figure comes from

### 3.1 The rule

Each kind of cost has **one source**. If a feed supplies it, typing it by hand is refused. If it is typed, no feed adds it again. That single rule prevents most double counting.

### 3.2 The table

"How often" is what the app will expect, and will chase if it does not arrive.

| Code | Item | Source | Who | How often | Proof kept |
|---|---|---|---|---|---|
| D1 | Pay | **Calculated** from your rules, then **approved** by payroll | Finance prepares, Owner approves | Live estimate daily; one run a month | The pay run, line by line; the bank's salary file result |
| D2 | Charging | **Feed**, live now (PowerDrive). For pay: its kWh × your dated rate. For the statement: its recorded cost | nobody | Every 6 hours [notes] | The session record |
| D2 | Unused credit (extra charging) | **Feed**: each wallet's balance, kept once a day from now on | nobody | Daily, above all on the 1st | The balance, with the time it was read |
| O11 | Unauthorized trips | The journeys: **feed**. The answer, the decision and the money: typed | Supervisor; cash desk for money | Within days of the trip | Receipt or bank line |
| O12 | Investor's monthly amount | Typed once as a plan; payments from the bank line | Finance | Monthly | Contract; bank line |
| D2 | Wallet top-ups by the company | Typed when made, or a monthly list from PowerDrive. A feed is **not confirmed.** PowerDrive has a wallet transaction address that *moves* money and must never be called [notes]. Ask PowerDrive: is there a read-only list of wallet credits with date, amount and who paid? Until then, a monthly file or typed total | Finance | Monthly | PowerDrive statement |
| D3 | Salik | **File import, with every crossing**, because tolls are charged per driver. A monthly total is enough only for Gross Profit. Salik offers a monthly statement; its own page says the website covers the past year [web 3]. A business feed or API: **not confirmed** | Finance | Monthly, by the 3rd | The statement file |
| D4 | Fines | **File or typed.** Dubai Police lists companies among users, allows search by plate or traffic code, and emails a list of violations [web 4]. A bulk download or API: **not confirmed** | Operations | Weekly | The police list and the payment receipt |
| D5 | Parking | Typed | Operations | As it happens | Receipt photo |
| D6 | Advances | Typed (page exists) | Cash desk | As it happens | Receipt and signed consent |
| D7 | Cash held | **Calculated** from cash trips, less typed hand-ins | Cash desk | Daily | Receipt photo |
| D9 | Damage, excess | From the accident record | Operations proposes, Finance decides | As it happens | Police report, insurer letter, garage bill |
| D10 | Visa, ID, medical, permit | Typed, or a monthly file from your PRO | HR | As it happens | Government receipt |
| D11 | RTA permit, licence | same | HR | On renewal | Receipt and new card |
| D12 | Training | Typed | HR | As it happens | Invoice |
| D13 | Accommodation | Supplier bill, shared over the residents | HR gives the list of residents; Finance the bill | Monthly | Invoice |
| D14 | Uniform, SIM, phone | Supplier bill plus "issued to" | HR | As it happens | Invoice, signed issue slip |
| D15 | Leave and absence | Typed | HR | Weekly | Leave form |
| D16 | End of service | Calculated from the basic wage and joining date | nobody | Monthly | Contract |
| D17 | Medical insurance | File from the insurer, shared per person | HR | Yearly, then changes | Policy and invoice. An insurer API: **not confirmed** |
| V1 | Car identity | **Feed** (Uber, Yango) plus typed purchase facts | Operations | Once, then changes | Registration card |
| V2 | Lease or loan | Typed once as a plan; the instalments follow by themselves | Finance | Once per car | Contract; bank line per instalment |
| V3 | Depreciation | Calculated | nobody | Monthly | The price, the life and the resale value you set |
| V4 | Insurance | Typed or a file; one policy may cover many cars | Finance | Yearly per car | Policy and invoice. API: **not confirmed**; ask your broker for a spreadsheet of cars, premiums and dates |
| V5 | Registration and permits | Expiry from **Uber's feed**; the cost typed | Operations | Yearly per car | Receipt, new card |
| V6–V8 | Service, tyres, repairs | Typed from the garage invoice; the first history from your workbook | Technician records, Finance the bill | Per visit | Invoice PDF, job card |
| V9 | Accidents | Typed | Operations | Per event | Police report, photos, claim |
| V10 | Cleaning | Supplier bill | Operations | Monthly | Invoice |
| V11 | Handover | Typed on the phone, with photos | Whoever hands over | Each change of driver | 4 to 8 photos, odometer, battery % |
| V12 | Who had the car | **Calculated** from bookings, corrected by the handover | nobody | Daily | |
| V13 | Mileage | **Feed** (CABMAN). FMS: ask InfoTrack what its odometer field means [notes]. Otherwise typed at handover | nobody | Daily | |
| V14 | Downtime | Typed reason; trackers only suggest | Technician | Daily | |
| V15 | Trackers, tags | Supplier bill | Finance | Monthly | Invoice |
| O1 | Suppliers, bills | Typed; later read from an email inbox. The app already reads one mailbox for the card reports [code] | Finance | As they arrive | Invoice PDF |
| O2 | Overheads | Supplier bill | Finance | Monthly | Invoice |
| O3 | Office staff | One typed total | Finance | Monthly | Payroll summary |
| O4 | Hotel payments | Typed (page exists) | Finance | As they arrive | Bank line |
| O5 | Bank | **File import first.** UAE banks give statements as MT940, CSV or Excel, depending on the bank [web 5]. Mashreq publishes a statement API [web 5]. "Open Finance" access for company accounts: **not confirmed** [web 6] | Finance | Weekly | The statement file |
| O6 | Card fees | **Feed**, live now (daily bank email) | nobody | Daily | The bank's report |
| — | Salary bank file (WPS) | The app **makes** the file. A bank guide shows the fields: worker number, bank code, IBAN, start and end date, days, fixed pay, variable pay, unpaid leave days. Negative amounts are refused [web 7]. That guide is from 2016: **ask your bank for its current format** | Finance uploads at the bank | Monthly, before the 1st | The bank's result |

### 3.3 Outside dates that shape the plan

- **Wages are due on the 1st of the next month**, since 1 June 2026. At least 85% of wages due must be transferred on time. From day 5, new work permits can be stopped [web 8, web 9].
- **E-invoicing** for a company under AED 50 million a year: appoint a provider by **31 March 2027**, live by **1 July 2027** [web 10]. November's revenue points to about AED 19 million a year [assumed from one month]. Ask your tax adviser whether your hotel invoices are included.
- **Salik adds 5% VAT** since 1 June 2026: AED 6.30 at peak, AED 4.20 off peak [web 11]. Treat it like charging: the cost includes VAT. Guidance says VAT on costs of exempt local passenger transport cannot be claimed back [web 12]. That fits your charging decision. Your tax adviser should confirm it for the hotel work.

---

## 4. How every input is kept right

### 4.1 What every entry must have

A date, an amount, who entered it, one category from a fixed list, what it belongs to (a car, a person, a fleet or the office), one sentence of explanation, and the proof the category asks for. VAT is a separate box, never guessed. The form shows what will happen **before** saving. The driver account already works this way: it runs the real save, shows the result, and undoes it until you confirm [code]. Every new form copies that.

### 4.2 Stopping duplicates

| Risk | Guard |
|---|---|
| The same invoice entered twice | One supplier and one invoice number can exist once. The garage history shows why: 367 documents were really 239 invoices, and counting documents overstated spend by AED 256,992.70 [notes] |
| The same file imported twice | The file's fingerprint is remembered and refused the second time. The HR import does this now [code] |
| Two statement files that overlap | Each line has its own key (fine number; Salik account, time, gate and car), so a repeated line is skipped and counted |
| Typed and fed | One source per category (3.1) |
| Two people log one payment | Same person or supplier, same amount, same day: a warning that must be answered. Exists for the driver account [code] |

### 4.3 Matching a cost on a car to the driver who had it

A Salik line and a fine carry a plate and a time. The app already has a tested ladder for "who had this car at that moment", built for unbooked trips [code]. Use the same one:

| Step | What the bookings show | Then |
|---|---|---|
| 1 | A booking was running on that car at that minute | Filled in. Strong |
| 2 | The same driver had the booking before and the one after | Filled in. Strong |
| 3 | Only one driver used the car that day | Suggested. A person confirms |
| 4 | Two or more drivers that day | A person chooses |
| 5 | Nobody had a booking | It is the fleet's cost until a person says otherwise |

A signed handover (V11) beats the bookings. **No step charges a driver by itself.** The step used is stored and shown, so a driver can see why.

### 4.4 Who bears it

Every cost starts as 100% the company's. A split is recorded in shares: company, driver, insurer, customer, warranty. The shares must add up to the whole. A driver's share creates one linked line on his account, so the two can never differ. If it is later written off, it returns to the company's cost.

*Example with made-up numbers.* A AED 1,000 repair: insurer 700, driver 100, company 200. The company's cost is 200. The insurer's 700 and the driver's 100 are money owed to the company until they arrive.

**Tolls follow your rule of 25 December.** Cost 800, refunded by the platforms 700, driver 100, company 0. The refund is measured, not assumed. A crossing with no named driver, or made while staff or a garage had the car, stays with the company.

### 4.5 Two people

| Action | Enters | Approves |
|---|---|---|
| Any cost or bill above a limit you set | Finance, technician or HR | Someone else |
| Any charge to a driver (fine, damage) | Operations proposes | Finance |
| The month's tolls, as one run for all drivers | The app works them out; Finance checks the doubtful matches | Owner, with the pay run |
| An unauthorized trip: confirmed, amount, write-off | Supervisor | Finance; Owner for a write-off |
| Pay rules | Finance | Owner |
| The monthly pay run | Finance | Owner |
| Bank details of a driver or supplier | HR or Finance | Someone else, always |
| Any file import | the person who loads it | Someone else |
| Reopening a closed month | Finance asks, with a reason | Owner |

This uses the Approvals page that exists. It works **only between signed-in people**: while sign-in is optional, an anonymous visitor needs no second person [notes]. So C0 comes first.

### 4.6 Corrections

Nothing is edited and nothing is deleted. A correction is a new line that undoes the old one and says why. Both stay visible. This needs the repair in section 1.4, item 2.

### 4.7 Checking against the outside world

| Check | Against | When |
|---|---|---|
| Salik total | The statement's own printed total, then the bank line | At import; then monthly |
| Fines | The police list: every open fine is in the app, and every paid one has a receipt | Weekly |
| Charging | PowerDrive's monthly statement | Monthly |
| Supplier bills | The supplier's statement of account | Monthly |
| Pay | The bank's salary result, per person | Each run |
| Platform payouts | The **bank's** statement, not only the platform's word | Weekly |
| Office cash | A counted figure, entered blind | Weekly |

A file whose lines do not add up to its own printed total is stored with the reason and used for nothing. The card-machine reports already follow this rule [code].

### 4.8 Proof and how long it is kept

Receipts are dated to expire after 12 months; your ruling for garage invoices is 5 years. Corporate tax asks for **7 years** and VAT for 5 [web 13]. A worker's file must be kept at least 2 years after he leaves [web 2]. **Recommendation:** 7 years for anything that supports a cost or pay. Decision 8.

### 4.9 The list of what is missing

This is the most important control. Checking only what was typed never finds what was not. So the app keeps a list of what it **expects**, and shows the gaps:

| Expected each month | "Missing" means |
|---|---|
| Pay for every Company driver who worked or was employed | No approved pay line |
| Salik for every account and each fleet | No statement covers the month |
| Charging | A day with no collection, or a charge on no car |
| Every wallet's balance on the 1st | No reading in the first hours of the month |
| Every company top-up | A wallet received more than was recorded |
| Every investor's monthly amount | No payment, or no plan |
| Every open unauthorized trip | Older than its time limit |
| An instalment for every financed or leased car | No bank line or payment |
| Insurance for every car in service | No policy covers the day |
| Registration for every car in service | None, or expired |
| An odometer reading per car | None for 30 days |
| A reason for every car idle for two days or more | No visit and no reason |
| Rent, telecom, office staff total | Not entered |
| Category for every driver with a booking | Not set (323 today) |

A gap can be closed only by the entry, or by a named person writing why it does not apply ("this car is owned outright"). **While a line has gaps, the line says "incomplete, 8 of 126 missing", and the profit below it stays absent.** That is the house rule applied to typed figures.

### 4.10 Closing the month

1. Days 1 to 5: load statements, clear the missing list, finish the bank match.
2. Finance presses Close. The app refuses while there are gaps, and lists them.
3. The Owner approves. The month locks: nothing dated in it can be added.
4. A late bill goes into the open month, marked "belongs to November".
5. Reopening needs the Owner and a reason, and is kept in the audit log.

---

## 5. Live driver salary, the month-end projection, and the target

### 5.1 The rule this replaces

The app was built on your earlier instruction: salary is **recorded, never calculated**. It is written at the top of the Salary page's code and in the database file that stores the pay basis: no rate is kept anywhere, "deliberately" [code]. **Your request of 2026-12-25 replaces that.** The plan says so openly, so nobody later "fixes" the calculation back out.

What stays from the old rule is its reason: a page must never contradict payroll in front of the person whose wages are the subject. So there are always **separate figures with separate names**:

| Name on screen | What it is | Who makes it |
|---|---|---|
| **Estimated pay** | Worked out by the rules, today | The app |
| **Calculated pay** | The same rules, after the month has ended and the money is final | The app |
| **Recorded pay** | What payroll approved and paid | A person |
| **Difference** | Recorded less Calculated, always shown, with a reason if not zero | The app |

The Income Statement uses Recorded pay. Before it exists, it may show Estimated pay in lighter type marked "est.", and then Gross Profit is marked "est." too. One never quietly stands in for the other.

### 5.2 How a rule is built, so a new rule is a setting and not a new program

A **pay plan** is a named set of rules. Each has versions with a start month. Changing a rate makes a new version from a month onwards. Past months keep the version they were paid on. The old wage sheets show the other **kinds** of rule this company has used: fixed salary, salary plus incentive, half-month periods, hotel drivers and supervisors on their own terms [code, notes]. The design must hold those too.

| Part | Choices |
|---|---|
| Who it covers | Category, subcategory, tier, fleet, hotel or platform driver, or one named person. The most specific wins, the way tier thresholds already work [code] |
| Period | Whole month, half month, or any cut-off day |
| Kind of plan | Company driver on a share · salary · **amount owed to the company** (investor) |
| The base | A list of parts, each added or taken away, each with its own on/off: fares after commission, tips, toll refunds, fare corrections, hotel jobs, recovered unauthorized trips, charging, unused charging credit |
| Rule types | Share by band · fixed amount · amount per day, trip or hour · bonus on reaching a mark · guaranteed minimum · maximum · typed amount |
| How a band applies | **On the whole amount** (your rule) or only on the part above the mark. The choice is compulsory |
| Unit rates | Charging AED per kWh, with a start date |
| Part months | Joined, left, changed category, unpaid leave: by calendar days or by a fixed divisor such as 26 or 30 |
| After the share | Tolls not refunded, in full. Then which deductions, in which order, the most per month, and "carry the rest forward" |
| Legal limits | Kept apart from the plans, with dates and the source |
| Rounding | To the fils, or to the dirham, and at which step |

**A choice nobody has made is stored as "not decided".** The estimate then says which part is not decided. The app refuses to make a final payslip until every choice has an answer. It never picks one by itself.

Anything outside this list needs code. The most likely examples are pay based on a team's result, or a rule that looks back over several months.

### 5.3 The operator's rules

#### The rules as given, 2026-12-25

| Monthly commissionable earnings | Driver share |
|---|---|
| Up to AED 7,000 | 20% |
| AED 7,000.01 to 12,499.99 | 25% |
| AED 12,500 to 14,999.99 | 30% |
| AED 15,000 and above | 35% |

> "The percentage applies to the entire monthly commissionable amount, not just the excess over each threshold. The base is net earnings + recovered black trips − tips − charging − extra charging."

Charging is taken at **AED 1.26 per kWh**. The sheet budgeted AED 1; the operator corrected it.

**With the answers of the same day, for a company driver:**

> **Base** = fares after the platforms' commission + money received from unauthorized trips − charging − unused charging credit (if you choose that, P3)
> **Pay** = share × the whole base − tolls the platforms did not refund − other agreed deductions (P7) + tips (if you agree, P1)

In the design this is one pay plan. It needs no special code.

#### What the rules do

**Pay jumps at each mark**, because the share is on the whole amount:

| At | Just below | At the mark | The jump |
|---|---|---|---|
| 7,000 | 1,400.00 | 1,750.00 | **+350** |
| 12,500 | 3,125.00 | 3,750.00 | **+625** |
| 15,000 | 4,500.00 | 5,250.00 | **+750** |

- **For the driver** this is the target to show. "AED 584 more" means something when it is worth a jump.
- **It also works backwards.** One late charge can take the whole jump away. See 5.7.
- **For the company**, just past each mark a driver earns more and leaves the company **less** than before. It catches up again at about AED 7,467, 13,393 and 16,154. You should know this. It is not a fault in the rule.
- **Charging is shared through the base.** Each AED 100 of charging costs the driver 20 to 35 dirhams of pay, and the company the rest.

**A rough sketch of November** [prod, rough]. Using each person's money after commission, less charging at the fleet's *average* rate: of 242 people with money, about 160 fall in the 20% band, 53 in 25%, 13 in 30% and 16 in 35%. The shares add up to roughly AED 305,000. About 14 people sit within AED 300 of a mark. **This is not a pay figure.** Nobody's category is set, so hotel, fixed-salary and investor drivers are in it, and nobody's own charging is. It only shows the size: driver pay may be about twice the charging bill.

#### Which charging figure to use

Today the two agree. PowerDrive's real price is AED 1.20 plus 5% VAT, which is 1.26. It held to four decimals in October, November and 1 to 24 December [prod].

If they ever part, **recommend:**

- **Pay** uses your stated rate × the kWh recorded. The driver can check it himself, and a price change at PowerDrive does not change his pay in the middle of a month.
- **The Income Statement** always uses the cost PowerDrive recorded.
- The app compares the two every month and warns when they differ by more than 1%. You then set a new rate **from a date**.
- The rate needs a start date now. **From which month does 1.26 apply?** Months already paid at AED 1 keep AED 1.
- One exception: if unused credit is taken off when it is topped up (below), pay must use PowerDrive's recorded dirhams, because a wallet is counted in dirhams and not in kWh.

#### Extra charging: unused credit in the wallet

> **Answered 2026-12-25:** "extra charging is what we may have to give to the drivers. so we top up the portal in powerdrive with money. then the driver uses it. may be they didn't use 200 AED. that's already paid for can be used. that's extra charging."

So the company fills the wallets, and "extra charging" is credit it has paid for that the driver has not used yet.

**The rule that keeps it honest.** For any month:

> used in sessions + (credit at the end − credit at the start) = what was topped up

**Two months, made-up numbers.** The company tops up 500, then 100.

| | Month 1 | Month 2 | Both |
|---|---|---|---|
| Credit at the start | 0 | 200 | |
| Topped up | 500 | 100 | **600** |
| Used in sessions | 300 | 250 | 550 |
| Credit at the end | 200 | 50 | |
| **Wrong:** sessions + credit at the end | 500 | 300 | **800** — 200 is taken twice |
| **Way A, when topped up:** sessions + change in credit | 300 + 200 = 500 | 250 − 150 = 100 | **600** |
| **Way B, only when used:** sessions alone | 300 | 250 | **550**, and the last 50 when he uses it |

- **When credit falls, the line turns round.** In month 2 of way A the line is **+150**: it is given back to the base, because it was already taken off in month 1.
- What comes off is the **base**, not his pay. AED 200 off the base costs him AED 40 to 70, plus a whole step if he is near a mark.

**Still open (P3): when does it come off?** *Recommend way B, only when used.* Then the extra-charging line is always nothing, and charging means the sessions. Reasons:

1. **The office would decide a driver's pay.** Base 15,050 on the last day: 35%, AED 5,267.50. The office then tops up his wallet by 200. With way A the base is 14,850: 30%, AED 4,455.00. He loses **AED 812.50** for credit he has not touched.
2. **Way A cannot be worked out for the past.** The app keeps only the latest balance of each wallet and writes over it every few hours [code]. A month-end balance cannot be read back. Way B works for any month.
3. **Way A takes a driver's own money too.** If he tops up himself and does not use it, his own credit comes off his base.
4. **The money is small.** All linked wallets together hold AED 16,853 today, against about AED 141,000 of charging a month [prod].

Under way B the company does not lose the credit. It is shown as **company money sitting at PowerDrive**, and it is taken back when a driver leaves.

**Who has a wallet today** [prod]

| Group | Count | What their line reads |
|---|---|---|
| Own balance | 214 of 243 linked wallets, AED 16,931. 89 of them charged in the last 30 days and hold AED 15,086 | The rule above |
| Marked "fleet wallet" | 29. **None charged in the last 30 days** | "No credit of his own: he charges against the company's limit." His sessions still count. The extra line does not apply |
| Below zero | 50 | He used more than was put in. The sessions already count. Under way A the minus waits until the next top-up |
| Credit, but no charge for 30 days | 31, AED 1,865 | Company money to take back now |
| Linked to nobody | 51 matches waiting, 24 fleet customers unplaced | On no driver's base. Shown as one total, "credit linked to nobody" |

Thirteen drivers have two wallets or more. They are added together.

**When a driver leaves:** stop top-ups on his last day; take his final sessions; move the credit left back to the company; close the wallet. He is not charged for credit he did not use. Under way A, taking it back returns the same amount to his base. Whether PowerDrive can move credit back is **not confirmed**.

**What must be stored from now on, whichever way you choose:**
1. **Each wallet's balance once a day**, and above all in the first hour of each month. The app already reads all wallets at about 00:17 Dubai [notes]; it only has to keep the figure. **If this starts before 1 January, January can be worked out either way. If not, way A can start only in February.**
2. **Every company top-up:** driver, amount, date, who did it. One line typed at the time, or a monthly list from PowerDrive.

#### A driver who charges with his own money

> **Answered 2026-12-25:** "if a driver pays for charging himself that is not accounted for. but drivers will be specifically spoken to to ensure they don't recharge their account. company will deduct charging cost as per the current structure then start calculating salary."

- **The rule:** every recorded session comes off the base. A self-paid one is not paid back.
- **What it costs him:** he pays AED 100 at the charger, and his base falls by 100, so his pay falls by 20 to 35. He is out **AED 120 to 135**, and more if it takes him below a mark. Drivers should be told this in those words.
- **What the app cannot see today:** a session records its cost, and a wallet has one balance. **Nothing marks whose money it was** [code].
- **How it could flag it:** once daily balances and company top-ups are stored, the app can work out what went into each wallet with the rule above, and compare. "This wallet received AED 350. The company put in 200. AED 150 came from somewhere else." That goes to a person to talk to the driver. It changes no pay by itself.

#### Tolls (Salik)

> **Answered 2026-12-25:** "The actual amount after refund will be charged to the driver. so toll let's say costs 800, and refund is 700, we will show both in statement and charge driver 100."

- Toll refunds are **not** in the base.
- Cost and refund are both shown. The difference comes off his pay **in full, after the share**.

| Your example | AED |
|---|---|
| Salik on his car while he had it | −800.00 |
| Refunded by the platforms | +700.00 |
| **Taken from his pay** | **−100.00** |
| Cost to the company | 0.00 |

- It is worth more to him than it looks: AED 100 of tolls costs him 100. AED 100 of charging costs him 20 to 35.
- **If the refund is larger than the cost** (not stated, P4a): *recommend* charge nothing and carry the extra to next month's tolls. It is usually a crossing that is not on the statement yet.

**This needs Salik per driver, line by line, and that changes the order of the build.** A driver's final pay cannot be worked out from one monthly Salik total. So the toll half of C3 must be finished **before the first real payslip**. Until then every estimate carries the words **"Before tolls"**, and shows the refund that is known.

**Where a refund is not known, he would be overcharged.** Uber states tolls per driver on its daily statement. Bolt does for Egari only. Yango does. **Bolt for Ecosine and all hotel jobs state none** [code, notes]. On those jobs the whole crossing would fall on the driver. That needs a rule (P4b).

**Cash rides.** On most cash trips checked, the passenger paid the toll in cash [notes]. If the driver hands all that cash in, the company already has the refund. The app must count it as a refund once, and not charge him as well.

#### Three plans, not one

> **Answered 2026-12-25:** "different categories are different. Hotel Drivers have basic salary, Investor Drivers need to pay the company one fixed monthly money, and company drivers are on commission."

| Plan | Who | What it is | Still needed |
|---|---|---|---|
| **Company** | Company drivers | The share bands above | Does a New Driver start on the same bands? From which month? |
| **Hotel** | Hotel drivers | A basic salary | The amount or amounts. Anything on top: overtime, tips, a share? If he also drives Uber, does that count? Do tolls come off his salary? From which month? |
| **Investor** | Investor drivers | He pays **the company** a fixed amount each month | See below |

**The investor plan turns the figures round.** The platforms pay the company's account, not the driver. So two readings are possible:

1. **He keeps what he earns.** Then his fares are **not the company's revenue**. The fixed amount is. The company holds his money for a while and owes it to him.
2. **The company keeps the fares** and he pays a fee as well. This seems unlikely, but nobody has said.

*Reading 1, made-up numbers:* he earns 9,000 after the platforms' fee, 1,500 of it already in his hand as cash. His fixed amount is 4,000, and he pays his own charging, 800.

| | AED |
|---|---|
| Company revenue from him | **4,000**, not 9,000 |
| The company owes him: 9,000 − 1,500 − 4,000 − 800 | **2,700** |

**So under reading 1, Net Revenue as shown today is too high** by everything investors earn, less their fixed amounts. **I could not measure how much.** Nobody's category is set, so the app does not know who an investor is. PowerDrive's "investor" group now holds two of our linked wallets, and neither had money in November [prod]. As soon as investors are marked on the Driver category page, the app can state the size for any month.

**Facts needed (I1 to I6):**

| # | Fact | Why |
|---|---|---|
| I1 | Who the investors are | Nothing else can start |
| I2 | Does he keep his platform earnings? | Reading 1 or 2 |
| I3 | The fixed amount, for each, and its start | |
| I4 | **Is it an instalment that ends, or a rent that does not?** On 17 December you described a down payment and a monthly EMI [notes] | An instalment means he is buying the car: the money is not all income, and the car leaves the company's books. A rent means it is income and the car stays |
| I5 | Who pays his charging, Salik, insurance, fines and repairs? | It decides what comes off what is owed to him |
| I6 | What if he earns less than the fixed amount? | He owes the difference. For how long? |

Until I2 is answered, no investor's figures should be used in Gross Profit. The Income Statement should say "investors not separated yet".

#### The questions, and where each stands

| # | Question | State | Answer or recommendation |
|---|---|---|---|
| P1 | Tips are taken out of the base. Does the driver keep **all** of them on top? | **Open** | Recommend yes, on their own line. Fleet-wide AED 9,940 in November [prod] |
| P2 | What is a "recovered black trip"? | **Answered 25 Dec** | "Unauthorized Trips and the money that they bring." Section 5A plans it. Its own questions are U1 to U9 |
| P3 | What is "extra charging"? | **Answered 25 Dec** | Unused PowerDrive credit the company paid for. **Open:** taken off when topped up, or only when used? Recommend when used |
| P4 | Do tolls and refunds count in the base? | **Answered 25 Dec** | Tolls: no. Cost less refund comes off after the share. *Fare corrections* by a platform stay in the base: please confirm |
| P4a | A toll refund larger than the cost? | **Open** | Recommend carry it to next month |
| P4b | Crossings with **no refund to see**: hotel jobs, Bolt on Ecosine, driving to a pickup, driving home | **Open** | Recommend: hotel and Ecosine Bolt crossings during a booking are the company's; every other crossing while he has the car is his |
| P5 | Does a company driver's **hotel job** count in his base, at the full fare? | **Open** | Uber fares count after a 25% fee; hotel fares have none taken off, so the same fare is worth a third more to him |
| P6 | Who is covered, is there a basic salary, from which month? | **Partly answered 25 Dec** | Three plans. No amounts and no start month yet |
| P7 | What else comes off after the share: advances, fines, damage? What order, how much a month? | **Open** | Recommend tolls, then advances in agreed instalments, then decided fines and damage, within the legal limits |
| P8 | If a driver pays for charging himself, is he paid back? | **Answered 25 Dec** | No. "Not accounted for" |
| P9 | A part month: joiner, leaver, leave, car in the garage. Do the marks shrink? | **Open** | Recommend shrink by calendar days for joiners and leavers only |
| P10 | A base **below zero**? | **Open** | Recommend pay is zero, and the minus is not carried forward |
| P11 | Money that arrives **after** payday: its own month, or the next? | **Open** | Recommend its own month until a lock date, then the next |
| P12 | A base of **exactly** AED 7,000.00 | **Open**, small | As written it pays 20%, but exactly 12,500.00 and 15,000.00 pay the higher share. Is that meant? |
| P13 | **One finished past month for one driver of each kind**, with the exact figure payroll paid | **Open** | This is the test. If the app does not reach the same figure, the rules are not complete |

#### Checked against two things the app already has

- **Tier A, B, C is a different ladder.** It uses *last* month's money after commission, **before** charging, against marks the admin sets. None is set [prod]. Your new shares use *this* month's base, after charging. Two ladders on one page will confuse drivers. **Recommend:** the share bands decide pay. Then either drop the tiers, or define a tier as the band a driver reached last month.
- **The "35% line" is not your 35% share.** It is a **lending limit**: what a driver owes plus the cash he holds must stay within 35% of the revenue he generates [code]. No figure is stored today [prod]. The two share a number and nothing else. **Recommend:** keep them apart, call it "Advance limit", and base it on *pay*. At a base of AED 7,000 his pay is 1,400, but 35% of 7,000 is 2,450. The old line would let him owe more than he earns in a month.

### 5.4 One company driver, line by line

> **The driver and his numbers are MADE UP. The shares, the charging rate and the toll rule are yours.** Where a point is still open, the example follows the recommendation and says so.

*Day 24 of a 31-day month. He has worked 22 days and done 220 trips.*

| Line | How | AED | State |
|---|---|---|---|
| Fares after the platforms' commission | | 12,900.00 | Final to Sunday; estimate since |
| Tips | | 180.00 | |
| Toll refunds | | 210.00 | |
| Net Revenue | | **13,290.00** | |
| Less tips | they are not in the base | −180.00 | |
| Less toll refunds | they are not in the base | −210.00 | |
| Plus recovered unauthorized trips | one trip, money received | +150.00 | Final |
| Less charging | 900 kWh × 1.26 | −1,134.00 | up to yesterday |
| Less extra charging | credit went from 60 to 140 | 0.00 | 80 not used yet, so not taken (P3 open). Way A would take 80 |
| **Base** | | **11,916.00** | |
| **Share** | 25% × 11,916.00, the whole amount | **2,979.00** | Estimate |
| Less tolls | cost 260.00, refunded 210.00 | −50.00 | Until C3: "before tolls" |
| **Estimated pay so far** | | **2,929.00** | Estimate |
| Tips paid to him | | +180.00 | P1 open |

**The next step up:** AED **584** more in the base reaches 12,500. At his own average of AED 54.16 a trip that is about **11 trips**, one normal day's work for him. His share would be 3,750.00 instead of 2,979.00: **AED 771 more**.

**Possible by month end, before tolls** (7 days left; his pattern says he works 5)

| | Low | Usual | High |
|---|---|---|---|
| Added to the base per working day | 470 | 540 | 610 |
| Base at month end | 14,266 | 14,616 | 14,966 |
| Share | 30% | 30% | 30% |
| **Estimated pay at month end** | **4,279.80** | **4,384.80** | **4,489.80** |

"On your usual days you finish AED 384 short of the 35% share. **Eight more trips over your five days** reaches 15,000 and pays 5,250.00 instead of 4,384.80: **AED 865 more**."

*After the month:* Calculated 4,340.00 after tolls · Recorded 4,330.00 · Difference −10.00, "rounded by payroll".

### 5.5 "As of today": what is final, what is estimated, what is missing

| Part | How fresh | State today | State later |
|---|---|---|---|
| Trips, all platforms | Every 30 minutes. Uber files a trip about 37 minutes after it is asked for, sometimes 55 [notes] | Close to live | Final next morning |
| Uber fares | Hours later: about 4 on a good day, 15 or more on a bad one [notes] | **Estimated** for today | Priced within a day or so |
| Uber's fee | Comes with the fare, per trip | **Estimated** until the fare arrives | Exact per trip |
| Uber week | Filed Monday to Sunday, after the week closes | **Estimated** | **Final.** On a closed week the trips and the statement agreed to 0.3% [notes] |
| Uber tips and toll refunds | On the daily statement per driver | Missing for today | Final with the statement |
| Bolt, Egari | Bolt's own order figures | Near live | Final |
| Bolt, Ecosine | Bolt refuses this fleet's orders. The commission is worked out from Egari's share (30.3% in November) [prod, notes] | **Estimated** | **Always estimated**, until Bolt grants access |
| Yango | Trips and its ledger, per order | Near live | Final |
| Hotel | The booked fare | Near live. No tip or toll field exists, so no refund can be shown (P4b) | Final when the job closes |
| **Charging: in the base** | Read every 6 hours, a little more often for our own drivers [notes] | Known up to the last reading | Final about a day after month end [assumed] |
| Unused charging credit | Today's balance only | **Not kept by day yet** | From the day it is kept. Not needed if you choose "only when used" |
| Charging on another network | No feed | **Missing.** The app never sees it, so it does not reduce his base | Not covered by your rules |
| Unauthorized trips: in the base | No record exists | **"None recorded"**, never zero | When the money is received (5A) |
| **Tolls: after the share** | Monthly Salik statement, line by line | **Missing.** The estimate says "before tolls" and shows the refund so far | Final with the statement, from C3 |
| Advances | Only if the desk records them | **Missing.** Nothing recorded yet | Exact once recorded |
| Cash held | Cash trips less hand-ins | **"At most"** until hand-ins are recorded. Reduces pay only if you say so (P7) | Exact once recorded |
| Fines, damage | When found | **Missing** until C3 and C6. Reduce pay only after a person decides | Final once decided |

**Charging now decides pay, so its gaps matter.** Of 1,234 charges on 1 to 13 December, 282 were made by PowerDrive customers not linked to any of our people [notes]. Today 51 matches wait for review and 24 fleet customers are unplaced [prod]. Each one means a driver whose base is **too high**. So a driver who worked 10 days or more in an electric car and shows no charge at all goes on the missing list. His payslip waits.

A deduction appears in the estimate only if your rule says it reduces pay **and** the record exists. If nothing is recorded yet, the page says "Tolls for this month are not in yet", never "AED 0". Every line on the driver's page carries one plain word: **Final**, **Estimate** or **Not in yet**.

### 5.6 "What is possible by month end": the method

This is for company drivers. A hotel driver sees his salary and the days counted. An investor sees what he has earned, what he still owes this month, and what will be passed on to him.

1. **Days left.** Take out approved leave and days his car is in the garage.
2. **His own pattern.** Which weekdays he really worked over the last 8 weeks.
3. **His own earnings, after his own charging.** What his recent working days added to the base, adjusted for the weekday. A Thursday brings about 1.13 of an average day and a Sunday 0.78 [notes]. Charging is lumpy, so it is spread by his usual kWh per dirham of fares, at your rate. Once C3 is live, his usual unrefunded toll per working day is taken off too, after the share.
4. **Many possible months.** Fill the days left by drawing from his own past days, 1,000 times. Apply the pay rules to each, then read off low, usual and high. The share jumps, so the average month does not give the average pay. That is why the rules run on every draw.
5. **The range.** The low figure is beaten 9 times in 10. The high figure is reached 1 time in 10. If the range crosses a mark, the page says the chance in words: "about 6 in 10 to reach 30%".
6. **New drivers.** Under 10 working days there is no pattern yet. Use the middle of their category and say so.

**The next step up.** The smallest extra base that reaches the next mark, turned into trips at *his* own average, then into trips per day left. Add whether it is realistic: "you did this on 6 of your last 20 days". If it is out of reach, say what one more normal day is worth instead.

**Care with the company target.** On 24 December, 35 of 126 drivers were on their money target and **only 5 on the trips target**. The fleet averaged 5.85 trips per active driver a day against a minimum of 12 [prod]. A target almost nobody reaches will be ignored. Show the **next step in his pay** first, and the company target second.

This reuses the month target, weekday weights and hourly target that exist (`api/revenue_target.js`, `target_month.js`, `target_weights.js`, `target_hours.js`).

### 5.7 Why an estimate can fall, and how to explain it

**The problem in one example (made up).** A base of 12,540.00 pays 30%: 3,762.00. A charge of 45 kWh from the last evening arrives late: AED 56.70. The base is now 12,483.30 and pays 25%: 3,120.83. A charge of AED 57 took **AED 641** off his pay.

**What can lower it:** a late charge · a wallet matched to him that was not before · a fare Uber corrected or refunded · a card payment reversed · today's estimated fee replaced by the real one · a tip separated from a fare · tolls, when the Salik statement arrives · a top-up of his wallet, if you choose "when topped up".

**What the design does:**

1. **Say how safe a step is.** "Reached" only when he is above the mark by more than his usual day's charging. Otherwise "Reached, but only by AED 40. One charge could change it."
2. **Show what changed.** Every day's figures are kept. The page says: "Down AED 641 since yesterday: a charge of 45 kWh on 30 December came in (−56.70), and that moved you from 30% to 25%."
3. **A lock date.** After it, the month cannot move. Later items go into the next month (P11).
4. **Never take back paid money.** Pay first on what is final, then top up. Do not pay high and claw back.
5. **People near a mark are checked by hand.** On payday the app lists everyone within AED 300 of one. In the November sketch that was about 14 people.

**Payday.** Wages are due on the 1st. The last Uber days can still be unpriced then. With jumps, a small late amount can matter a great deal. Decision 2 covers it.

**Something to watch.** Close to a mark, a driver gains by leaving a charge until the 1st, or by charging on someone else's wallet. The app should flag a sudden drop in charging in the last three days, for a person to look at.

### 5.8 Proving it before a driver sees it

**The pay sum.** For two full months the app calculates and payroll pays as usual. Every difference is explained. **Gate:** two months in a row where every difference is explained and none is the app's fault.

**The projection.** Replay June to November 2026. Pretend it is day 5, 10, 15, 20 and 25, hide everything later (and the last day's Uber fares, to copy the real delay), project, and compare.

| Test | Proposed pass mark |
|---|---|
| Typical error in month-end pay, drivers with 15 or more working days | 15% on day 10 · 10% on day 15 · 5% on day 25 |
| The real result falls inside the range | 75% to 90% of the time |
| Too high or too low on average | Within 3% either way |
| The right share is predicted (20, 25, 30 or 35%) | 80% on day 20 · 90% on day 25 |
| "You are on course for the next step" and he missed it | At most 1 in 5 |

These marks are proposals [assumed]. If day 10 fails, show no projection until the day it passes. After launch, each day's estimate is stored, so the error can be measured for ever.

### 5.9 How a driver sees it

| Way | Good | Bad | Say |
|---|---|---|---|
| **His own sign-in on the phone**, by a code to his number | Private, live, he can question a line, works in any language | Needs a new kind of user; the phone number must be his alone | **Recommended** |
| Personal link by SMS that expires | Quick to build | Anyone he forwards it to sees his pay | Only as an invitation that opens the sign-in |
| WhatsApp | Drivers use it | Needs a business account, approved message templates and a fee per message (about US$0.016, sources disagree [web 14]). Messages show on a locked phone | Later, only to say "your pay page is updated" |
| SMS text | The app already sends SMS [code] | 160 letters, no detail, English only in practice (other alphabets cut it to about 70), shows on a locked phone | A nudge only. No amounts |

**What a driver sign-in needs.** The 14 roles today are all staff. Each says which *kinds* of data a role sees, across fleets [code]. None can say "only your own". So a driver must be a separate kind of user, tied to one person, allowed to open only a short list of his own addresses, with everything else refused. The access design left room for this and put it off because it needs consent wording and someone to answer drivers [notes].

**Before the first driver is invited:**
- Sign-in must be required for everything else. **Otherwise the link you send him opens every other driver's pay too.**
- He must be one person. Someone with an unresolved "same person?" match, or two records that both hold money, would see half his pay, and probably the wrong share. They wait.
- His charging wallet must be matched and confirmed.
- His phone number must belong to him alone. On the charging side, 16 numbers were shared by more than one person [notes].

**Language.** English and Arabic first. Ask which others your drivers read. A person translates the fixed words; the figures are the same.

**Disputes.** Beside each line: "This is wrong". He picks a reason and may add a photo. It goes to a named person with a deadline. If he is right, a correcting line is added. He sees the answer. While it is open, the line says "being checked".

**The words on every estimate:** "This is an estimate, worked out at 14:30 from the trips, money and charging received so far. It can go down as well as up. It is not your payslip and not a promise of pay. Your final pay is on your payslip after the month closes." In his language, beside the figure, not in small print at the foot. A professional should check the wording.

### 5.10 Legal points to check

**Questions for your PRO or lawyer, not advice.** The law text read was an unofficial translation, and later amendments may have changed it.

| Point | What the source says | Ask |
|---|---|---|
| Payday | Wages for a month are due on the 1st of the next [web 8] | May a top-up follow a few days later, once the last money is final? |
| On-time share | At least 85% of wages due, where lawful deductions apply [web 8]. One law firm reads this as limiting deductions to 15% in practice [web 9] | Is that right for us? |
| **Pay that is only a share** | The contract must state the amount or type of wage [web 2] | What does the contract state? Is a fixed part needed? |
| **Tolls charged to the driver** | The law lists the only reasons money may be taken from a wage. A toll difference is not named among them [web 2] | Is it allowed? Does it need his written agreement? Is it better written into the contract as part of how the wage is worked out? |
| **Unauthorized trips** | Penalties only under an approved rulebook, at most 5% of the wage [web 2] | May the fare be taken from pay, or must he hand it in? What must he be told first? |
| **Self-paid charging** | Nothing found on this | He pays, and his base still falls. Is that safe if a driver complains? |
| **Investors** | Not checked | Is he an employee, a buyer of the car, or a customer? The answer decides whether wage law applies at all |
| **Charging inside the base** | Nothing found on this | Is taking charging off the base a "deduction from wages", or part of how the wage is defined? The answer changes which limits apply |
| Loans and advances | Need the worker's **written consent**, and no interest [web 2] | Is a signed app form enough? |
| Money paid by mistake | At most 20% of the wage [web 2] | |
| Penalties for breaking rules | At most 5% of the wage, under a penalty rulebook the Ministry approved [web 2] | Do we have one? Is a traffic fine a "violation" here or a debt? |
| Damage | At most **5 days' wages a month**, more only by a court [web 2] | Does an insurance excess fall here? |
| Everything together | Never above 50% of the wage [web 2] | |
| Recruitment cost | May not be charged to the worker, directly or indirectly [web 2] | Which visa and permit costs are covered? |
| Leave and end of service | 30 days' leave a year on full wage. At the end, 21 days' basic wage a year for five years, then 30, paid within 14 days of leaving [web 2] | What are the "full wage" and "basic wage" of a driver on a share? |
| Is everyone an employee? | Not checked | Investors, and drivers on other permits |

The app will **stop** a pay run that breaks a limit and name it. It will not silently trim the deduction.

### 5.11 What happens to the salary code that exists

| Part | Say | Why |
|---|---|---|
| The Salary grid (`api/public/salary.js`) | **Change** | Becomes the pay run: calculated beside recorded, with the difference |
| "Recorded, never calculated" wording there and in `schema_v77`, `schema_v78` | **Replace** | Old database files cannot be edited, so the new file states the new rule |
| Pay basis columns on the person | **Leave unused** | Nothing writes or reads them. Pay plans take over |
| Cash rule on the person | **Move** to a dated setting | A driver can change arrangement mid-year |
| Entry type `salary` in the driver account | **Keep** | It is Recorded pay: one all-in line per person per period. The parts live on the pay run |
| Entry types `commission` and `incentive` | **Retire** (kept, not offered) | Otherwise there are two ways to record one wage, and the statement reads only one |
| `reimbursement` and `pay_out` | **Keep** | Different events. `reimbursement` is not used for self-paid charging, by your answer |
| `salik` in the driver account | **Keep** | It becomes the month's toll difference, one line, written by the toll run |
| The 35% line (`ledger_policy`) | **Keep, rename** to Advance limit | Not the same idea as the 35% share |
| Wage-sheet reader (`src/salary/sheet.js`, `period.js`, `preview.js`) | **Keep for now, remove later** | Useful only if you want past months loaded, or used as test cases |
| Excel reader (`src/salary/xlsx.js`) | **Keep** | The HR import uses it too |
| Already recorded pay | **Nothing to convert** | There are no entries [prod] |

**You could start now, with care.** December's wages are due on 1 January. If payroll types December into the Salary page as it is, that data stays valid under this plan. But a wrong line cannot be corrected until C0 (section 1.4). So either wait for C0, or enter all drivers in one sitting and check twice.

### 5.12 Technical

- **The base is built up from its parts, never as "statement net less tips".** Uber's statement net per driver **already excludes tips and tolls** (`src/rollup.js`), while the app's Net Revenue **includes** them. Subtracting tips from the statement figure would take them off twice. Base = fares − commission + recovered trips received − kWh × rate (− change in wallet credit, way A only). Toll refunds never enter it: they are read apart from `driver_statement_day.salik` (Uber), Bolt's order (`toll_fee`, Egari only) and Yango's ledger (`card_toll_road`).
- That per-driver figure is the one REVAMP phase R2 will build (tier base plus tips and tolls). **C2 depends on R2.** Do not write a second one.
- Charging per driver joins `charging_session` to a person through `charging_link` (confirmed or automatic only), on `started_at` in Dubai time and `kwh > 0`: the same rule the Charging page uses. A charge belongs to the person whose wallet was used, not to the car.
- Tables: `pay_plan`, `pay_plan_version` (append-only, `effective_month`, prepared and approved by), `pay_rule` (version, order, kind, measure, checked JSON), `pay_plan_scope` (category, subcategory, tier, fleet, person, `effective_from`), `pay_unit_rate` (charging AED/kWh, `effective_from`), `person_employment` (joined, left, basic wage, worker number, IBAN sealed), `person_absence`, `pay_limit` (dated, with its source), `pay_run`, `pay_run_person`, `pay_run_line`, `pay_estimate_day` (one row per person per day, with the parts, so a change can be explained), `pay_query`. Recovered trips come from `unbooked_money` (5A).
- **Wallets.** `charging_user` holds one row per wallet and is overwritten by every read (`ON CONFLICT … DO UPDATE`); no other table holds a balance. New: `charging_wallet_day` (`yc_user_id`, day, balance, hold amount, fleet-wallet flag, limit used, `read_at`; first and last reading of each day) and `wallet_topup` (wallet, amount, day, by, reference, document). Read-only from PowerDrive: its wallet-transaction address moves money and must never be called [notes]. Sessions between midnight and the first reading are added back by their own time.
- **Tolls per driver and month** = matched `toll_crossing` gross − refunds on the same days, never below zero, the rest carried (P4a). The refund on a cash ride that sits inside `cash_collected` is counted once.
- **Investor plan** writes no `salary`. It needs `investor_deal` (person, car, amount, kind: instalment or rent, start, end, who pays charging, tolls, repairs) and a statement of what is owed to him. `whereStatement()` must learn to leave his fares out of company revenue under reading 1, in one place, so every page follows.
- Your rule as stored: `{kind: "share_by_band", applies_to: "whole", bands: [{to: 7000.00, to_inclusive: true, pct: 20}, {to: 12500.00, to_inclusive: false, pct: 25}, {to: 15000.00, to_inclusive: false, pct: 30}, {pct: 35}]}`. The base is rounded to the fils before the band is read.
- One engine, `src/pay/engine.js`, a pure function: (rules, facts, day) to lines. The estimate, the pay run and the back-test all call it. The server computes; no page multiplies.
- It runs in the collector after the :15 and :45 roll-ups and writes `pay_estimate_day`. The API reads one row. The API box has 512 MB and is capped at 320 MB of heap [code], so nothing heavy runs in a request.
- Driver identity: principal kind `driver` with a `person_id`; routes only under `/api/me/*`; a new manifest grain `self`; no parameter may name another person; refused everywhere else, including in open mode; `no-store`.
- An approved pay run writes one `salary` line per person, `source_ref = pay_run:<id>`; the transfer writes `pay_out`.
- Tests that must fail when undone: 7,000.00 against 7,000.01; 12,499.99 against 12,500.00; 14,999.99 against 15,000.00; tips off once only; toll refunds never in the base; tolls after the share and not before; cost 800 and refund 700 charge exactly 100; a refund above the cost charges nothing; sessions plus change in credit equals top-ups over two months; the same credit never taken twice; a falling balance gives back; a fleet-wallet driver has no credit line; a self-paid session comes off and is not paid back; an investor's fares are not in company revenue once he is marked; a base below zero; a rate change from a month; a late charge crossing a mark.

---

## 5A. Unauthorized trips and the money they bring

> **The operator, 2026-12-25:** "Unauthorized Trips and the money that they bring. we will work on this comprehensively as well."

An unauthorized trip is a journey in a company car, with someone aboard, that no platform booked. Your pay rule adds the money recovered from such trips to a driver's base. So this section has two jobs: get the money back, and be fair to the driver.

### 5A.1 What exists today

| Part | What it does | Where |
|---|---|---|
| Detection | Every half hour, compares each occupied journey with every booking on Uber, Bolt, Yango and the hotel portal. Fifteen minutes of slack each side | `src/reconcile.js` [code] |
| Three witnesses | CABMAN's seat pad · FMS's live passenger count · FMS's own journey record | [code] |
| Set aside, not accused | Too short, parked, a gap in the tracker, a stuck sensor, or a platform that was not collected that day | [code] |
| Who was driving | A five-step ladder from the bookings. **Always an inference**, and labelled so | `api/unauthorized_sql.js` [code] |
| Pages | Unauthorized trips · All unauthorized trips · one journey · a tab on the driver page, the car page and the phone | [code] |
| A value | Kilometres × the fleet's own AED per km. Called "revenue forgone, not a cash cost" | [code] |
| A text to the driver | "Please Register your trip from X to Y – z km with your supervisor". By your ruling it never says "unauthorized". At most 3 a day per person | `src/driver_sms.js` [code] |

**What does not exist** [code]: a case that stays open until someone answers it · the driver's answer · a decision · an amount · any money received · a write-off · any way to close one. Every route on this subject only reads. What a supervisor does after the text is not in the app.

**A technical fact that shapes everything.** The detected journeys are **not a permanent record**. Each pass deletes its days and writes them again, and a weekly pass does it for many months back [code, notes]. A journey can change its start time or vanish when a late booking explains it. So money cannot hang on that table. A case must be its own record, with a frozen copy of what was seen.

### 5A.2 How big it is

| [prod] | November 2026 | 1–24 December |
|---|---|---|
| Journeys matched to a booking | 15,611 | 8,838 |
| **Journeys no booking explains** | **1,230** | **718** |
| Kilometres on them | 18,437 | 13,023 |
| At the fleet's average fare per km | AED 4.63 | AED 4.47 |
| **Value if all had been sold rides** | **AED 85,363** | **AED 58,213** |
| Could not be judged | 165 | 77 |

**AED 85,363 is not money that is owed.** It is a ceiling, and a loose one. The next part says why.

### 5A.3 How far the detection can be trusted

**The weak point is known.** FMS files a passenger count of 1 or more on **every** journey: 234,824 of 234,824 checked in September [notes]. So on an FMS car, "someone was aboard" may only be the driver. The journey record alone proves the car moved, not that it carried a passenger.

I looked at the last 20 days of November: 738 journeys [prod, one reading].

| Test | Journeys | Share |
|---|---|---|
| All | 738 | 100% |
| Only FMS's journey record: **no real seat evidence** | 382 | 52% |
| Shorter than 4 km | 237 | 32% |
| Within 30 minutes of a booking: probably driving to or from it | 162 | 22% |
| **Passes everything:** 4 km or more, away from any booking, a seat pad or live count saw someone, and one driver is named | **213** | **29%** |
| …and his own bookings sit on both sides of it | 29 | 4% |

The 213 cover 4,225 km, about AED 19,600 in 20 days. **So the honest size is nearer AED 30,000 a month than AED 85,000**, before anyone has asked a driver a single question.

**Who was driving, November** [prod]: named by his own trips on both sides 140 · by the last Uber trip on the car 579 · the only person with the car that day 425 · several people possible 68 · nobody 18. There is no record of who really drove, so nobody can say how often this is right [code].

**Ordinary reasons for a journey with no booking:** going home or starting the day · moving between yards. The garage study found cars moved that way with no booking [notes] · a garage or a charger · a colleague or family aboard · a booking entered late · a platform that was not collected · a tracker with the wrong clock or filed under the wrong plate.

**So a detection is a question, never a finding.** Three grades:

| Grade | When | What happens |
|---|---|---|
| **Strong** | Passes every test above, and the platforms were all collected | A case opens and the driver is asked |
| **Possible** | One test fails: no seat evidence, or the driver is known only from who had the car that day | A person looks first. Asked only if that person says so |
| **Weak** | Short, near a booking, starts or ends at a known place, wrong clock, several drivers | Counted. No case, no text |

**Known places** are new: a list of yards, garages, charging sites and staff housing. A journey between two of them is explained by itself. The garage plan's list of garages and visits feeds it.

### 5A.4 The path of one case

| Step | Who | What is recorded | Time limit [assumed] |
|---|---|---|---|
| 1. **Detected** | The app | Frozen copy: car, times, places, km, which witness, grade, who is named and why | |
| 2. **Reviewed** | Supervisor | Ask, or set aside with a reason. Strong cases may be asked at once | 1 day |
| 3. **Asked** | The app, by today's text | When, to whom | At once; nothing between 23:00 and 07:00 |
| 4. **Answered** | The driver to his supervisor; later on his own page | His words, and one reason from the list | 2 days |
| 5. **Confirmed**, or **Refused** | Supervisor. A second person if money comes off pay | Confirmed: it was a paid ride. Refused: the reason | 5 days |
| 6. **Amount** | Supervisor | What the passenger paid, how, and the proof. The estimate stays beside it | with step 5 |
| 7. **Recovered** | Cash desk | Money received: date, amount, how, receipt. It can come in parts | by month close |
| 8. **Written off** | Someone else than step 5 | What will not be recovered, and why | by month close |
| **Explained** | The app, at any step | A booking turned up that covers it. The case closes by itself | |

**Reasons to refuse:** booking entered late · car moved for the company · garage or charging · allowed private use · colleague or family, no payment · not me: the wrong driver · tracker or seat fault · other, in words.

Nothing is deleted. A closed case can be opened again with a reason.

### 5A.5 What a trip is worth: the estimate

Today every kilometre is worth the fleet's average. That is poor for one trip: a 5 km ride earns far more per km than a 40 km one. **Recommend**, in this order, and print which was used:

1. The middle fare of our own past bookings between the same two areas, in the same part of the day, where there are at least 10.
2. The middle fare for that distance.
3. The fleet's AED per km, as today.

It is shown as a range and always with "est.": "**est. AED 60 to 95**, from 34 bookings like it". The estimate starts the conversation. **It is never charged by itself.** What counts is what was paid. If the driver's figure is far below the range, the page says so, and a person decides.

### 5A.6 The money: who records it and with what proof

- **Recorded by** the cash desk or a named supervisor, on the case. **Checked by** a second person.
- **Ways it can arrive:** cash handed in · bank or card · paid by the passenger to the company · taken from pay, only with his agreement and within the legal limits.
- **Proof:** a receipt photo for cash, or the bank line.
- **It must not go through "Cash handed in" as it is today.** That entry lowers the cash he holds from *booked* rides. This cash was never in that figure. Mixed together, he would look as if he had settled fares he still holds. It needs its own entry type.

### 5A.7 Never counted twice

One trip can bring money in by two doors: registered as a booking in the hotel portal, or recorded here. **One trip, one door.**

- **Registered in the portal.** The booking arrives with the next collection. The matcher finds it against the journey, and the case closes as "Explained by a booking". Its money is in Net Revenue already, through the hotel line. **It is not a recovered trip and is not added to the base again.**
- **Recorded here.** The case holds the money. If a booking later turns up over the same journey, the app stops and asks a person to choose. One of the two is reversed.
- **What the portal shows today.** It has a mark for a missing trip. **None of November's 1,188 hotel bookings carries it** [prod]. So if supervisors do enter such trips there, they look like any other booking.
- **Correction to an earlier version of this plan:** the portal's "approved by operator" mark is explained in the code. It is about billing approval at one property and has nothing to do with these trips [code].

**Recommend:** a paid ride the driver declares goes into the portal **before** the journey is matched, like any booking. Anything found by the app is recorded on its case. Then the two never meet.

### 5A.8 Where it sits in the figures

- **Income Statement:** its own line, **Recovered trips**, inside Gross Revenue, with no commission. Only money **received** is counted. The estimate never is.
- **The driver's base:** the same received amount is added. *Made-up example:* the estimate was 83, the passenger paid 70 in cash, and he hands in 70. The base rises by 70. At 25% he earns 17.50 of it.
- **Which month:** recommend the month the money arrives, because the month of the trip may be closed (U8).
- **Where the money is:** cases confirmed and not yet paid show as "Confirmed, not yet recovered". They are not revenue.
- **Trips Completed and the targets:** not counted there. They are shown beside them.
- **VAT on such fares:** ask your tax adviser.

**One thing in the rule to think about.** The whole recovered amount goes into the base. So a driver who takes a private ride, is found, and hands over the fare still earns 20% to 35% of it. That may be right, to encourage honesty. It may also make it worth the risk. That is question U1, the first one to answer.

### 5A.9 Fairness: a wrong detection, and how he disputes it

A wrong detection tells an honest man he stole. Guards:

1. **No money comes off on a detection.** Only on a confirmed case, decided by a person, seen by a second.
2. **Neutral words.** Keep your ruling: "please register your trip". On his page: "A trip with no booking: 14 Nov, 21:10, 18 km. What was it?"
3. **He sees the evidence:** the map, the times, which witness, and why he was named ("you had the trip before it, ending 44 minutes earlier").
4. **"It was not me" stops everything** until a person has looked. If two people had the car, neither is asked first.
5. **No answer is not a confession.** After the time limit it goes to a person.
6. **Refused cases disappear from his record.** Only confirmed ones count, anywhere.
7. **Refusals teach the filter.** Three "seat fault" answers on one car open a job for the technician, and that car stops producing cases.
8. **He can appeal** a confirmed case to someone who did not decide it.

Names and accusations are personal data. Named cases wait for sign-in; counts do not.

### 5A.10 Repeat behaviour

Count **confirmed** cases only, per driver and per car, over 90 days, for each 100 hours driven. In the 20-day sample the 213 strongest journeys sat on 59 people. Twelve people had five or more, and five people had 67 of them [prod]. **None is confirmed, so that says where to look first and nothing about anybody.**

- Many cases on one **car** with different drivers: suspect the sensor.
- Many on one **driver** over several cars: a pattern to discuss.
- Same place, same hour, every week: a private client.

What follows from a pattern is your decision (U6). Any penalty needs a rulebook the Ministry has approved, and is limited to 5% of the wage [web 2].

### 5A.11 The monthly page

| Line | November would open with |
|---|---|
| Journeys no booking explains | 1,230 [prod] |
| Set aside as weak | to be counted |
| **Cases opened** | |
| − explained by a late booking · − refused, by reason · − confirmed · = **still open**, with age | must add up |
| Confirmed: estimate, received, written off, still to come | must add up |
| Recovered, as a share of confirmed | |
| Refused, as a share of answered: **the false-alarm rate** | the figure that says whether to trust the rest |
| Cars watched, and days watched | 111 cars, 30 of 30 days [prod] |

The first two rows are already in the app. If the false-alarm rate is above one in three [assumed mark], the strong grade is too loose, and the texts should stop until it is fixed.

### 5A.12 It depends on the sensors

- **CABMAN has gone silent.** It watched 41 cars in November. In December its last reading was on the **11th** [prod]. FMS still watches 67 cars.
- CABMAN's seat pad is the best witness there is. Without it, those cars produce no cases at all. **A lower December count is not better behaviour.**
- So every figure is given **per car watched per day**, and the page names the cars nobody is watching.
- Cars with both trackers disagree about where the car is [notes]. Their CABMAN journeys never open a case by themselves.

Getting CABMAN back is worth more than any filter.

### 5A.13 Questions for the operator

| # | Question | Recommendation |
|---|---|---|
| U1 | Does a driver earn his share on a trip **the company had to find**? | Full share if he registers it before he is asked. No share if it is found first; the money still comes in |
| U2 | If he says no money changed hands, or cannot prove the fare, what is owed? | What a person decides, never the estimate by itself |
| U3 | **Where do supervisors write registered trips today?** May we have November's list? | Needed before the build. It also shows how good the detection is |
| U4 | What private use of a car is allowed: home, food, charging, family? | Write it down and give it to drivers. Without it, "refused" has no meaning |
| U5 | Who reviews, who approves, who may write off, and how quickly? | Supervisor, Finance, Owner; 1, 5 and 30 days |
| U6 | What happens after repeated confirmed cases? | A talk, then a written warning. Check with your lawyer |
| U7 | Which places are yours: yards, garages, chargers, staff housing? | One list, shared with the garage plan |
| U8 | Is the money counted in the month of the trip, or the month it arrives? | The month it arrives |
| U9 | How far back? | From the start date only. More than 1,200 older journeys were on file in September [notes], and nobody can answer for them fairly |

### 5A.14 Technical

- Tables: `unbooked_case` (car or plate, start, end, frozen evidence JSON, grade, `person_id`, how named, status, opened at) · `unbooked_case_event` (every step, who, when, why; append-only) · `unbooked_money` (case, amount, way, received on, document, ledger entry; append-only, reversible) · `known_place` (kind, pin, radius, retired).
- **Match a case to detections by car and overlapping time (±15 minutes), never by the row's key.** `occupancy_segment` is deleted and rewritten on every pass, and FMS's final record can start 20 minutes off its first one. `src/driver_sms.js` already matches this way.
- A job after each reconcile: opens cases, freezes evidence, closes the explained ones, and never touches a decided one except to raise a flag.
- Money stops the clock: a case with money and a booking over the same journey goes to a "choose one" queue. Recording money on a case that already overlaps a booking is refused.
- New entry type `unbooked_fare` in its own book, so cash in hand is not touched.
- The page reads stored cases. Today's "who drove" list is worked out on every read and is heavy: a month took 5 to 25 seconds for each page [prod].
- Access: case names are class ACCUSE, money is CASH, monthly counts are REV.
- Tests that must fail when undone: a booking that arrives late closes the case and adds nothing twice; a case survives a full re-run of the matcher; a weak journey sends no text; "not me" blocks the charge; an estimate never reaches the Income Statement; November's opened, explained, refused, confirmed and open cases add up.

---

## 6. Data model

### 6.1 One ledger or several?

**Two books, plus the feeds, read by one function.**

- **The driver account** (`driver_ledger`, exists). Between one driver and the company. "He owes 600."
- **The cost book** (new). What the company spent and who bears it. "The fine was 600."
- **The feeds stay where they are.** Charging alone is 4,584 rows in November. They are read, never copied.

Why not one book? A fine paid is two facts: money left the company, and the driver now owes it. In one table, one of them gets lost or both get added. The app's own notes warn against that [code]. Why not a book per kind of cost? Because then every report must know them all, and one is forgotten: the same way commission is ignored today.

One server function, `costStatement(from, to, by)`, reads the feeds, the cost book and the pay runs. Every page asks it. It sits beside `whereStatement()`, which does the same for income.

### 6.2 Technical: the tables

**Cost book (C1)**

| Table | Key and main columns | Links |
|---|---|---|
| `cost_category` | `code` PK · statement line · attaches to (car, person, fleet, office) · **source mode** (feed, import, manual, calculated) · needs document · second person above · chargeable to driver (never, by rule, on fault) · cadence · capital · active | A registry like `ledger_type`: retired, never deleted |
| `cost_entry` | `id` · category · net, vat, gross (`gross = net + vat`) · service from and to · instant, if any · description · source, source ref, import batch · `reverses_id` (unique) · entered by, at · approved by, at | `car_id` (from C5; the plate as written until then), `person_id` → `driver(id)`, `fleet_id`, `supplier_id`, `bill_id` (from C6), `document_id` |
| `cost_share` | entry · bearer (fleet, driver, insurer, customer, warranty) · amount · reason | `ledger_entry_id` → `driver_ledger(id)`, unique. A deferred trigger holds the sum to gross |
| `supplier` | `id` · name · kind · TRN · contact · retired | A **garage is a supplier** with pins in `supplier_site` |
| `document`, `document_blob` (built in C0) | `sha256` PK for the bytes · type · store (`db` or `spaces`) · retained until · issued, expires · supersedes | Holder: person, car, supplier or entry |
| `statement_import` | kind · account · covers from, to · file sha256 unique · stated total, read total · status and why | The pattern of `ni_report` |
| `expected_exception` | category, month, car or person · reason · by | Feeds the missing list |
| `period_lock` | month · book · closed by, at · reopened by, why | Checked by every write, inside the transaction |

**Wallets (C0):** `charging_wallet_day`, `wallet_topup` (5.12). **Unauthorized trips (CU):** `unbooked_case`, `unbooked_case_event`, `unbooked_money`, `known_place` (5A.14). **Investors (C2):** `investor_deal`.

**Salik and fines (C3)**

| Table | Key and main columns |
|---|---|
| `toll_crossing` | unique (account, crossed at, gate, plate as written, tag) · net, vat, gross · `car_id` · matched person · match step · import |
| `fine_notice` | unique (authority, fine number) · car · occurred at · violation · amount, discount, black points · matched person, step · decision, by, at · cost entry |

**Cars (C5; `accident` and `car_responsible` arrive with C6)**

| Table | Key and main columns |
|---|---|
| `car` | `car_id` PK · `vin` unique · make, model, year · status (in service, garage, out of service, sold, returned) · owner kind (company, lessor, bank, investor) · in service from, to |
| `car_plate` | `car_id` · plate · fleet · from, to · one open row per plate and one per car |
| `car_finance`, `car_finance_schedule` | kind · supplier · down payment · instalment · term · residual · due date, principal, interest |
| `car_policy`, `car_policy_car` | insurer · policy number · from, to · premium share per car · excess · co-insurance % |
| `car_day_state` | car · day · worked, moved, parked, dark, garage · odometer | 
| `car_handover` | car · from person, to person · at · odometer · battery % · condition · photos |
| `accident` | car · driver · at, place · fault · police report · claim number, state · excess · recovered |
| `car_responsible` | car · staff member · from, to |

**Garage (C6).** As GARAGE-PLAN, with four changes so the two plans fit:
1. `garage` becomes `supplier` plus `supplier_site`.
2. `garage_invoice` and `garage_line` become `supplier_bill` and `supplier_bill_line` (work type, parts, labour, quantity, VAT, warranty), shared with every other bill.
3. Police report, fault and insurer move from the visit to `accident`, because one accident can need two visits.
4. `car_owner` (the responsible staff member) is renamed `car_responsible`, because "owner" will mean the legal owner.

`garage_visit`, `garage_visit_event`, `car_day_state` and the fifteen work types stay as you ruled.

**Company (C6 to C8).** `supplier_bill` (unique supplier + number) and `supplier_bill_line`, from C6 · then `supplier_payment` and what it pays · `bank_account` · `bank_txn` (unique account + bank reference) · `bank_match` · `customer` · `customer_invoice` · `customer_invoice_line`; `hotel_payment` gains an invoice link.

### 6.3 Technical: checked against the real constraints

| Constraint found | What the plan does |
|---|---|
| A person is `driver.id`; `person_key` is for totals only [code] | Every new table uses `person_id` |
| Two person records fold only while neither holds money, and a foreign key once blocked **every** fold [code, schema_v134] | Every table with `person_id` is added to the same three places: the money test in `src/persons.js`, the re-point list in `api/person_merge_routes.js`, and the merge test. A test fails if a new `person_id` table is missing from them |
| `vehicle` is keyed on the **plate**, one fleet per plate, overwritten in place; its fleet never changes once set [code] | A car is keyed on `car_id` with the VIN unique, and its plates are dated. Every car carries its own VIN and none appears on two plates (138 checked in September, 139 cars since [notes]), so the first fill is clean |
| A plate may be reused, or a car may move fleets | Trips join by plate **and date**. The fleet is the car's on that day, stamped on the cost row |
| 132 plates that were never cars [notes] | `car` is filled from VINs, never from `vehicle` |
| Any table with a `fleet_id` gets the one-fleet filter automatically [code, schema_v124] | Use a text `fleet_id` on every cost table. Tables without one are refused to one-fleet readers |
| `money_event` is wiped and rebuilt every 15 minutes [code] | Nothing typed is ever written there |
| A driver account type has a fixed direction [code] | Add one "correction" type per book per direction; readers drop reversed pairs. **Do it now, while the table is empty.** The same was done once before (schema_v79) |
| Old database files are never edited | One new numbered file per phase, registered in `src/schema_files.js` |
| Receipts allow images only [code] | New `document` table; the receipt table is left as it is |
| `api/server.js` is sliced by `test/mount.mjs`; every route needs a manifest entry [code] | New route modules, mounted in both, declared in the manifest by hand edit |
| A cached page can show the figure from before your own save [notes] | Cost and pay reads go on the never-cache list, or the cache version learns the new tables |

### 6.4 Technical: access

New kinds of data: **COST** (company and vehicle costs; it takes the place of the garage plan's GAR), **PAYR** (pay rules, contract terms, pay runs), **BANK** (bank lines and account numbers, sensitive).
New actions: `cost.record`, `cost.approve`, `driver.charge`, `pay.rules`, `pay.run.prepare`, `pay.run.approve`, `bank.import`, `period.close`, `period.reopen`, `car.edit`, `handover.record`, and the garage plan's own.

---

## 7. How it reaches the screens

### 7.1 The Income Statement, all the way down

Names above Gross Profit are the REVAMP-PLAN's and do not change. The rest are proposed additions to the same list (`api/public/terms.js`).

| Line | Source |
|---|---|
| Gross Revenue − Platform Commission + Tips + Tolls + Refunds = **Net Revenue** | exists |
| … with **Recovered trips** as its own line in Gross Revenue: money received only | 5A |
| … with **Investor amounts** as its own line, and investors' fares taken out, if they keep them | 5.3 |
| − Charging cost (with VAT): what was used, not what was topped up | exists |
| − Driver pay | pay runs |
| − Salik paid (with VAT), **less tolls charged to drivers**. Refunds stay above, in Net Revenue | statement and toll run |
| = **Gross Profit**, Gross Margin % | |
| − Vehicle Costs: lease and depreciation, insurance, registration, servicing, tyres and repairs, cleaning, trackers | cost book |
| − Driver Employment Costs: visa and permits, medical, accommodation, training, uniform and SIM, leave, end of service | cost book |
| − Card and bank fees | already stored |
| − Office Overheads: rent, staff, software, other | cost book |
| = **Operating Profit** | |
| − Finance cost (loan interest) − Corporate tax = **Net Profit** | later |

Fines and repairs a driver or insurer bears are not in it. They are money owed to the company. **Charging credit not used yet** is not a cost either: it is company money at PowerDrive, AED 16,853 today [prod]. It belongs on Where the money is.

**Your toll example on the statement:** Tolls refunded +700 (in Net Revenue), Salik paid −800, charged to drivers +100. Effect on profit: nothing.
Each line says one of: a figure, "incomplete, N missing", or why it is absent. **A profit appears only when every line above it is complete**, or when a closed month names its exceptions.

### 7.2 Profit per driver and per car

- **Driver:** Net Revenue − pay − charging − Salik he did not bear = **Driver Gross Profit**. Then his employment costs. For an **investor**: his amount, less any cost the company bears for him.
- **Car:** Net Revenue − charging − Salik − a share of pay (by the days each driver had it) = **Car Gross Profit**. Then its vehicle costs = **Car Profit before Overheads**.
- Office overheads are not spread over cars. Any split would be invented.
- Both lists add up to the fleet's line, with "not placed on any car" as its own row.

### 7.3 The driver page

Tabs in statement order, as REVAMP R8 says: Summary · Income Statement · **Pay** (estimate, range, next step, past payslips) · Cash position · **Costs and fines** · **Papers** · then activity, quality and trips.

### 7.4 The car page: the car's whole file

Summary (state, driver now, profit this month, next paper due) · Car profit · Ownership and finance · Insurance and papers · Garage history · Accidents · Handovers with photos · Drivers · Mileage and charging · Trips · Safety. One button asks for it all as one Excel file, built in the background.

### 7.5 The menu

It fits REVAMP §6. New items are in bold.

- **Finance — Statements:** Income Statement · Revenue by platform · Cost of Revenue: charging · Cost of Revenue: driver pay · **Cost of Revenue: Salik** · **Vehicle costs** · **Profit per car** · **Profit per driver**
- **Finance — Cash & Receivables:** as planned, plus **Suppliers to pay**
- **Finance — Reconciliation:** as planned, plus **Bank match** · **Missing entries** · **Month close**
- **Record:** as planned, plus **Supplier bill** · **Cost** · **Fine** · **Salik statement** · **Pay run** · **Bank statement**
- **Drivers:** as planned, plus **Leave and absence**
- **Compliance & records:** as planned, plus **Papers due** (people and cars in one list)
- **Fleet:** as planned. Unbooked journeys gains **Cases** and **Recovered money**. Plus **Off the road** · **Garage** · **Accidents** · **Handover**
- **Set-up:** **Pay rules** · **Cost categories** · **Suppliers** · **Cars**

Reports hold no forms. Every report line links to its Record page with the car or driver already chosen, as REVAMP rules.

**The phone.** Five tasks belong there: handover with photos, garage visit, fine or accident, cash, and a supervisor answering an unauthorized trip. Everything else stays on the desktop. The driver's own page is separate.

---

## 8. Phases

Size is counted in things to build, never in time. T = tables, R = routes, P = pages or tabs, I = imports, J = nightly jobs. All counts are estimates [assumed].

Every phase ends the same way: tests that fail when the change is undone, the notes updated, deployed after your approval, and **checked on production with every form filled and every page photographed**.

### C0 — Safe to hold this data  ·  T 4 · R 5 · P 2 · I 0 · J 2
- **Built first, before 1 January:** each charging wallet's balance kept every day.
- **Built:** a place to record company top-ups; corrections in the driver account; the "incomplete" rule on Driver pay; the document store (PDF and photo); reminders for expired papers, including those with no date; new data kinds and actions in the access model.
- **You provide:** a working account for each staff member; then sign-in set to Required. A fresh HR export. A category for all 323 people, **investors and hotel drivers first**. Answers to the 51 waiting charging matches and the "same person" queue.
- **We know it works when:** a wrong salary can be reversed and the statement returns to the fils; one salary entry reads "incomplete, 1 of N"; the 16 expired registrations appear in the reminders.
- **Unlocks:** everything else. Without it, the rest should not hold pay or ID papers.

### C1 — The cost book, Salik total, recorded payroll  ·  T 7 · R 8 · P 4 · I 2 · J 1
- **Built:** cost categories, suppliers, cost entries with shares and approval; the Salik statement import, keeping **every crossing** and its total; the payroll month recorded with a completeness check; card fees on the statement; the Missing entries page; month lock.
- **You provide:** December 2026 or January 2027 payroll totals per person; the Salik statement for each account; one real Salik statement, to see its columns.
- **We know it works when:** the imported Salik adds up to the statement's own total; the same file twice is refused; Net Revenue is unchanged to the fils; Gross Profit appears for one month and disappears when one driver's pay is removed.
- **Unlocks: Gross Profit.**

### CU — Unauthorized trips and the money they bring  ·  T 4 · R 8 · P 4 · I 0 · J 2
- **Can start now:** known places, grades, better estimates, the monthly counts. **Waits for sign-in:** named cases, answers and money.
- **Built:** cases with a frozen copy of the evidence; review, ask, answer, decide; money received with proof; write-off; the monthly page; closing a case when a booking turns up.
- **You provide:** answers to U1 to U9; the supervisors' list of registered trips for one month; your yards, garages, chargers and staff housing; the private-use rule.
- **We know it works when:** a trip registered in the hotel portal closes its case and adds nothing twice; a case survives a full re-run of the matcher; opened = explained + refused + confirmed + open, to the last case; of 50 strong cases asked, the false-alarm rate is known and is under one in three [assumed mark]; an estimate never reaches the Income Statement.
- **Unlocks:** the "recovered" part of the base; real money; a fair record.

### C2 — Pay plans and live salary, staff only  ·  T 14 · R 9 · P 3 · I 1 · J 2
- **Needs:** REVAMP R2 (Net Revenue per driver); P1, P3, P5, P6, P7 and P9 to P11 answered; I1 to I6 for investors; categories set and charging wallets matched (C0).
- **Built:** the engine; three plans: share, salary, investor; the dated charging rate; the pay rule screens; leave and absence; the daily estimate with what changed; the month-end range; the next step; the pay run with two people; investors' fares separated from company revenue; and the back-test.
- **You provide:** the answers; the hotel salaries; the investor deals; one finished past month per kind of driver (P13); who prepares and approves.
- **We know it works when:** the past months come out at payroll's own figure to the fils; each mark is right to the fils on both sides; tips and toll refunds never reach the base; every driver's charging adds up to PowerDrive's total, with the unmatched part named; the back-test passes 5.8; changing a rate from February leaves January unchanged; a run over a legal limit is stopped.
- **Unlocks:** driver pay **every day**, marked "est., before tolls". The shadow run starts, but **a month counts as clean only once tolls and recovered trips are in it**.

### C3 — Tolls per driver first, then fines  ·  T 2 · R 6 · P 3 · I 2 · J 1
- **The toll half comes before the first real payslip**, because of your rule of 25 December. The fines half can follow.
- **Built:** each crossing matched to a driver by the ladder (4.3); the refund beside the cost, by platform; the month's toll run; doubtful crossings to a queue; then each fine, its decision and its charge; the police list import.
- **You provide:** the Salik statement with every crossing, for each account; answers to P4a and P4b; the fines list; the rule on fines; whether old fines are loaded, and from when.
- **We know it works when:** a hand-checked sample of 100 crossings and 30 fines names the right driver; cost − refund − charged to drivers = what the company bore, to the fils; a crossing with no driver is charged to nobody; a cash ride's toll is refunded once; the lines add up to C1's total.
- **Unlocks: the first real payslip.** True cost per driver; fair deductions.

### C4 — The driver's own pay page  ·  T 2 · R 6 · P 2 · I 0 · J 1
- **Needs:** C0 fully done; C2 through two clean shadow months; the toll half of C3; CU, so that recovered trips are in his base.
- **Built:** the driver sign-in by phone code; the "me only" addresses; the page in the chosen languages; the "This is wrong" queue; the invitation SMS.
- **You provide:** the languages and someone to check them; who answers drivers, and how fast; the consent wording; a first group of about 10 drivers.
- **We know it works when:** one driver's sign-in is refused on every other address in the app, all of them tried; a driver with three platform accounts sees one total; the page, the staff page and the payslip agree to the fils; the pilot group can say in their own words what the figure means.
- **Unlocks:** your live-salary request, complete.

### C5 — The car file  ·  T 8 · R 9 · P 5 · I 3 · J 2
- **Built:** cars with dated plates; finance and lease plans; insurance; registration costs; depreciation; papers with expiry; handover with photos; the car page; mileage per day.
- **You provide:** for each of the 139 cars: owned, leased, financed or investor; price or instalment; start and end; policy. One spreadsheet is enough.
- **We know it works when:** the instalments add up to the contracts; every car in service has insurance and registration or a named exception; a car that changed plate keeps one history; car lines add up to the fleet's.
- **Unlocks:** the real daily cost of a car, in place of the AED 120 setting; Car Profit.

### C6 — The garage  ·  T 7 · R 9 · P 6 · I 1 · J 1
- **Built:** docs/GARAGE-PLAN.md as you ruled it, with the four changes in 6.2; the shared bill tables; the 239 invoices loaded; accidents and claims.
- **You provide:** the garages in use; the responsible person per car; approval limits; answers from InfoTrack.
- **We know it works when:** the loaded history equals AED 423,841.96 on 239 invoices; an open visit whose car takes a booking raises a flag; a car in the garage leaves that day's target.
- **Unlocks:** repair cost per car, repeat work, downtime with reasons.

### C7 — Suppliers, bank, overheads, month close  ·  T 5 · R 10 · P 6 · I 2 · J 1
- **Built:** all bills and payments; bank statement import and matching; overheads; office staff total; supplier balances; the full close.
- **You provide:** bank statements in the bank's file format; the list of monthly overheads; approval limits.
- **We know it works when:** a month's bank statement is matched to its last line, or each unmatched line is named; a duplicate invoice is refused; a closed month refuses a new entry.
- **Unlocks: Operating Profit.**

### C8 — The full company  ·  T 6 · R 8 · P 5 · I 1 · J 1
- **Built:** hotel invoices and ageing per hotel; leave and end-of-service amounts building up; investors' instalment plans and the handing over of a car; the salary bank file; monthly packs for the accountant and tax adviser; disposal of cars.
- **You provide:** hotel contracts and billing contacts; basic wage and joining date per person; the bank's file format.
- **We know it works when:** hotel invoices equal the bookings they cover; the bank accepts a test salary file; the accountant can post the month from the pack alone.

### C9 — Automatic feeds and extras  ·  sized when each is confirmed
- A Salik or fines feed, a bank feed, WhatsApp, invoices read from email, the e-invoicing provider link, service due by mileage.

**What runs beside it.** CU, C5 and C6 can run beside C1 and C2. R2 must come before C2. R3 (Record pages) should land with C1. R8 (driver and car pages) becomes C2 and C5. The rest of REVAMP is unaffected.

---

## 9. Decisions for you

Only the ones that block or change the build. The recommendation is first. **The questions on the pay rules are P1 to P13 in section 5.3, on investors I1 to I6 there, and on unauthorized trips U1 to U9 in 5A.13.** The investor questions, U1, P3 and P13 matter most now.

These answer the open REVAMP decisions: RD2 is decision 3, RD3 is decision 2 and phase C2, RD4 is decision 5. RD5 (the menu) and RD6 (the phone) stand as they are.

**1. Close open access before pay and ID papers go in?**
*Recommend: yes, in C0, before anything else.* *If no:* C2 and C4 must not be built. You held this open for testing. This plan changes the reason to.

**2. The pay period and payday. — ANSWERED 2026-12-29.** "Use calendar month": the period is the 1st to the last day of the month. "the correction will be forwarded to the next month": one payment a month, no top-up on the 5th; what is found after payday is a line of its own in the next run.
*Already so in the code:* `src/pay/settle.js` works the month out again once nothing of it is missing and carries the difference; `workOut()` in `src/pay/engine.js` takes one calendar month. Nothing to build for this decision.
*What it means:* Uber's week ends on a Sunday and its statement comes on the Monday after, so the last days of a month are final on payday only when that Monday is the 1st (January and February 2027, the first two paid months, are). In the other months the last days stand on Uber's own fee until its statement files, and the next run corrects them. Salik: the month's statement comes after the month ends, so tolls that miss the run go into the next one.

*Cash the driver still holds, the operator's words of 2026-12-29:* it is "part of salary which is already with them". So the transfer is the pay less what comes off and less the cash held, and a driver who holds more than they earned hands the difference in. It is pay already received, not a deduction. NOT BUILT: the pay run does not read cash held yet (`src/pay/`), and until hand-ins are recorded cash held is "at most" (`api/cash_held.js`), so hand-ins have to be recorded before a run can take it off.

*What the accounts team's written payroll procedure (draft 2, read 2026-12-29) asks for and the app does not do yet:* cash held, repairs and advances taken off pay in a fixed order, item by item; opening dues for every item (only opening CASH balances exist); a hold with an end month; a month split when the driver's type changes inside it; attendance (days worked for a fixed salary); an investor paid what is left of their own fares, several drivers under one investor; a third company; card machines of two more banks and their service charge; a salary sheet to download and a payslip to print; account names for the accounting program. *Where it and the operator's rules disagree, still open:* charging by top-up (procedure) or by units used at AED 1.26 (the rule of 2026-12-25); Unauthorized Trips left out (procedure) or in the base (the rule); no limit on deductions (procedure) or the 50% limit the app has; a toll refund above the tolls added to pay (procedure) or kept for the next month (app). The tinting rule and the second person on a fine are not in the procedure.

**3. Who pays for charging? — ANSWERED 2026-12-25.** The company tops up the wallets ("we top up the portal in powerdrive with money"). Every session comes off the base. A driver's own top-up is not paid back. (RD2)
*What changes:* charging is the company's cost, so the words "at most" can leave the Income Statement. In their place: "includes any charge a driver paid himself, which nothing marks". *Still unproven:* that every top-up was the company's. Only the top-up record and daily balances can show it. *Still to decide:* P3.

**4. Who bears Salik and traffic fines? — SALIK ANSWERED 2026-12-25; FINES OPEN.** Salik: cost less refund is charged to the driver, in full, after the share.
*Still to decide:* P4a and P4b, above all hotel jobs and Ecosine's Bolt, where no refund can be seen. *Fines, answered 29 Dec 2026:* tinting is the company's, every other fine the driver's who drove that car that day (COVERAGE "The operator's rule on fines"). Your lawyer should see both.

**5. Add vehicle costs per car?** (RD4)
*Recommend: yes, starting from one spreadsheet of the 139 cars.* *If no:* the app stops at Gross Profit, and "which car should we sell" stays unanswered.

**6. Investors. — PARTLY ANSWERED 2026-12-25.** They "need to pay the company one fixed monthly money".
*Still to decide:* I1 to I6 in section 5.3. *Recommend: mark who they are now, and answer whether they keep their fares before any Gross Profit is shown.* If they do, today's Net Revenue is too high. This moved forward from C8 to C2.

**7. Keep IBAN, joining date, contract dates and worker number?** The HR import throws the first three away, by the 2026-09-23 decision.
*Recommend: keep them, sealed, seen by payroll and the Owner only.* *If no:* no salary bank file and no end-of-service figure. Everything else works.

**8. Where papers and photos are kept, and for how long?**
*Recommend: DigitalOcean Spaces, 7 years for anything behind a cost or pay.* The base plan is US$5 a month for 250 GiB [web 15]. *If kept in the database:* it works at first, but handover photos would grow every backup.

**9. Is there an accounting system or an outside accountant today?**
*Recommend: they keep the legal books, and the app sends them a monthly file.* *If there is none:* tell us, because VAT, corporate tax and e-invoicing need a home that is not this app.

**10. Approval limits.** Above what amount does a second person approve a cost?
*Recommend: AED 1,000 for a cost, and always for pay, bank details and any charge to a driver.* The number is a starting point [assumed].

**11. The start month**, for costs and for the new pay rules.
*Recommend: 1 January 2027, with December worked out as a trial beside what payroll pays.* Older months stay absent rather than half filled. The garage history is loaded in full, because it is already clean.

---

## 10. Risks

| Risk | What happens | What the plan does |
|---|---|---|
| **Nobody enters the data** | The driver account was built in September [notes] and holds nothing [prod]. A bigger system fails the same way | One named person per input. The missing list each morning. Fewer forms: feeds and files first |
| **Personal papers leak** | Passports, IDs, IBANs and pay in one place | C0 first; numbers sealed and masked; every view logged; download links that expire |
| **Data protection law** | The federal law is in force; its detailed rules appeared unpublished in mid-2026 [web 16]. The data is held in Frankfurt [notes] | Ask a lawyer about consent, drivers' rights and hosting outside the UAE. Keep only what is used |
| **An estimate is taken as a promise** | A dispute, or worse | The wording in 5.9; the range; how safe a step is (5.7); two shadow months; the question button; no amounts by SMS |
| **An honest driver is accused** | The seat evidence is weak on about half of the journeys found (5A.3) | Grades; a question, not a charge; "not me" stops everything; the false-alarm rate on the page |
| **Investors' money is counted as the company's** | Net Revenue and Gross Profit too high, and money owed to them not shown | Mark them first; no Gross Profit until they are separated or named as not separated |
| **Tolls with no refund to see** | A driver on hotel jobs or Ecosine's Bolt pays tolls he should not | P4b; the page shows cost, refund and "refund not known" apart |
| **A driver is charged for someone else's fine** | Unfair, and possibly unlawful | The ladder; a named decision; the driver sees the reason; limits enforced |
| **A feed dies** | The figure goes stale | See the table below |
| **One server, no spare** | If the database fails, everything stops. Backups go back 7 days only [notes] | Before C2: a standby, and a weekly encrypted copy outside, as BACKUP-RESTORE already describes |
| **Small servers** | 512 MB each. The API once reached 82% [notes]. **On 25 December one request for a year's money workbook restarted it: about a minute with no app** [prod]. With drivers signed in, that is a minute in which nobody can see his pay | Big files are built by the collector in pieces, stored, then downloaded. No download may ask for more than 31 days in one go. Pay is worked out ahead and read as one row. One step up in server size before C4 opens to drivers |
| **Pay jumps cause arguments or tricks** | A small late item costs a driver up to AED 750. Near a mark it pays to delay a charge or use another wallet | Safe-step wording, "what changed", lock date, hand check near a mark, a flag on odd charging at month end (5.7) |
| **Unmatched charging overpays drivers** | A charge on no driver leaves his base too high | The missing list; the payslip waits (5.5) |
| **Disk** | The database has 140 GiB [notes]. New rows are small. Photos are not: a few hundred handovers a month at 1 MB each is several GB a year [assumed] | Spaces from the start |
| **The rules change again** | Every past payslip is questioned | Dated versions; past months keep theirs |
| **Two systems disagree** | Staff trust neither | One source per category; the accountant's file comes from the app |
| **Too much at once** | Nothing finishes | Each phase works alone and leaves something useful |

**If a feed dies**

| Feed | What stops | What the app says and does |
|---|---|---|
| Uber | Trips, fares, most of pay | Estimate frozen "as of" the last good time; no projection past one day; pay run waits |
| Bolt | Bolt trips (its login lasts 7 days [notes]) | Bolt part "not in yet"; the rest continues |
| Yango, hotel | Their part | Same |
| PowerDrive | Charging, so **every base is too high** | Driver sees "charging up to 24 Dec only: your pay will be lower". No step is called reached. The pay run waits |
| CABMAN (stopped for Ecosine since about 11 Dec) | Seat sensor, odometer, and the finding of unauthorized trips | Matching still works from bookings; mileage missing; typed at handover |
| Card bank email | Card fees | Fees "incomplete"; the driver match falls back to the team's sheet |
| Salik or police file not loaded | Salik, fines | On the missing list; Gross Profit absent, with that reason |

---

## 11. What could not be confirmed

| Question | Ask |
|---|---|
| How much of Net Revenue belongs to investors | Nobody is marked as an investor. Once they are, the app can say |
| Where supervisors write registered trips today | You (U3) |
| What the hotel portal's marks for a missing trip and a driver's own trip mean. The first was on none of November's 1,188 bookings [prod] | Whoever runs the portal |
| Whether PowerDrive can list top-ups, and move unused credit back | PowerDrive |
| Whether the Salik statement lists every crossing with plate and time | Salik. **C3 depends on it** |
| Does Salik offer businesses a line-by-line file or an API, and what columns are in it? | Salik, business accounts. Nine old Salik and fine reports exist in your files in a format the app cannot open [notes]. One current sample answers most of this |
| Can a company download all its fines at once, or get a feed? | Dubai Police and RTA |
| Can a fine and its points be moved to the driver by a company? | Dubai Police. Sources disagree |
| Which bank, which file format, any API for company accounts? | Your bank |
| The current salary file format | Your bank |
| RTA limits on the age of limousine cars | RTA. Only a consultancy page was found, saying under 5 years at registration |
| What the FMS odometer field means; why CABMAN stopped | InfoTrack; CABMAN |
| Whether hotel transfers are VAT exempt | Your tax adviser |
| The Cars list (`/api/vehicles/directory`) did not answer within 40 seconds today | Nothing concluded: another check was loading the server at the time |

---

## 12. Sources

"Read" means the page itself was opened. "Summary" means only a search summary of it was seen, so confirm before relying on it.

1. Limousine operators on excess and co-insurance, Gulf News 2024 (summary): https://gulfnews.com/business/banking/uae-car-owners-fleet-operators-feel-pain-of-co-insurance-cost-in-motor-policies-1.1731465659915
2. Federal Decree-Law 33 of 2021, Articles 6, 13, 25, 29, 51, 53, unofficial translation (read): https://faolex.fao.org/docs/pdf/uae217212E.pdf
3. Salik monthly statement service (summary; the page refused to open): https://www.salik.ae/en/support/salik-services-catalog/apply-for-a-salik-monthly-account-statement · and Gulf News on checking Salik trips (read): https://gulfnews.com/living-in-uae/transport/dubai-want-to-know-how-much-you-spend-on-salik-heres-how-to-check-your-transaction-history-1.500026431
4. Dubai Police, fines inquiry (summary; the page shows no detail without use): https://www.dubaipolice.gov.ae/app/services/fine-payment/search
5. Bank statement formats (summary): https://www.emiratesnbd.com/-/media/enbd/images/cib/businessonline-sections/downloadpdf/businessonline_statement_download.pdf · https://www.emiratesislamic.ae/en/business-banking/business-online · https://cbd.ae/docs/librariesprovider2/payments_downloads/mt940-942-format-specifications · https://developer.mashreq.com/apihub/sandbox/product/187/
6. Central Bank Open Finance (summary; access for company accounts not found): https://rulebook.centralbank.ae/en/entiresection/47
7. Dubai Islamic Bank salary file guide, sample dated 2016 (read): https://www.dib.ae/docs/default-source/wps-guidelines/wps-file-format-reference-guide_v1-1.pdf
8. UAE Government, payment of wages (read): https://u.ae/en/information-and-services/jobs/Sector-of-employment/employment-in-the-private-sector/payment-of-wages
9. Morgan Lewis on Ministerial Resolution 340 of 2026 (read): https://www.morganlewis.com/pubs/2026/05/uae-introduces-new-wage-protection-system-resolution-effective-1-june-2026
10. KPMG on e-invoicing phases, July 2026 (read): https://kpmg.com/us/en/taxnewsflash/news/2026/07/tnf-uae-phased-implementation-of-e-invoicing-beginning-january-1-2027.html
11. Salik with VAT (summary): https://www.khaleejtimes.com/business/vat-on-salik-usage-how-much-more-will-motorists-pay
12. VAT on local passenger transport, Zoho (read; not an official source): https://www.zoho.com/ae/books/vat/faq/industries/exempt-local-transportation.html
13. How long to keep tax records (summary): https://gulfnews.com/business/corporate-tax/uae-businesses-must-keep-tax-records-file-returns-on-time-to-avoid-penalties-warns-fta-1.500247104 · https://www.meydanfz.ae/blog/record-keeping-rules-uae
14. WhatsApp message prices (summary; sources disagree): https://developers.facebook.com/docs/whatsapp/pricing
15. DigitalOcean Spaces pricing (summary): https://docs.digitalocean.com/products/spaces/details/pricing
16. State of the UAE data protection law, 2026 (summary): https://chambers.com/practice-guides/guides/data-protection-privacy-2026/uae/trends-and-developments
