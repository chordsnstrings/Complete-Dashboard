# The master plan: one app that runs the company, in one new design

Written 2026-12-25. **Stage 1 is live. On 25 December the operator said: "start working on all stages, autonomously without my presence. plan it accordingly." Section 9 is that plan: the order, what is assumed, and what still waits for the operator.**

The operator asked: "create a comprehensive plan including company system plan and the UI overhaul". This document joins them into **one build order**. It decides what is built and when. The detail stays in the documents it joins:

| Document | What it holds |
|---|---|
| `COMPANY-SYSTEM-PLAN.md` | Costs, pay rules, vehicles, data model, input checks, legal questions, sources |
| `REVAMP-PLAN.md` | The vocabulary, one source per figure, the design rules |
| `GARAGE-PLAN.md` | The garage, as already ruled |
| The UI audit canvas | 83 screens, 873 issues, a mockup of each screen in accounting terms |

Where they disagree on order, this one wins.

---

## 1. On one page

**The aim.** Open the app and see: did we make money, who owes what, what each driver earns today and could earn by month end, what each car costs, and what needs doing now.

**The rule that joins the two plans: every screen is rebuilt once.** The new design pieces and the menu come first. After that, each stage rebuilds the screens it touches, in the new design, with the new costs already in them. No screen is redesigned and then redesigned again. All 83 audited screens and all 873 issues are assigned to a stage below; the totals were checked by script.

| Stage | Name | What you get at the end | Audit work in it |
|---|---|---|---|
| **1** | The frame and Today | The new menu, the new look, a Today page that answers "how are we doing" | 6 screens · 75 issues (19 serious) |
| **2** | One number per driver and per car | Drivers and cars ranked on Net Revenue, the same figure everywhere. Investor cars told apart | 8 screens · 104 issues (29 serious) |
| **3** | Costs and Gross Profit | **Gross Profit, for the first time.** All money forms in one place | 17 screens · 192 issues (54 serious) |
| **4** | Unauthorized trips and the money they bring | Every such trip followed from detection to money recovered | 4 screens · 42 issues (11 serious) |
| **5** | Live salary, Salik and fines | Each driver's pay as of today, and what he can reach by month end | 8 screens · 69 issues (18 serious) |
| **6** | The driver's own page and the phone | The driver sees his own pay on his phone. Staff phone app rebuilt | 11 screens · 61 issues (12 serious) |
| **7** | The car file | What each car costs, and whether it earns it | 5 screens · 62 issues (16 serious) |
| **8** | The garage | Repairs, days off the road, repeat work | new pages only |
| **9** | Company money | Suppliers, bank, overheads, month close: **Operating Profit** | new pages only |
| **10** | The full company | Hotel invoices, end of service, salary file, automatic feeds | new pages only |
| **Side** | Operations and people pages | The other pages in the new design and words. Can run beside any stage after 1 | 24 screens · 268 issues (57 serious) |

**Already live** (25 December): the Income Statement page, one set of money names on the main money pages, the Classic screen removed, charging with VAT, green on Feeds.

**Stage 1 is live** (25 December, PR 103; FIX-STATUS STAGE1). The mockups of the new pages for stages 3 to 9 are on the design canvas, in "New pages, stages 3 to 9": 26 pages and an index, all fed by one made-up month so their totals agree.

**Waiting for you:** the questions in section 7, and approval of each new page's mockup before it is built.

---

## 2. The rules every stage follows

1. **One name per idea.** Gross Revenue, Platform Commission, Net Revenue, Charging cost, Driver pay, Salik paid, Gross Profit, Operating Profit. A checker fails the build if an old name comes back.
2. **One number per idea.** Each figure is calculated in one place. Two pages can never disagree.
3. **A figure we cannot measure is shown absent, with the true reason.** Never as zero.
4. **A part is never shown as the whole.** One salary out of 126 reads "at least, 1 of 126 in", and no profit is shown until every cost above it is complete.
5. **Reports show, forms record.** No report page has a form on it. Every form lives under **Record** and is one click away from the report line it fills.
6. **Estimates look like estimates.** Lighter, marked "est.", with a range where there is one.
7. **Every input has one source, an owner and a proof.** If a feed supplies it, nobody types it. If nobody has entered it, the app says what is missing and whose job it is.
8. **Nothing is overwritten.** Mistakes are corrected with a second entry, and both stay visible.
9. **The first line of a page answers its question.** One figure, one line under it, detail behind ⓘ.

