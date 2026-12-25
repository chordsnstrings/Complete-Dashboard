# One app that runs the whole company: audit and build plan

Written 2026-12-25. **Nothing here is built.** This is the plan to approve before any code.

> **Changed the same day, after your answer that security fixes come later.** While the app opens without sign-in, anything typed into it can be read by anyone. So the order below is adjusted:
> - **Can start now:** the correction and "incomplete" work in C0; C1 with **one payroll total and one Salik total per month, no names**; the car file (C5) and the garage (C6). C1 done this way still gives **Gross Profit**.
> - **Waits for sign-in:** pay per person, the pay run, the live salary (C2), the driver's own page (C4), and ID papers, IBANs and contracts. The pay **engine** can be built and tested on made-up drivers meanwhile, so it is ready the day sign-in is on.
> - **Already fixed since the audit** (section 1.4): a part-recorded payroll no longer reads as the whole month (fault 1), and a year's money workbook no longer exhausts the server (fault 6). Both wait for a deploy.

The operator asked for three things:

1. "a comprehensive system for all costs attributed to the drivers including vehicle management system … one complete app that will run the complete company … how to ensure everything gets the right input, both manual and through api".
2. "give the drivers live salary calculations as of today and what is possible by the end of the month so that they can reach their target".
3. New salary rules, given the same day. They are in section 5.3, with the questions they leave open.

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
| Pay | The rules, the live estimate, the monthly pay run | The recording page exists, **empty**. No calculation |
| The car file | Everything about one car, from purchase to sale | Trips, trackers and registration expiry only |
| The garage | Visits, work done, invoices, downtime | Fully planned (docs/GARAGE-PLAN.md), nothing built |
| Company money | Suppliers, bills, bank, overheads, hotel invoices, month close | Platform payouts and hotel payments only |

**The order.**

| Phase | Name | What it unlocks |
|---|---|---|
| C0 | Safe to hold this data | Pay and ID papers can be kept here at all |
| C1 | The cost book, Salik total and recorded payroll | **Gross Profit, for the first time** |
| C2 | Pay rules and the live salary (staff only, in shadow) | Driver pay every day, not once a month |
| C3 | Salik and fines, line by line, matched to drivers | Fair deductions; true cost per driver |
| C4 | The driver's own pay page | "As of today" and "possible by month end" on his phone |
| C5 | The car file: finance, insurance, registration, documents | Operating cost per car |
| C6 | The garage | Repairs, downtime, repeat work |
| C7 | Suppliers, bills, bank, overheads, month close | **Operating Profit** |
| C8 | Hotels, leave and end of service, tax packs, investor cars | The full company |
| C9 | Automatic feeds and extras | Less typing |

**Your pay rules are in** (section 5.3): a share of 20, 25, 30 or 35% on the whole month's base, with charging at AED 1.26 per kWh. They make pay jump by AED 350, 625 and 750 at the three marks, which is exactly what a driver should be shown.

**Three things to decide or do first:** the open questions on the pay rules (P1 to P13), above all what a "recovered black trip" is; who pays for charging (decision 3); and sign-in (decision 1).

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
| Recovered "black" trips | none | none | Unauthorized trips lists the journeys, with no money | Nothing | A definition, and a record of the money (section 5.3, P2) |
| Advances and repayments | `driver_ledger`, `advance` book | `/api/ledger/entry` | Advances | Empty | The entries; monthly instalments; the driver's written consent |
| The advance limit | `ledger_policy` | `/api/ledger/policy` | The lending line | Empty. "no threshold has ever been stored" [prod] | One number |
| Cash held and handed in | `driver_ledger`, `cash` book | `/api/ledger/entry` | Cash handed in, Starting balances | Empty | A start-day count, then every hand-in |
| How a driver settles his cash | `driver.cash_rule` | none | none | **Several places read it; no page can set it** [code] | A place to set it |
| Charging | `charging_session`, `charging_user`, `charging_link` | `/api/charging/*` | Charging | **Full.** November: 4,584 sessions, 112,230.5 kWh, AED 141,410.21 with VAT [prod] | Who paid. 24 fleet customers unplaced and 51 matches waiting for review [prod] |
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
| D2 | Charging | **Now** | Collected already. Only "who paid" is missing |
| D3 | Salik | **Now, first** | The second missing half of Gross Profit |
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
| D2 | Extra charging | **Not defined yet** (P3) | — | — | — |
| D1 | Recovered black trips | **Not defined yet** (P2). No feed carries the money | Operations [assumed] | As it happens | Receipt |
| D2 | Wallet top-ups by the company | **Not confirmed.** PowerDrive has a wallet transaction address that *moves* money and must never be called [notes]. Ask PowerDrive: is there a read-only list of wallet credits with date, amount and who paid? Until then, a monthly file or typed total | Finance | Monthly | PowerDrive statement |
| D3 | Salik | **File import.** Salik offers a monthly statement; its own page says the website covers the past year [web 3]. A business feed or API: **not confirmed** | Finance | Monthly, by the 3rd | The statement file |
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