**The Income Statement is the backbone.** Each stage fills in more of it:

| Line | Comes from | Stage |
|---|---|---|
| Gross Revenue − Platform Commission + Tips + Tolls + Refunds = **Net Revenue** | the platforms | live |
| + Recovered unauthorized trips | the new recovery record | 4 |
| + Investor fees | the investor plan | 2 |
| − Charging cost, with VAT | PowerDrive | live |
| − Driver pay | a monthly total first, then the pay run | 3, then 5 |
| − Salik paid, less what drivers bear | a monthly total first, then line by line | 3, then 5 |
| = **Gross Profit** | | **3** |
| − Vehicle costs: lease, insurance, registration | the car file | 7 |
| − Repairs, tyres, servicing | the garage | 8 |
| − Visas, medical, accommodation, uniform, SIM | cost entries | 3 onwards |
| − Card and bank fees | already collected, not yet shown | 3 |
| − Office overheads | supplier bills | 9 |
| = **Operating Profit** | | **9** |

---

## 3. What your answers of 25 December decided

| Topic | Your answer | How it is built |
|---|---|---|
| **Pay for company drivers** | 20, 25, 30 or 35% of the whole month's base | One pay plan with dated versions. Pay jumps by AED 350, 625 and 750 at 7,000, 12,500 and 15,000. The app shows each driver how far he is from the next jump |
| **Hotel drivers** | A basic salary | A second plan: a fixed amount per person |
| **Investor drivers** | They pay the company one fixed amount a month | A third plan, running the other way: money owed **to** the company, shown as **Investor fees** and chased like any debt. See the note below |
| **Charging** | The company pays, and takes it off before working out salary | kWh × AED 1.26, which is PowerDrive's real price with VAT |
| **Extra charging** | Credit you topped up in PowerDrive that the driver has not used yet | Its own line, from the wallet balance the app already reads. Opening and closing balances are both used, so the same AED 200 is never taken twice |
| **Drivers who pay for charging themselves** | Not counted. They will be told not to | The app cannot tell a self-paid charge from a company one today. It will flag a wallet whose balance rises without a company top-up, once top-ups are recorded |
| **Tolls** | Show the cost and the refund. The driver pays the difference | Toll cost 800, refund 700, driver charged 100, all three on his statement. Tolls leave the commission base |
| **Black trips** | Unauthorized Trips and the money they bring | A stage of its own (stage 4) |
| **Security** | Later | See the gate in section 6 |

**The investor note matters today.** If an investor driver keeps his fares and pays you a fixed fee, his fares are not company revenue; the fee is. The app currently counts every fare as revenue, so **Net Revenue may be too high**. How much depends on which drivers are investors, and no driver has a category set yet. The six questions this turns on are I1 to I6 in COMPANY-SYSTEM-PLAN section 5.3. This is why the split comes in stage 2, before any profit is shown.

---

## 4. The new menu

*Since 29 December the same sections and names stand in one menu on the left, which folds to its icons: 40 lines, related pages as the tabs of a line (FIX-STATUS MENU; `api/public/menu.js` LINES is the list in force).*

It keeps the audit's groups and gives each new page its place from the start. **Bold** pages are new.

- **Today** — Today · Month target · Today vs yesterday · Action list
- **Finance** — Income Statement · Revenue by platform · Charging · **Driver pay** · **Salik** · **Vehicle costs** · **Profit per car** · **Profit per driver** · Where the money is · Cash held by drivers · Hotels owed · Advances · Settlements received · Payout check · **Bank match** · **Month close** · Audit trail *(since 26 December also **Cars sold** and **Hotel invoices**; "Income and cash" is now "Revenue in detail" and holds only what no other page has)*
- **Record** — Cash hand-in · Advance or deduction · **Monthly payroll** · **Salik statement** · **Cost or supplier bill** · **Fine** · **Recovered trip** · Hotel payment · Import a sheet · **What is missing** *(since 26 December in two groups, because one line ran off the screen: "Drivers and hotels" and "Costs, cars and files")*
- **Drivers** — Drivers · Headcount and status · Joiners and leavers · Top earners · Below target · Week on week · Category · **Pay rules** · Online hours · Late starts · Cancellations · **Leave** · SMS log
- **Fleet** — Fleet right now · Cars · **Off the road** · **Garage** · **Accidents** · **Handover** · **Papers due** · Driving safety · Tracker data
- **Unauthorized trips** — **To review** · **Money recovered** · Full list
- **Operations** — Every booking · Platforms · When bookings come in · Online time · Where cars wait · Routes · Airport · Forecast · Driver cover · Why bookings changed
- **Records and set-up** — HR documents · Driver records · Collection health · Missing days · Settings · **Suppliers** · **Cost types**

Your word stays: the audit suggested "Unbooked journeys", but you say **Unauthorized trips**, so the app will too. The five pairs of near-duplicate pages the audit found are merged: Live fleet and Map; the two unauthorized lists; Idle hours and Cut waiting time; the two driver-record pages; To-do and Action list.

---

## 5. The stages

Each stage ends the same way: tests that fail when the change is undone, the notes updated, a deploy after your approval, and every page of it checked on the live app at desktop, tablet and phone width, in light and dark.

### Stage 1 — The frame and Today
*6 screens · 75 issues (19 serious)* · **Live since 25 December**

**Built**
- The new menu, with old links still working.
- The shared pieces every later page uses: figure tile, statement table with totals, record form, estimate and range, "missing" card, legend, one date format.
- One line when a feed is down ("CABMAN: no data since 11 December"), greying what depends on it, instead of dozens of separate warnings.
- The strip across the top: Trips, Gross Revenue, Net Revenue (est.), Active drivers. Hidden on form and set-up pages.
- Today, Month target and one Action list.
- The leftover Classic code removed from 79 files.
- **Mockups of the new pages** in stages 3 to 9, added to your canvas for you to approve before each is built.

**From you:** the menu (question 1).
**Done when:** every old address lands on the right page; no page prints a second style of tile or date; the audit's checks on these screens pass; no figure changes by a fils except where the notes say why.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Target | Revenue Target: Month and Today | 15 | 4 |
| Month target | Month Target: Forecast, Daily Variance and Drivers Behind | 11 | 3 |
| To-do list | Action List: Collect, Protect, Use Idle Cars, Improve | 11 | 3 |
| Fleet activity | Fleet Activity: Bookings, Trips and Revenue | 14 | 4 |
| Today vs yesterday | Today vs Yesterday (same time of day) | 11 | 2 |
| Action list | Action list | 13 | 3 |

### Stage 2 — One number per driver and per car
*8 screens · 104 issues (29 serious)*

**Built**
- Net Revenue for each driver and each car, from the same calculation as the Income Statement, adding up to it exactly.
- Driver categories set for everyone: Company, Hotel, Investor.
- Investor fares shown apart, and Investor fees as company income.
- Corrections in the driver account, so a wrong entry can be reversed. This has to come before money is typed in.

**From you:** the category of each driver; the investor terms (question 2).
**Done when:** all drivers add up to the fleet's Net Revenue, and so do all cars, with "not placed on anyone" as its own line; the ranking and the Drivers page name the same drivers, apart from the merges you have ruled on.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Money per car and driver | Revenue per car and driver | 14 | 3 |
| Money by platform | Revenue by platform | 14 | 6 |
| Drivers | Drivers: who drove and what each earned | 17 | 4 |
| Top performers | Top earners: last complete week | 12 | 2 |
| Low performers | Drivers below their revenue target | 12 | 3 |
| Better or worse | Week on week: trips and gross revenue per driver | 13 | 4 |
| Driver category | Driver category & monthly tier | 10 | 3 |
| Vehicles | Vehicles: use and revenue per car | 12 | 4 |