### 4.5 Two people

| Action | Enters | Approves |
|---|---|---|
| Any cost or bill above a limit you set | Finance, technician or HR | Someone else |
| Any charge to a driver (fine, damage, Salik) | Operations proposes | Finance |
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
| The base | A list of parts, each added or taken away, each with its own on/off: fares after commission, tips, tolls, refunds, hotel jobs, recovered trips, charging, extra charging |
| Rule types | Share by band · fixed amount · amount per day, trip or hour · bonus on reaching a mark · guaranteed minimum · maximum · typed amount |
| How a band applies | **On the whole amount** (your rule) or only on the part above the mark. The choice is compulsory |
| Unit rates | Charging AED per kWh, with a start date |
| Part months | Joined, left, changed category, unpaid leave: by calendar days or by a fixed divisor such as 26 or 30 |
| After the share | Which deductions, in which order, the most per month, and "carry the rest forward" |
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

In the design this is one pay plan: a base of five parts, one unit rate, and one share-by-band rule on the whole amount. It needs no special code.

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

#### Not stated: questions for the operator

Until each is answered the app shows that part as "not decided". The size is given where it can be measured.

| # | Question | Recommendation | Why, and what changes |
|---|---|---|---|
| P1 | Tips are taken out of the base. Does the driver keep **all** of them on top of his share? | Yes, in full, on their own line | Fleet-wide AED 9,940 in November [prod]. If not, say who gets them, or drivers will ask |
| P2 | What is a "recovered black trip"? | See the box below | It decides whether money is counted twice |
| P3 | What is "extra charging", next to "charging"? How is it measured? | Say it in one sentence. Until then no line exists for it | Possible meanings: charging on another network with a receipt; charging above an allowance; private use of the car; idle fees at the charger. Each needs a different record |
| P4 | Is "net earnings" the app's **Net Revenue**? That includes tolls and refunds the platforms pay back | Leave **tolls out**. Keep fare corrections in | A toll paid back only repays the Salik the company paid, and that Salik is not in your formula. Leaving it in gives the driver 20% to 35% of a cost repayment. Refunds and tolls were AED 55,984 of November's AED 1,285,101 [prod], so this can move the base by about 4% |
| P5 | Do **hotel jobs** count, and at the full fare? | Decide with the hotel drivers' own terms | Uber fares count after a 25% fee; hotel fares have none taken off. The same fare is worth a third more to the driver on a hotel job |
| P6 | Who is this for: Commissioned, New, Fixed Salary, hotel, Investor? Is there a basic salary as well? From which month? | Commissioned and New first; the others on their own plans; from 1 January 2027 | If the share is all there is, ask your PRO what wage the contract states: leave and end of service depend on it (5.9) |
| P7 | What comes off **after** the share: advances, fines, Salik, damage? In what order, and how much a month? | Advances first, in agreed instalments; then decided fines and damage; within the legal limits | None has a single record yet [prod] |
| P8 | If the driver pays a charge **from his own money**, is he paid back? | Yes, paid back in full, and the charge still counts in the base | Otherwise he pays twice: once at the charger and again through the base |
| P9 | A part month: joiner, leaver, leave, car in the garage. Do the marks shrink with the days? | Shrink them by calendar days for joiners and leavers only | A driver who starts on the 16th cannot reach 7,000 in half a month |
| P10 | What if the base is **below zero**? | Pay is zero. Do not carry the minus forward | Otherwise he starts the next month in debt for the company's electricity |
| P11 | Money that arrives **after** payday: does it go back to its own month, or into the next? | Back to its own month until a lock date; after that into the next | With jumps, AED 60 late can be worth AED 750. See 5.7 and decision 2 |
| P12 | A base of **exactly** AED 7,000.00 | As written: 7,000.00 pays 20%, but 12,500.00 and 15,000.00 pay the higher share | Only to confirm it is meant |
| P13 | **One finished past month for one driver of each kind**, with the exact figure payroll paid | — | This is the test. If the app does not reach the same figure, the rules are not complete |