### Stage 3 — Costs and Gross Profit
*17 screens · 192 issues (54 serious)*

**Built**
- The cost book: every cost with its date, type, supplier, car or person, who bears it, receipt, and who entered and approved it.
- Two monthly totals to start: **payroll** and **Salik**. No names needed, so it does not wait for sign-in.
- The **What is missing** page: "Salik for November is not in", "3 cars have no insurance cost".
- Card fees, already collected, added to the statement.
- All the money forms moved under Record; the Finance reports rebuilt around the statement; one answer to "how much cash do drivers hold", where the audit found six, and a hotels balance whose ageing adds up to it, which today it does not.
- Months can be locked.

**From you:** one payroll total and one Salik total for December or January.
**Done when:** Gross Profit appears for that month, disappears if one cost is removed, and never appears from a part. The Salik figure equals the statement's own total. The same file loaded twice is refused.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Where the money is | Where the money is: revenue, cash and receivables | 17 | 4 |
| Corporate & hotels | Hotel & corporate accounts | 12 | 3 |
| Bring a sheet in | Import balances from a spreadsheet | 8 | 1 |
| Starting balances | Opening cash balances (drivers) | 11 | 3 |
| Salary | Driver payroll | 11 | 3 |
| Advances | Driver advances & deductions | 11 | 4 |
| Charging | Charging cost & wallets | 12 | 3 |
| The lending line | Advance limit | 9 | 2 |
| Cash handed in | Cash hand-ins (driver to office) | 11 | 3 |
| Money in and out | Income Statement and Cash Position | 17 | 6 |
| Payouts to the bank | Settlements received | 13 | 4 |
| What landed, and when | Provider statements received | 11 | 3 |
| Bank reconciliation | Payout check: statement vs payout report | 12 | 5 |
| Cash and unpaid — How fares are paid | Collections & receivables — How riders paid | 9 | 2 |
| Cash and unpaid — Cash in hand | Cash held by drivers | 10 | 3 |
| Cash and unpaid — Outstanding | Accounts Receivable — Hotels & Payroll | 9 | 3 |
| Where each figure came from | Audit trail: how Net Revenue is built | 9 | 2 |

### Stage 4 — Unauthorized trips and the money they bring
*4 screens · 42 issues (11 serious)*

**Built**
- One path for each trip: found → reviewed → driver asked → confirmed or refused → amount agreed → money received, or written off with a reason.
- An expected amount from distance and time, always marked as an estimate.
- A recovery record: amount, driver, date, who took the money, proof. Linked to the trip it settles.
- A check against trips already entered in the hotel portal, so nothing counts twice.
- Recovered money on the Income Statement, in the driver's base for his share, and in his history.
- The month's score: found, reviewed, recovered, still open, by driver.

**How big it is, measured** (COMPANY-SYSTEM-PLAN section 5A): in November 1,230 journeys had no booking behind them. If every one had been a sold ride they would be worth AED 85,363. That is a loose ceiling, not money owed: only about 3 in 10 pass every test, so the honest size is nearer **AED 30,000 a month**. A detection is a question, never a finding.

**From you:** who reviews and who takes the money (question 6); whether a driver earns his share on a trip the company had to find (U1); November's list of registered trips (U3). **The CABMAN sensors back on:** no car is sending CABMAN data now, and Ecosine's stopped around 11 December, so fewer of these trips can be seen.
**Done when:** a hand-checked sample is judged the same way by the app and by your supervisor; the recovered total equals the receipts; a false alarm leaves no mark against the driver.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Unauthorized trips | Unauthorized trips: revenue leakage | 13 | 3 |
| All unauthorized trips | Unauthorized trips: full list and likely driver | 12 | 3 |
| Seat sensor & FMS | Tracker data by car (FMS and CABMAN) | 9 | 2 |
| Driver page: Unexplained | Unbooked journeys linked to this driver | 8 | 3 |

### Stage 5 — Live salary, Salik and fines
*8 screens · 69 issues (18 serious)*

**Built**
- The three pay plans, as settings with start dates: Company share, Hotel basic, Investor fee.
- Salik and fines matched to the driver who had the car at that minute. The toll difference and any agreed deduction come off after the share.
- For each driver, every day: earned so far, what is still an estimate, the likely range at month end, and the next step (for example, "11 more trips reaches 30%, worth AED 771 more").
- What changed since yesterday and why, because a late charge can drop a driver a whole step.
- The pay run: worked out by the app, approved by a second person, compared with what was paid.
- The driver page rebuilt in statement order.

**When tolls come off:** the month's Salik statement arrives after the month ends, so tolls are taken when the month locks on the 5th, never guessed on the 1st. They must be split by driver before the first real payslip.

**From you:** the remaining pay questions (3 to 5); one finished past month for one driver of each kind, with the exact pay, as the test.
**Done when:** the app reaches payroll's own figure for the test months to the fils; two months run side by side with every difference explained; the month-end forecast, replayed on past months, is close enough to show a driver.
**Gate:** built and tested on made-up drivers now. Real names and pay only once sign-in is on (section 6).

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Driver page: Overview | Summary, this month (1–24 Dec 2026) | 14 | 4 |
| Driver page: Activity | Working time, day by day | 9 | 2 |
| Driver page: Territory | Where they work and park | 9 | 3 |
| Driver page: Earnings | Income statement, this month | 10 | 4 |
| Driver page: Quality | Service quality | 5 | 0 |
| Driver page: Record | Week by week against their usual | 7 | 2 |
| Driver page: Money | Cash position and statement | 9 | 3 |
| Driver page: Trips | Trip list | 6 | 0 |

### Stage 6 — The driver's own page and the phone
*11 screens · 61 issues (12 serious)*

**Built**
- A driver signs in on his phone with a code and sees only himself: pay so far, possible by month end, the next step, his trips, charging, tolls, advances and past payslips.
- In the languages your drivers read. Every estimate says it is not a promise of pay.
- "This is wrong" beside every line, going to a named person with a deadline.
- The staff phone app rebuilt around four jobs done on the move: take cash, hand over a car, book a garage visit, record a fine or accident. No more "Built for a bigger screen".

**From you:** the languages, who answers drivers, about ten drivers to try it first.
**Done when:** a driver's sign-in is refused on every other address in the app, all of them tried; his page, the staff page and his payslip agree to the fils.
**Gate:** sign-in must be on.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Phone: Today | Today — how the day is going | 8 | 2 |
| Phone: Money | Money — Revenue and where it is | 6 | 2 |
| Phone: People | Drivers — this month | 5 | 0 |
| Phone: Driver card | this month | 6 | 3 |
| Phone: Cash handed in | Record cash handed in | 7 | 1 |
| Phone: Fleet | Cars — this month | 5 | 0 |
| Phone: Car card | this month | 5 | 2 |
| Phone: More | More | 6 | 0 |
| Phone: To the bank | Settlements received — bank reconciliation | 4 | 1 |
| Phone: Charging | Charging cost — yesterday and today | 5 | 1 |
| Phone: Online time | Late starts — who to call | 4 | 0 |

### Stage 7 — The car file
*5 screens · 62 issues (16 serious)*

**Built**
- For each car: owner, purchase, lease or loan with its instalments, insurance, registration, permits, plates over time, handovers with photos, mileage.
- Warnings before a paper expires. 16 registrations have expired today with no warning.
- The car page as the car's whole file, with its own statement: revenue, charging, tolls, share of pay, costs, profit.
- Live fleet and Map merged into one page.