> **P2 in detail: recovered black trips.** The phrase appears nowhere in the app. What the app has is close but is not money:
> - **Unauthorized trips:** the seat sensor saw a passenger and no platform had a booking. The app lists them and may name the likely driver. It records **no amount and no recovery** [code].
> - **A text message** asks the driver to register such a trip "with your supervisor" [code]. What the supervisor then writes down, and where, is outside the app.
> - **The hotel portal** marks some bookings as a missing trip, as the driver's own trip, and as approved by an operator. The app stores those marks and no note explains them [code]. **If supervisors register recovered trips there, the money is already in Net Revenue. Adding it again would count it twice.**
>
> Please say: what makes a trip "recovered"; who records it and where; whether the amount is what the passenger paid or what the driver handed in; and whether it ever reaches the hotel portal.
> *Recommendation:* one record per recovered trip, linked to the unauthorized trip it settles, with amount, driver, date, who took the money and a receipt. The seat-sensor feed matters here too: it has stopped for the Ecosine cars.

#### Checked against two things the app already has

- **Tier A, B, C is a different ladder.** It uses *last* month's money after commission, **before** charging, against marks the admin sets. None is set [prod]. Your new shares use *this* month's base, after charging. Two ladders on one page will confuse drivers. **Recommend:** the share bands decide pay. Then either drop the tiers, or define a tier as the band a driver reached last month.
- **The "35% line" is not your 35% share.** It is a **lending limit**: what a driver owes plus the cash he holds must stay within 35% of the revenue he generates [code]. No figure is stored today [prod]. The two share a number and nothing else. **Recommend:** keep them apart, call it "Advance limit", and base it on *pay*. At a base of AED 7,000 his pay is 1,400, but 35% of 7,000 is 2,450. The old line would let him owe more than he earns in a month.

### 5.4 One driver, line by line

> **The driver and his numbers are MADE UP. The shares and the charging rate are yours.** Undecided parts are shown at zero and named.

*Day 24 of a 31-day month. He has worked 22 days and done 220 trips.*

| Line | How | AED | State |
|---|---|---|---|
| Fares after the platforms' commission | | 12,900.00 | Final to Sunday; estimate since |
| Tips | | 180.00 | |
| Net Revenue | | **13,080.00** | |
| Plus recovered trips | one trip | 150.00 | P2 not decided |
| Less tips | | −180.00 | paid to him separately, if P1 is yes |
| Less charging | 900 kWh × 1.26 | −1,134.00 | up to yesterday |
| Less extra charging | | 0.00 | P3 not decided |
| **Base** | | **11,916.00** | |
| Share | 25% of the whole | | |
| **Estimated pay so far** | 25% × 11,916.00 | **2,979.00** | Estimate |

**The next step up:** AED **584** more in the base reaches 12,500. At his own average of AED 54.16 a trip that is about **11 trips**, one normal day's work for him. His pay would be 3,750.00 instead of 2,979.00: **AED 771 more**.

**Possible by month end** (7 days left; his pattern says he works 5)

| | Low | Usual | High |
|---|---|---|---|
| Added to the base per working day | 470 | 540 | 610 |
| Base at month end | 14,266 | 14,616 | 14,966 |
| Share | 30% | 30% | 30% |
| **Estimated pay at month end** | **4,279.80** | **4,384.80** | **4,489.80** |

"On your usual days you finish AED 384 short of the 35% share. **Eight more trips over your five days** reaches 15,000 and pays 5,250.00 instead of 4,384.80: **AED 865 more**."

*After the month:* Calculated 4,410.00 · Recorded 4,400.00 · Difference −10.00, "rounded by payroll".