**From you:** one spreadsheet of the 139 cars: owned, leased, financed or investor; price or instalment; start and end; insurance.
**Done when:** instalments add up to the contracts; every working car has insurance and registration or a named exception; all car statements add up to the company's.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Compliance | Licences and vehicle papers: who and what can legally work | 15 | 5 |
| Live fleet | Fleet right now | 14 | 4 |
| Map & replay | Live map and day replay | 11 | 2 |
| Safety | Driving safety | 10 | 2 |
| Car page | Earnings, costs and use, this month | 12 | 3 |

### Stage 8 — The garage
*new pages only*

**Brought forward on 25 December, at your word, with the free Tesla data beside it:** garages, visits, itemised work, invoices, costs, repeat work, who is responsible, and the Off the road board are live since 25 December, 10:24 UTC (FIX-STATUS TES and GAR). Not yet: the old invoices as history, accidents and claims as their own page, and a garaged car leaving the day's target.
**Built:** the garage plan as you ruled it in October: garages, visits, itemised work, the daily "off the road" board, repeat work, accidents and claims. The 239 invoices already cleaned (AED 423,841.96) are loaded as history.
**From you:** the garages in use, the person responsible for each car, the price lists.
**Done when:** the loaded history equals the invoices to the fils; a car marked in the garage that takes a booking raises a flag; a car in the garage leaves that day's target.

### Stage 9 — Company money and Operating Profit
*new pages only*

**Built:** suppliers and their bills; bank statements imported and matched line by line; rent, licences, software and office staff; the month close with a checklist.
**From you:** bank statements in the bank's file format; the list of monthly overheads; approval limits.
**Done when:** a month's bank statement is matched to its last line or each unmatched line is named; a closed month refuses a new entry; **Operating Profit** appears.

### Stage 10 — The full company
*new pages only*

**Built:** hotel invoices and who has not paid; leave and end-of-service amounts; the bank's salary file; monthly packs for the accountant and tax adviser; sale of cars; then automatic feeds as each provider confirms one (Salik, fines, bank).
**Last:** the UI audit is run again on the whole app, to prove the 873 issues are gone.

### Side stage — Operations and people pages
*24 screens · 268 issues (57 serious)*

The pages about bookings, demand, routes, online hours, records and data health. They need the frame from stage 1 and nothing else, so they fill the time while a money stage waits for your input. The work is mainly plain words: Bookings and Trips told apart, "active" always with its dates, statistics said in sentences, no code names on screen.

| Screen today | Becomes | Issues | Serious |
|---|---|---|---|
| Airport | Airport Demand: Landings vs Airport Pickups | 9 | 2 |
| Analyst | Automated Findings: Checked Against the Data | 10 | 4 |
| Platforms | Booking channels compared | 13 | 2 |
| Every trip | Every booking (trip register) | 12 | 2 |
| Demand | When bookings come in | 11 | 0 |
| Idle hours | Online time and utilisation | 11 | 1 |
| Forecast | Bookings forecast | 13 | 5 |
| Cut waiting time | Cut waiting time (where cars wait) | 12 | 3 |
| Popular routes | Popular routes and pickup areas | 11 | 0 |
| Why trips changed | Why bookings changed | 11 | 3 |
| Rota gaps | Driver cover needed next month | 10 | 3 |
| Online by hour | Uber online hours, hour by hour | 10 | 2 |
| Online time | Start times today: who came online late | 12 | 1 |
| Cancellations | Cancellations: who cancelled, and how often | 10 | 2 |
| Driver roster | Driver headcount and status | 11 | 2 |
| Joiners & leavers | Driver headcount: joiners and leavers | 12 | 2 |
| HR roster | HR document register (passport, Emirates ID, licence, visa, RTA permit) | 13 | 3 |
| Driver messages | Driver SMS log | 11 | 1 |
| One person, two records | Merged driver records | 13 | 3 |
| Same person? | Review possible duplicate drivers | 9 | 2 |
| Data sources | Data collection health | 12 | 5 |
| What each API offers | Provider API fields | 10 | 4 |
| Collection gaps | Missing days by source | 10 | 3 |
| Settings | Settings: credentials and collection | 12 | 2 |

---

## 6. Two things that control the pace