### 5.5 "As of today": what is final, what is estimated, what is missing

| Part | How fresh | State today | State later |
|---|---|---|---|
| Trips, all platforms | Every 30 minutes. Uber files a trip about 37 minutes after it is asked for, sometimes 55 [notes] | Close to live | Final next morning |
| Uber fares | Hours later: about 4 on a good day, 15 or more on a bad one [notes] | **Estimated** for today | Priced within a day or so |
| Uber's fee | Comes with the fare, per trip | **Estimated** until the fare arrives | Exact per trip |
| Uber week | Filed Monday to Sunday, after the week closes | **Estimated** | **Final.** On a closed week the trips and the statement agreed to 0.3% [notes] |
| Uber tips and tolls | On the daily statement per driver | Missing for today | Final with the statement |
| Bolt, Egari | Bolt's own order figures | Near live | Final |
| Bolt, Ecosine | Bolt refuses this fleet's orders. The commission is worked out from Egari's share (30.3% in November) [prod, notes] | **Estimated** | **Always estimated**, until Bolt grants access |
| Yango | Trips and its ledger, per order | Near live | Final |
| Hotel | The booked fare | Near live. No tip or toll field exists | Final when the job closes |
| **Charging: in the base** | Read every 6 hours, a little more often for our own drivers [notes] | Known up to the last reading | Final about a day after month end [assumed] |
| Charging on another network | No feed | **Missing** (see P3) | Only with a receipt |
| Recovered trips: in the base | No record exists | **Not decided** | Once recorded |
| Advances | Only if the desk records them | **Missing.** Nothing recorded yet | Exact once recorded |
| Cash held | Cash trips less hand-ins | **"At most"** until hand-ins are recorded. Reduces pay only if you say so (P7) | Exact once recorded |
| Salik he owes | Monthly statement | **Missing** until C3. Reduces pay only if you say so | Final with the statement |
| Fines, damage | When found | **Missing** until C3 and C6. Reduce pay only after a person decides | Final once decided |

**Charging now decides pay, so its gaps matter.** Of 1,234 charges on 1 to 13 December, 282 were made by PowerDrive customers not linked to any of our people [notes]. Today 51 matches wait for review and 24 fleet customers are unplaced [prod]. Each one means a driver whose base is **too high**. So a driver who worked 10 days or more in an electric car and shows no charge at all goes on the missing list. His payslip waits.

A deduction appears in the estimate only if your rule says it reduces pay **and** the record exists. If nothing is recorded yet, the page says "Salik for this month is not in yet", never "AED 0". Every line on the driver's page carries one plain word: **Final**, **Estimate** or **Not in yet**.

### 5.6 "What is possible by month end": the method

1. **Days left.** Take out approved leave and days his car is in the garage.
2. **His own pattern.** Which weekdays he really worked over the last 8 weeks.
3. **His own earnings, after his own charging.** What his recent working days added to the base, adjusted for the weekday. A Thursday brings about 1.13 of an average day and a Sunday 0.78 [notes]. Charging is lumpy, so it is spread by his usual kWh per dirham of fares, at your rate.
4. **Many possible months.** Fill the days left by drawing from his own past days, 1,000 times. Apply the pay rules to each, then read off low, usual and high. The share jumps, so the average month does not give the average pay. That is why the rules run on every draw.
5. **The range.** The low figure is beaten 9 times in 10. The high figure is reached 1 time in 10. If the range crosses a mark, the page says the chance in words: "about 6 in 10 to reach 30%".
6. **New drivers.** Under 10 working days there is no pattern yet. Use the middle of their category and say so.

**The next step up.** The smallest extra base that reaches the next mark, turned into trips at *his* own average, then into trips per day left. Add whether it is realistic: "you did this on 6 of your last 20 days". If it is out of reach, say what one more normal day is worth instead.

**Care with the company target.** On 24 December, 35 of 126 drivers were on their money target and **only 5 on the trips target**. The fleet averaged 5.85 trips per active driver a day against a minimum of 12 [prod]. A target almost nobody reaches will be ignored. Show the **next step in his pay** first, and the company target second.

This reuses the month target, weekday weights and hourly target that exist (`api/revenue_target.js`, `target_month.js`, `target_weights.js`, `target_hours.js`).

### 5.7 Why an estimate can fall, and how to explain it

**The problem in one example (made up).** A base of 12,540.00 pays 30%: 3,762.00. A charge of 45 kWh from the last evening arrives late: AED 56.70. The base is now 12,483.30 and pays 25%: 3,120.83. A charge of AED 57 took **AED 641** off his pay.

**What can lower it:** a late charge · a wallet matched to him that was not before · a fare Uber corrected or refunded · a card payment reversed · today's estimated fee replaced by the real one · a tip separated from a fare · an extra-charging record.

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
| `reimbursement` and `pay_out` | **Keep** | Different events. `reimbursement` fits P8 |
| The 35% line (`ledger_policy`) | **Keep, rename** to Advance limit | Not the same idea as the 35% share |
| Wage-sheet reader (`src/salary/sheet.js`, `period.js`, `preview.js`) | **Keep for now, remove later** | Useful only if you want past months loaded, or used as test cases |
| Excel reader (`src/salary/xlsx.js`) | **Keep** | The HR import uses it too |
| Already recorded pay | **Nothing to convert** | There are no entries [prod] |

**You could start now, with care.** December's wages are due on 1 January. If payroll types December into the Salary page as it is, that data stays valid under this plan. But a wrong line cannot be corrected until C0 (section 1.4). So either wait for C0, or enter all drivers in one sitting and check twice.

### 5.12 Technical

- **The base is built up from its parts, never as "statement net less tips".** Uber's statement net per driver **already excludes tips and tolls** (`src/rollup.js`), while the app's Net Revenue **includes** them. Subtracting tips from the statement figure would take them off twice. Base = fares − commission ± the chosen parts − kWh × rate.
- That per-driver figure is the one REVAMP phase R2 will build (tier base plus tips and tolls). **C2 depends on R2.** Do not write a second one.
- Charging per driver joins `charging_session` to a person through `charging_link` (confirmed or automatic only), on `started_at` in Dubai time and `kwh > 0`: the same rule the Charging page uses. A charge belongs to the person whose wallet was used, not to the car.
- Tables: `pay_plan`, `pay_plan_version` (append-only, `effective_month`, prepared and approved by), `pay_rule` (version, order, kind, measure, checked JSON), `pay_plan_scope` (category, subcategory, tier, fleet, person, `effective_from`), `pay_unit_rate` (charging AED/kWh, `effective_from`), `person_employment` (joined, left, basic wage, worker number, IBAN sealed), `person_absence`, `pay_limit` (dated, with its source), `pay_run`, `pay_run_person`, `pay_run_line`, `pay_estimate_day` (one row per person per day, with the parts, so a change can be explained), `pay_query`. `recovered_trip` waits for P2.
- Your rule as stored: `{kind: "share_by_band", applies_to: "whole", bands: [{to: 7000.00, to_inclusive: true, pct: 20}, {to: 12500.00, to_inclusive: false, pct: 25}, {to: 15000.00, to_inclusive: false, pct: 30}, {pct: 35}]}`. The base is rounded to the fils before the band is read.
- One engine, `src/pay/engine.js`, a pure function: (rules, facts, day) to lines. The estimate, the pay run and the back-test all call it. The server computes; no page multiplies.
- It runs in the collector after the :15 and :45 roll-ups and writes `pay_estimate_day`. The API reads one row. The API box has 512 MB and is capped at 320 MB of heap [code], so nothing heavy runs in a request.
- Driver identity: principal kind `driver` with a `person_id`; routes only under `/api/me/*`; a new manifest grain `self`; no parameter may name another person; refused everywhere else, including in open mode; `no-store`.
- An approved pay run writes one `salary` line per person, `source_ref = pay_run:<id>`; the transfer writes `pay_out`.
- Tests that must fail when undone: 7,000.00 against 7,000.01; 12,499.99 against 12,500.00; 14,999.99 against 15,000.00; tips off once only; a base below zero; a rate change from a month; a late charge crossing a mark.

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
| − Charging cost (with VAT) | exists |
| − Driver pay | pay runs |
| − Salik paid (with VAT) | statement |
| = **Gross Profit**, Gross Margin % | |
| − Vehicle Costs: lease and depreciation, insurance, registration, servicing, tyres and repairs, cleaning, trackers | cost book |
| − Driver Employment Costs: visa and permits, medical, accommodation, training, uniform and SIM, leave, end of service | cost book |
| − Card and bank fees | already stored |
| − Office Overheads: rent, staff, software, other | cost book |
| = **Operating Profit** | |
| − Finance cost (loan interest) − Corporate tax = **Net Profit** | later |