**The sign-in gate.** You said security comes later. Stages 1 to 4 and 7 to 9 can go ahead with totals and cars. But while the app opens without sign-in, whatever is typed in can be read without an account. So three things wait: **pay per named driver** (stage 5, live use), **the driver's own page** (stage 6), and **IDs, bank details and contracts**. The building does not wait, only the real data.

**The input, not the code.** The driver account was built in September and holds nothing yet. A bigger app fails the same way unless each input has a person.

| Input | How often | Suggested owner | Needed from stage |
|---|---|---|---|
| Payroll total | monthly | Finance | 3 |
| Salik statement | monthly | Finance | 3 |
| Cash hand-ins and advances | daily | Cash desk | 3 |
| PowerDrive top-ups per driver | when made | Finance | 5 |
| Unauthorized trip reviews | daily | Operations | 4 |
| Fines | weekly | Operations | 5 |
| Handovers, garage visits | when they happen | Operations | 7, 8 |
| Supplier bills, bank statement | weekly | Finance | 9 |

The **What is missing** page shows each morning what has not arrived and whose it is.

---

## 7. Questions for you

Only what changes the build. The first stops stage 1; the rest can follow.

| # | Question | My suggestion | Needed by |
|---|---|---|---|
| 1 | ~~Is the menu in section 4 right?~~ | **Answered 25 December: yes.** Built | Stage 1 |
| 2 | **Investor drivers:** which ones, how much a month, do they keep all their fares, and who pays their charging, Salik and repairs? | They keep the fares and bear the running costs; the fee is the company's income | Stage 2 |
| 3 | **Extra charging:** does unused credit come off his base in the month you top it up, or only when he uses it? | Only when he uses it. It is fairer near a jump, and the total is the same | Stage 5 |
| 4 | **From which month** do the new rules start, and what is each hotel driver's basic salary? | Start 1 January 2027, with December as a trial | Stage 5 |
| 5 | Does a driver keep **all his tips** on top of his share? Do **hotel jobs** count for a company driver? | Yes to tips. Hotel jobs count, at the fare after any commission | Stage 5 |
| 6 | **Unauthorized trips:** who reviews them, who takes the money, and are some already entered in the hotel portal? | One supervisor per fleet reviews; the cash desk takes the money | Stage 4 |
| 7 | **Fines:** who pays? | **Answered 29 Dec: tinting is the company's; every other fine is the driver's who drove that car that day; with no booking that day, the driver's who had it before and after** | Stage 5 |
| 8 | **Payday: ANSWERED 2026-12-29.** The pay period is the calendar month, 1st to last day (not the 25th to the 24th). One payment a month: a difference found after payday goes into the next month's pay, with no second payment | Built so: `src/pay/settle.js` puts it on a line of its own in the next run | Stage 5 |
| 9 | When will **sign-in** be switched on? | Before stage 5 goes live | Stage 5 |
| 10 | Is there an accountant or accounting software? | They keep the legal books; the app sends a monthly file | Stage 9 |

---

## 8. What could go wrong

| Risk | What the plan does |
|---|---|
| Nobody enters the data | One owner per input, the missing list, files and feeds before forms |
| Net Revenue drops when investor fares are taken out | It is said in advance, with the size, and the old figure stays visible for one month |
| A driver is paid from an estimate | Estimates never reach the pay run; two months side by side first |
| The new look hides a figure people use | Each screen keeps every figure it has, or the notes name the one removed and why |
| A long report overloads the small server | One did on 25 December. Large files are now built in pieces, and that fix is live |
| Too much at once | One stage at a time, each useful alone. The side stage never delays a money stage |
| A feed dies, as CABMAN has | One clear line on every page that depends on it, and no figure quietly turns to zero |

---

## 9. Building it without the operator present

The operator, 25 December: "OK let's do one thing: start working on all stages, autonomously without my presence. plan it accordingly."

### 9.1 The order

Stages that do not touch the same screens are built at the same time, each in its own copy of the code. Then they are joined, reviewed by somebody who did not write them, tested as a whole, and put up as one pull request per wave.