Fines and repairs a driver or insurer bears are not in it. They are money owed to the company.
Each line says one of: a figure, "incomplete, N missing", or why it is absent. **A profit appears only when every line above it is complete**, or when a closed month names its exceptions.

### 7.2 Profit per driver and per car

- **Driver:** Net Revenue − pay − charging − Salik he did not bear = **Driver Gross Profit**. Then his employment costs.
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
- **Fleet:** as planned, plus **Off the road** · **Garage** · **Accidents** · **Handover**
- **Set-up:** **Pay rules** · **Cost categories** · **Suppliers** · **Cars**

Reports hold no forms. Every report line links to its Record page with the car or driver already chosen, as REVAMP rules.

**The phone.** Four tasks belong there: handover with photos, garage visit, fine or accident, cash. Everything else stays on the desktop. The driver's own page is separate.

---

## 8. Phases

Size is counted in things to build, never in time. T = tables, R = routes, P = pages or tabs, I = imports, J = nightly jobs. All counts are estimates [assumed].

Every phase ends the same way: tests that fail when the change is undone, the notes updated, deployed after your approval, and **checked on production with every form filled and every page photographed**.

### C0 — Safe to hold this data  ·  T 2 · R 4 · P 2 · I 0 · J 1
- **Built:** corrections in the driver account; the "incomplete" rule on Driver pay; the document store (PDF and photo); reminders for expired papers, including those with no date; new data kinds and actions in the access model.
- **You provide:** a working account for each staff member; then sign-in set to Required. A fresh HR export. A category for all 323 people. Answers to the 51 waiting charging matches and the "same person" queue.
- **We know it works when:** a signed-out visitor gets nothing; a wrong salary can be reversed and the statement returns to the fils; one salary entry reads "incomplete, 1 of N"; the 16 expired registrations appear in the reminders.
- **Unlocks:** everything else. Without it, the rest should not hold pay or ID papers.

### C1 — The cost book, Salik total, recorded payroll  ·  T 7 · R 8 · P 4 · I 2 · J 1
- **Built:** cost categories, suppliers, cost entries with shares and approval; the Salik statement import, by account and month; the payroll month recorded with a completeness check; card fees on the statement; the Missing entries page; month lock.
- **You provide:** December 2026 or January 2027 payroll totals per person; the Salik statement for each account; who bears Salik; the answer on charging (decision 3).
- **We know it works when:** the imported Salik adds up to the statement's own total; the same file twice is refused; Net Revenue is unchanged to the fils; Gross Profit appears for one month and disappears when one driver's pay is removed.
- **Unlocks: Gross Profit.**

### C2 — Pay rules and live salary, staff only  ·  T 14 · R 9 · P 3 · I 1 · J 2
- **Needs:** REVAMP R2 (Net Revenue per driver), the answers to P1 to P12, categories set and charging wallets matched (C0).
- **Built:** the engine; your share bands and the dated charging rate; the pay rule screens; recovered trips, once defined; leave and absence; the daily estimate with what changed; the month-end range; the next step; the pay run with two people; and the back-test.
- **You provide:** the answers; one finished past month per kind of driver (P13); who prepares and approves.
- **We know it works when:** the past months come out at payroll's own figure to the fils; each mark is right to the fils on both sides; tips come off once; every driver's charging adds up to PowerDrive's total, with the unmatched part named; the back-test passes 5.8; changing a rate from February leaves January unchanged; a run over a legal limit is stopped.
- **Unlocks:** driver pay **every day**, marked "est.". Two shadow months start.

### C3 — Salik and fines, line by line  ·  T 2 · R 6 · P 3 · I 2 · J 1
- **Built:** each crossing and each fine matched to a driver by the ladder (4.3); a decision queue; the charge to his account; the police list import.
- **You provide:** the fines list; the rule on who pays; whether old fines are loaded, and from when.
- **We know it works when:** a hand-checked sample of 100 crossings and 30 fines names the right driver; a crossing with no booking is never charged to anyone; the lines add up to C1's total.
- **Unlocks:** true cost per driver; fair deductions; the last inputs for net pay.

### C4 — The driver's own pay page  ·  T 2 · R 6 · P 2 · I 0 · J 1
- **Needs:** C0 fully done, C2 through two shadow months, C3 if fines or Salik reduce pay.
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
- **Built:** hotel invoices and ageing per hotel; leave and end-of-service amounts building up; investor cars and instalments; the salary bank file; monthly packs for the accountant and tax adviser; disposal of cars.
- **You provide:** hotel contracts and billing contacts; investor terms; basic wage and joining date per person; the bank's file format.
- **We know it works when:** hotel invoices equal the bookings they cover; the bank accepts a test salary file; the accountant can post the month from the pack alone.

### C9 — Automatic feeds and extras  ·  sized when each is confirmed
- A Salik or fines feed, a bank feed, WhatsApp, invoices read from email, the e-invoicing provider link, service due by mileage.

**What runs beside it.** R2 must come before C2. R3 (Record pages) should land with C1. R8 (driver and car pages) becomes C2 and C5. The rest of REVAMP is unaffected.

---

## 9. Decisions for you

Only the ones that block or change the build. The recommendation is first. **The questions on the pay rules themselves are P1 to P13 in section 5.3**, and P2, P4, P6 and P8 matter most.

These answer the open REVAMP decisions: RD2 is decision 3, RD3 is decision 2 and phase C2, RD4 is decision 5. RD5 (the menu) and RD6 (the phone) stand as they are.

**1. Close open access before pay and ID papers go in?**
*Recommend: yes, in C0, before anything else.* *If no:* C2 and C4 must not be built. You held this open for testing. This plan changes the reason to.

**2. The pay period and payday.** Wages are due on the 1st. Uber's last days may still be unpriced then, and one late charge or fare can move a driver across a mark worth up to AED 750.
*Recommend: on the 1st, pay the share on what is final. Lock the month on the 5th and pay the top-up then. Never pay high and take back.* Your lawyer must confirm that a top-up is allowed. *Other answers:* one payment on the 1st on the figures to hand, with the rest on the next payslip (simpler, but a driver near a mark waits a month for his step); or a cut-off such as the 25th (final figures, but the marks no longer match a calendar month).

**3. Who pays for charging?** (RD2) Your rule takes charging off the base, which makes sense only if the **company** pays for it. PowerDrive marks 29 of 243 linked wallets as using the fleet wallet [prod]. The other 214 have their own balance, and nothing says who filled it.
*Recommend: the company pays for all work charging; tell us who tops up the personal wallets.* *If the company tops them up:* all of it is the company's cost, and the "at most" on the Income Statement goes away. *If some drivers do:* they must be paid back (P8), or they pay twice, and the statement must show it.

**4. Who bears Salik and traffic fines?**
*Recommend: Salik on a booking is the company's; Salik with no booking goes to review; fines go to the driver only after a named person decides.* *Other answers* change deductions, not the build, but C3 needs the rule. Your lawyer should see it.

**5. Add vehicle costs per car?** (RD4)
*Recommend: yes, starting from one spreadsheet of the 139 cars.* *If no:* the app stops at Gross Profit, and "which car should we sell" stays unanswered.

**6. Investor cars.** Whose income is it, and what does the company keep?
*Recommend: keep investors apart from C2, and answer before C8.* *If their fares are not the company's income,* today's Net Revenue is too high, and we need to know soon. How many investors are there?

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
| What "recovered black trip" and "extra charging" mean, and where they are recorded | You (P2, P3) |
| What the hotel portal's marks for a missing trip and a driver's own trip mean | Whoever runs the portal |
| Does Salik offer businesses a line-by-line file or an API, and what columns are in it? | Salik, business accounts. Nine old Salik and fine reports exist in your files in a format the app cannot open [notes]. One current sample answers most of this |
| Can a company download all its fines at once, or get a feed? | Dubai Police and RTA |
| Can a fine and its points be moved to the driver by a company? | Dubai Police. Sources disagree |
| Is there a read-only list of PowerDrive wallet top-ups? | PowerDrive |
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