| Wave | Stages | Why together | Waits for |
|---|---|---|---|
| **A** | 2, and the whole Side stage | The side pages need only the frame from stage 1 | nothing |
| **B** | 3 and 4 | Both add a line to the Income Statement; different screens | A: Net Revenue per driver and car |
| **C** | 5 and 7 | Driver costs and car costs. Different pages, one cost book | B: the cost book |
| **D** | 6, the rest of 8, 9 and 10 | The phone shows what C built; the company money closes the statement | C |
| **E** | The UI audit again, on everything | Proves which of the 873 issues are gone | D |

**Each wave ends the same way:** every issue of its screens marked closed or named with its reason; every new test seen to fail without its change; the whole test suite once, browser included; the notes updated; a pull request with green checks.

### 9.2 What is assumed until the operator answers

Every assumption is a **setting or a dated entry, never fixed in the program**, so an answer changes a value and not the code. Each page that uses one says so in one line.

| Question | Assumed | Where it can be changed |
|---|---|---|
| 2 Investors | They keep their fares and bear the running costs; the monthly amount is the company's income. **Nobody is marked an investor by the app, so no figure moves until a person marks one** | Driver category; the investor's monthly amount |
| 3 Extra charging | Comes off the base when it is used | Pay rules |
| 4 Start | 1 January 2027, December as a trial. A hotel driver's basic salary is missing until typed in | Pay rules |
| 5 Tips, hotel jobs | The driver keeps his tips; hotel jobs count, after any commission | Pay rules |
| 6 Unauthorized trips | A supervisor reviews, the cash desk takes the money; a driver earns his share on a recovered trip, as "base + recovered black trips" says | Settings |
| 7 Fines | **Ruled 29 Dec: tinting is the company's, every other fine goes to the driver who drove that car that day.** Until built, the app asks a named person for each fine | The decision on each fine |
| 8 Payday | Decided 2026-12-29: calendar month, one payment, a later difference goes into the next month | Pay rules |
| 10 Accountant | A monthly file; the legal books stay outside | Company money |
| Second person | Above AED 1,000 for a cost; always for pay and for a charge to a driver | Settings |
| Papers | Kept 7 years when they support a cost or pay | Settings |
| Mockups of new pages | Built as drawn on the canvas; approval comes with the finished page | the pull request |

### 9.3 What waits, whatever is built

- ~~**The deploy.**~~ **Done:** the whole went live once, `bb5753b`, on 27 December at 04:34 in Dubai, on the operator's "Let's complete everything and go for update".
- **Real names with pay, the driver's own page, IDs, bank details.** Built and tested with made-up drivers. They stay switched off until sign-in is on. The security work itself stays postponed, as the operator ruled.
- **Real totals.** The first payroll and Salik totals, the spreadsheet of cars, the overheads, the bank file. The app shows them as missing until they come.

### 9.4 Progress

| Wave | State |
|---|---|
| A | **Built, reviewed and joined** 25 December. Stage 2 and the side stage. PR 105, live since 27 December. What is left of their issues: FIX-STATUS AUTO-AB |
| B | **Built, reviewed and joined** 25 December. Stages 3 and 4. PR 105, live since 27 December |
| C | **Built, reviewed and joined** 25 and 26 December: stages 5, 7, the rest of 8, and 9, with Vehicle costs and Cost types. PR 105, live since 27 December. FIX-STATUS AUTO-C |
| D | **Stages 6 and 10 built, reviewed and joined** 26 December: the staff phone, the driver's own page (off by default), leave, contracts, end of service and the salary bank file. Hotel invoices, the sale of cars and the accountant's and tax adviser's files too. PR 105, live since 27 December. FIX-STATUS AUTO-D |
| E | **Done** 26 December. The 873 issues were checked again on the rebuilt screens: 834 fixed, 21 no longer apply, 18 open; 170 new ones found (8 high, 58 medium, 104 low). 177 of the 181 left are fixed. FIX-STATUS AUTO-E |
