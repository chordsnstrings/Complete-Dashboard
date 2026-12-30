/* THE MENU: every page, its place, its name and the code that draws it.
   ─────────────────────────────────────────────────────────────────────
   WHAT WAS WRONG (measured 2026-12-25). This list lived inside app.js, which
   builds the desktop shell when it is imported, so the phone could not read
   it. The phone kept a list of its own: other groups ("Analyse", "Operate"),
   other names ("Unbooked trips" for Unauthorized trips), and 38 of the 81
   pages were a card that said "Built for a bigger screen".

   WHAT THIS IS. One list, plain data, no imports, read by the desktop's menu
   (sidemenu.js: the left side, the row of tabs, My pages, the search box) and by
   the phone (its tabs, More, the titles, the jobs on its first screen, and the
   frame that draws a desktop page: m/frame.js). A page added here is on both
   menus, once it stands in a line of LINES below.

   `ic` names the page's drawing in icons.js. One page, one drawing, no two pages
   the same: test/side_menu.test.mjs.

   `at` is the module that draws the page and the function in it, called with
   (root, param, sub). A page with no `at` must have a screen of its own on
   the phone: test/phone_menu.test.mjs holds both. */
export const VIEWS = [
  /* ── Today ───────────────────────────────────────────────────────────── */
  { id: 'target', label: 'Today', ic: 'target', sec: 'Today', sub: 'The month, today and every hour — on target or not, live for everyone', at: ['targetpage.js', 'targetPage'] },
  { id: 'to-do', label: 'To do', ic: 'list-checks', sec: 'Today', sub: 'What is late, what waits for you and what runs out, each with whose job it is', at: ['todo.js', 'renderTodo'] },
  { id: 'shift-plan', label: 'Shift plan', ic: 'calendar-clock', sec: 'Today', sub: 'Who drives which car on which day, the cars with nobody, and the drivers with no car', at: ['shiftplan.js', 'renderShiftPlan'] },
  /* The operator, 2026-10-08: "next to target there should be a page for
     monthly view of the target, per day" — every day against its target on
     one chart, where the month lands at today's pace, and the 30 drivers
     furthest behind their share (./targetmonth.js). */
  { id: 'month-target', label: 'Month target', ic: 'calendar-range', sec: 'Today', sub: 'Every day of the month against its target, where the month lands, and the drivers behind', at: ['targetmonth.js', 'monthTargetPage'] },
  { id: 'compare', label: 'Today vs yesterday', ic: 'columns-2', sec: 'Today', sub: 'Two days side by side, both counted up to the same Dubai minute', at: ['compare.js', 'renderCompare'] },
  { id: 'playbook', label: 'Action list', ic: 'clipboard-list', sec: 'Today', sub: 'What to do next to earn more, each job with the sums behind it', at: ['playbook.js', 'renderPlaybook'] },
  { id: 'insights', label: 'Findings', ic: 'lightbulb', sec: 'Today', sub: 'What needs doing, most urgent first', at: ['insights.js', 'renderInsights'] },
  /* ── Finance ─────────────────────────────────────────────────────────── */
  /* The Income Statement, Finance's first page (REV1, docs/REVAMP-PLAN.md). */
  { id: 'income', label: 'Income Statement', ic: 'trending-up', sec: 'Finance', grp: 'Statements', sub: 'Gross Revenue to Net Revenue, Cost of Revenue and Gross Profit, by platform', at: ['income.js', 'renderIncome'] },
  { id: 'revenue', label: 'Revenue by platform', ic: 'chart-pie', sec: 'Finance', grp: 'Statements', sub: 'What each platform reports about money, and which ones report nothing', at: ['revenue.js', 'renderRevenue'] },
  { id: 'unit', label: 'Revenue per car and driver', ic: 'calculator', sec: 'Finance', grp: 'Statements', sub: 'What each car and driver earned per day, per km and per trip, including zero earners', at: ['economics.js', 'renderEconomics'] },
  { id: 'charging', label: 'Charging', ic: 'plug-zap', sec: 'Finance', grp: 'Statements', sub: 'What charging costs, by wallet, by car and by day, from PowerDrive', at: ['charging.js', 'renderCharging'] },
  /* Stage 5 (docs/MASTER-PLAN.md): pay by driver, behind one server switch. */
  { id: 'driver-pay', label: 'Driver pay', ic: 'banknote', sec: 'Finance', grp: 'Statements', sub: 'What this month has earned every driver so far, and where it is likely to end', at: ['driverpay.js', 'renderDriverPay'] },
  { id: 'pay-run', label: 'Pay run', ic: 'banknote-arrow-up', sec: 'Finance', grp: 'Statements', sub: 'A finished month’s pay: worked out by the app, approved by a second person, compared with what was paid', at: ['payrun.js', 'renderPayRun'] },
  { id: 'salik', label: 'Salik', ic: 'ticket', sec: 'Finance', grp: 'Statements', sub: 'What the tolls cost, what the platforms refunded, what drivers owe and what the company bears', at: ['salik.js', 'renderSalik'] },
  { id: 'vehicle-costs', label: 'Vehicle costs', ic: 'fuel', sec: 'Finance', grp: 'Statements', sub: 'What the cars cost besides charging and tolls: by type, by month and by car', at: ['vehiclecosts.js', 'renderVehicleCosts'] },
  { id: 'profit-car', label: 'Profit per car', ic: 'car-taxi-front', sec: 'Finance', grp: 'Statements', sub: 'What each car brought in, what it cost, and what was left before office costs', at: ['profitcar.js', 'renderProfitCar'] },
  { id: 'cars-sold', label: 'Cars sold', ic: 'tag', sec: 'Finance', grp: 'Statements', sub: 'Each car sold: the price, what it was worth in our books, and the gain or loss', at: ['carssold.js', 'renderCarsSold'] },
  { id: 'profit-driver', label: 'Profit per driver', ic: 'circle-user-round', sec: 'Finance', grp: 'Statements', sub: 'What each driver brought in, less their charging, their pay and the Salik the company bore', at: ['profitdriver.js', 'renderProfitDriver'] },
  { id: 'finance', label: 'Revenue in detail', ic: 'chart-column', sec: 'Finance', grp: 'Statements', sub: 'Net Revenue day by day, Uber’s statement and payouts, products, tips and Yango’s ledger', at: ['finance.js', 'renderFinance'] },
  { id: 'where', label: 'Where the money is', ic: 'vault', sec: 'Finance', grp: 'Cash and balances', sub: 'Net Revenue, and where every dirham of it is now: settled, in cash, still owed, or not reconciled', at: ['where.js', 'renderWhere'] },
  { id: 'settlement', label: 'How riders paid', ic: 'credit-card', sec: 'Finance', grp: 'Cash and balances', sub: 'What riders paid with, the cash drivers hold, and what hotels and staff still owe', at: ['settlement.js', 'renderSettlement'] },
  { id: 'corporate', label: 'Hotel and corporate accounts', ic: 'hotel', sec: 'Finance', grp: 'Cash and balances', sub: 'What hotel and company rides earn, who pays for them, and what is still owed', at: ['corporate.js', 'renderCorporate'] },
  { id: 'hotel-invoices', label: 'Hotel invoices', ic: 'file-text', sec: 'Finance', grp: 'Cash and balances', sub: 'Every invoice to a hotel, who has not paid, and what is on no invoice yet', at: ['hotelinvoices.js', 'renderHotelInvoices'] },
  /* Stage 10: what is owed to a driver when he leaves, and each month's cost of it. */
  { id: 'end-of-service', label: 'End of service', ic: 'door-open', sec: 'Finance', grp: 'Cash and balances', sub: 'What each driver would be owed if he left, what a month of it costs, and what those who left were paid', at: ['endofservice.js', 'renderEndOfService'] },
  { id: 'advances', label: 'Advances', ic: 'hand-coins', sec: 'Finance', grp: 'Cash and balances', sub: 'What each driver owes the fleet, and how that stands against the advance limit', at: ['advances.js', 'renderAdvances'] },
  /* ABOVE Bank reconciliation, deliberately, and this is not a cosmetic
     ordering. Reconciliation's "bank payout" is the sum of what drivers earned
     over a period — a month on that page, built from the same daily figures
     used below — which is a real quantity and is not a transfer. This page
     holds the transfers themselves, and a reader who meets the derived figure
     first will read the measured one as contradicting it. THAT ARGUMENT IS
     UNCHANGED, and it is the whole of why this row sits where it sits.

     ── THE NUMBER THIS COMMENT USED TO CITE WAS THE WRONG WEEK ────────────
     It read: "Measured on Ecosine's closed week of 7–13 Sep 2026:
     reconciliation says AED 110,962.09 and Uber's own books say the wire was
     AED 103,567.54." That is a gap of AED 7,394.55, and 7,394.55 / 103,567.54
     = 7.14% — which is where the "7.1% apart" the product printed came from.
     The division was right. The pairing was not.

     AED 103,567.54 was wired on MONDAY 2026-09-07, and a Monday wire settles
     the Mon–Sun week that ENDED THE DAY BEFORE — 31 Aug – 6 Sep. So the
     sentence set one week's driver earnings beside the wire for the week
     BEFORE it. The 7.1% was an artefact of the mismatch: large, stable,
     reproducible and about nothing.

     The wire that settles 7–13 Sep is the one paid on Monday 2026-09-14.
     Beside the right wire, read from production on 2026-09-17:

       ours — the seven daily bank_payout figures /api/reconcile prints for
       7–13 Sep, each sum(driver_payout_day.earnings) for that day:
         14,324.61 + 15,770.41 + 17,192.37 + 16,612.39
         + 17,532.04 + 15,726.00 + 13,804.27              = 110,962.09
       Uber's wire, Mon 2026-09-14                        = 111,179.66
       difference                                              217.57  (0.20%)

     The two registers agree to a fifth of one percent. They still count
     different events — a week of per-driver earnings is not a transfer — and
     that difference in KIND, not a seven-percent disagreement in SIZE, is the
     reason the measured page is read first. The ordering survives its evidence
     being corrected; the operator no longer gets told their books are out by
     seven percent. See api/public/payouts.js for the per-transfer comparison
     that now does this arithmetic against the week each wire names, rather
     than by hand in a comment against whichever wire was nearest. */
  { id: 'payouts', label: 'Settlements received', ic: 'inbox', sec: 'Finance', grp: 'Checks', sub: 'Every transfer a platform reports making to the company, on the date it reports', at: ['payouts.js', 'renderPayouts'] },
  { id: 'reconcile', label: 'Payout check', ic: 'scale', sec: 'Finance', grp: 'Checks', sub: 'Month by month: the payout Uber reports against the payout we expected', at: ['reconcile.js', 'renderReconcile'] },
  /* The register the finance team asked for in as many words: "how much got
     into the account, which date, from the source exactly". Above Bank
     reconciliation because it is what reconciliation is done AGAINST. */
  { id: 'receipts', label: 'Provider statements', ic: 'files', sec: 'Finance', grp: 'Checks', sub: 'Every amount a provider sent us: the dates it covers, what it is, and whether it is counted', at: ['receipts.js', 'renderReceipts'] },
  { id: 'provenance', label: 'Audit trail', ic: 'footprints', sec: 'Finance', grp: 'Checks', sub: 'How Net Revenue is built, feed by feed', at: ['provenance.js', 'renderProvenance'] },
  { id: 'bank-match', label: 'Bank match', ic: 'landmark', sec: 'Finance', grp: 'Checks', sub: 'Every line on the bank statement, and what it is', at: ['bankmatch.js', 'renderBankMatch'] },
  { id: 'month-close', label: 'Month close', ic: 'calendar-check', sec: 'Finance', grp: 'Checks', sub: 'What still has to be done before a month is final, and the accountant’s file', at: ['monthclose.js', 'renderMonthClose'] },
  /* ── Record ──────────────────────────────────────────────────────────── */
  /* Two groups, so the line wraps as Finance's does: in one scrolling line the
     last page, What is missing, was off the edge at 1500 px with no sign that it
     was there, and it is the page that says what to record. */
  { id: 'deposits', label: 'Cash hand-in', ic: 'banknote-arrow-down', sec: 'Record', grp: 'Drivers and hotels', sub: 'Record cash a driver hands to the office. Each hand-in reduces what he holds', at: ['deposits.js', 'renderDeposits'] },
  /* OPS, 2026-12-30: for the Operations manager, who reads no cash of drivers.
     Accounts answers on Cash hand-in, above. */
  { id: 'cash-taken', label: 'Take cash for Accounts', ic: 'banknote-check', sec: 'Record', grp: 'Drivers and hotels', sub: 'Cash Operations takes from a driver. It counts when Accounts accepts it', at: ['cashtaken.js', 'renderCashTaken'] },
  { id: 'cash-day', label: 'Cash of one day', ic: 'calendar-days', sec: 'Record', grp: 'Drivers and hotels', sub: 'Every hand-in of one day on one list, with one picture of the signed sheet', at: ['cashday.js', 'renderCashDay'] },
  { id: 'cash-box', label: 'Office cash box', ic: 'piggy-bank', sec: 'Record', grp: 'Drivers and hotels', sub: 'What came into the box, what went out, and what was counted', at: ['cashbox.js', 'renderCashBox'] },
  { id: 'advance', label: 'Advance or deduction', ic: 'diff', sec: 'Record', grp: 'Drivers and hotels', sub: 'Record money a driver now owes the fleet, or has paid back', at: ['advance.js', 'renderAdvance'] },
  { id: 'salary', label: 'Monthly payroll', ic: 'sheet', sec: 'Record', grp: 'Drivers and hotels', sub: 'One salary per driver per month, as the payroll decided it', at: ['salary.js', 'renderSalary'] },
  { id: 'recovered-trip', label: 'Recovered trip', ic: 'undo-2', sec: 'Record', grp: 'Drivers and hotels', sub: 'Money received for a trip that was on no booking. It is not a cash hand-in, and it changes no cash balance', at: ['recovered.js', 'renderRecoveredTrip'] },
  { id: 'make-invoice', label: 'Hotel invoice', ic: 'file-plus', sec: 'Record', grp: 'Drivers and hotels', sub: 'Put a month of one hotel’s rides on an invoice, and set who it is from and its VAT', at: ['makeinvoice.js', 'renderMakeInvoice'] },
  { id: 'hotel-payment', label: 'Hotel payment', ic: 'badge-check', sec: 'Record', grp: 'Drivers and hotels', sub: 'Record money a hotel, a company or the payroll paid for rides it was billed for', at: ['hotelpayment.js', 'renderHotelPayment'] },
  { id: 'opening', label: 'Opening cash balances', ic: 'circle-play', sec: 'Record', grp: 'Drivers and hotels', sub: 'Count the cash each driver holds on one day. His cash held starts from there', at: ['opening.js', 'renderOpening'] },
  { id: 'driver-sheet', label: 'Add drivers', ic: 'user-plus', sec: 'Record', grp: 'Drivers and hotels', sub: 'Add a driver before the first trip, or load every driver’s contract from one sheet', at: ['driversheet.js', 'renderDriverSheet'] },
  { id: 'policy', label: 'Advance limit', ic: 'octagon-minus', sec: 'Record', grp: 'Drivers and hotels', sub: 'The most a driver may owe the fleet, as a share of his Net Revenue', at: ['policy.js', 'renderPolicy'] },
  { id: 'monthly-totals', label: 'Payroll and Salik totals', ic: 'sigma', sec: 'Record', grp: 'Costs, cars and files', sub: 'One total a fleet for what the drivers were paid and one for Salik: the two figures Gross Profit waits for', at: ['monthlytotals.js', 'renderMonthlyTotals'] },
  { id: 'salik-statement', label: 'Salik statement', ic: 'file-digit', sec: 'Record', grp: 'Costs, cars and files', sub: 'Load the statement as a file: every crossing kept, and the file refused if its lines do not add up to its own total', at: ['salikstatement.js', 'renderSalikStatement'] },
  { id: 'add-car', label: 'Add a car', ic: 'circle-plus', sec: 'Record', grp: 'Costs, cars and files', sub: 'A new car, before any platform reports it', at: ['addcar.js', 'renderAddCar'] },
  /* How a car is held, its price, its contracts, papers, plates and the day it
     left (docs/MASTER-PLAN.md Stage 7), one car or one spreadsheet of all. */
  { id: 'record-car', label: 'Car file', ic: 'folder-open', sec: 'Record', grp: 'Costs, cars and files', sub: 'Who owns each car, what it cost, its lease or loan and its papers, one car or all from a spreadsheet', at: ['recordcar.js', 'renderRecordCar'] },
  { id: 'record-cost', label: 'Cost or supplier bill', ic: 'receipt', sec: 'Record', grp: 'Costs, cars and files', sub: 'What we spent, on which car, person or office, and who pays for it, with the bill as proof', at: ['recordcost.js', 'renderRecordCost'] },
  { id: 'fine', label: 'Fine', ic: 'siren', sec: 'Record', grp: 'Costs, cars and files', sub: 'A traffic fine: who had the car at that minute, and who pays', at: ['fine.js', 'renderFine'] },
  /* Beside it, because it is the other half of the same subject: that page
     shows what a rule PROVED, this one asks about what it cannot. */
  { id: 'import-sheet', label: 'Import a sheet', ic: 'file-up', sec: 'Record', grp: 'Costs, cars and files', sub: 'Bring in opening balances, salaries and tolls from a spreadsheet', at: ['importsheet.js', 'renderImport'] },
  { id: 'missing', label: 'What is missing', ic: 'file-question-mark', sec: 'Record', grp: 'Costs, cars and files', sub: 'What each month still needs, and whose job it is', at: ['missing.js', 'renderMissing'] },
  /* ── Drivers ─────────────────────────────────────────────────────────── */
  { id: 'drivers', label: 'Drivers', ic: 'contact', sec: 'Drivers', sub: 'Who drove, and what each one brought in', at: ['drivers.js', 'renderDriverDirectory'] },
  { id: 'roster', label: 'Headcount and status', ic: 'user-check', sec: 'Drivers', sub: 'Every driver on the books, who is working, and who is idle, new or blocked', at: ['roster.js', 'renderRoster'] },
  { id: 'retention', label: 'Joiners and leavers', ic: 'arrow-right-left', sec: 'Drivers', sub: 'Whether the driver count fell because people left or because nobody joined', at: ['retention.js', 'renderRetention'] },
  { id: 'leavers', label: 'Leaving drivers', ic: 'log-out', sec: 'Drivers', sub: 'Each driver who leaves: the steps, who does them, and the last money', at: ['leavers.js', 'renderLeavers'] },
  { id: 'top-performers', label: 'Top earners', ic: 'trophy', sec: 'Drivers', sub: 'The last complete week, and what the best did differently', at: ['topearners.js', 'renderTopEarners'] },
  { id: 'low-performers', label: 'Below target', ic: 'trending-down', sec: 'Drivers', sub: 'Gross Revenue against each driver’s own Gross Revenue target, and who is improving', at: ['lowperf.js', 'lowPerformersPage'] },
  /* Beneath the two ranking pages because it is the question they cannot
     answer. They rank a week; this one measures each driver against their OWN
     record, so a steadily excellent driver never appears on it and one in the
     middle who has quietly halved does. */
  { id: 'performance', label: 'Week on week', ic: 'chart-line', sec: 'Drivers', sub: 'Trips and Gross Revenue per driver, against the week before and against their own normal', at: ['performance.js', 'renderPerformance'] },
  /* Beside Compliance, because it is where most of that page's documents now
     come from: the operator's HR export is the only source for passport,
     Emirates ID, visa and RTA-permit expiry, and HR's licence date leads. */
  { id: 'driver-category', label: 'Category', ic: 'tags', sec: 'Drivers', sub: 'What each driver’s contract with the company is, and the tier (A, B or C) they reached last month', at: ['drivercategory.js', 'renderDriverCategory'] },
  { id: 'pay-rules', label: 'Pay rules', ic: 'percent', sec: 'Drivers', sub: 'How pay is worked out, every version of the rules, and how one is changed', at: ['payrules.js', 'renderPayRules'] },
  { id: 'leave', label: 'Leave', ic: 'tree-palm', sec: 'Drivers', sub: 'Who is away, on which days, and why, and the days each driver has left', at: ['leave.js', 'renderLeave'] },
  { id: 'contracts', label: 'Contracts', ic: 'signature', sec: 'Drivers', sub: 'When each driver joined, his basic wage, where his pay goes, and what is missing', at: ['contracts.js', 'renderContracts'] },
  { id: 'driver-notes', label: 'Warnings and notes', ic: 'notebook-pen', sec: 'Drivers', sub: 'What was said or written to a driver, when, why, and by whom', at: ['drivernotes.js', 'renderDriverNotes'] },
  { id: 'driver-questions', label: 'Drivers’ questions', ic: 'message-circle-question-mark', sec: 'Drivers', sub: 'What drivers say is wrong with their pay, who answers, and the page they ask it on', at: ['driverquestions.js', 'renderDriverQuestions'] },
  { id: 'online-hours', label: 'Online Hours', ic: 'clock', sec: 'Drivers', sub: 'Uber accounts online in each hour of a day. Uber keeps 31 days; FleetMirror keeps every day since 28 Jul 2026.', at: ['onlinehours.js', 'renderOnlineHours'] },
  { id: 'online-time', label: 'Late starts', ic: 'alarm-clock', sec: 'Drivers', sub: 'Who is past their own start time and has not been seen, with Call. Everybody against one time is one press away.', at: ['onlinetime.js', 'renderOnlineTime'] },
  { id: 'cancellations', label: 'Cancellations', ic: 'ban', sec: 'Drivers', sub: 'Every driver with a cancelled booking, and whether they or the rider called it off', at: ['cancellations.js', 'renderCancellations'] },
  /* Because the fold is now partly a RULE, and a rule that joins two humans
     has to be readable by the person who knows them. Under People rather than
     under Sources: it is a claim about who somebody is, not about a feed. */
  /* The texts drivers are sent on their own — the 05:00 cash reminder and
     the request to register a trip — and every one held back, with why.
     Under People: each row is a message to a person. */
  { id: 'messages', label: 'SMS log', ic: 'message-square-text', sec: 'Drivers', sub: 'Every text sent to a driver, and every one held back with its reason', at: ['messages.js', 'renderMessages'] },
  { id: 'send-text', label: 'Send a text', ic: 'send', sec: 'Drivers', sub: 'Write one text to a driver, a fleet or a list, and see who will get it first', at: ['sendtext.js', 'renderSendText'] },
  /* ── Fleet ───────────────────────────────────────────────────────────── */
  { id: 'live', label: 'Fleet right now', ic: 'map-pinned', sec: 'Fleet', sub: 'Positions from the FMS and CABMAN trackers and Uber’s driver status, checked every few minutes', at: ['rightnow.js', 'renderRightNow'] },
  { id: 'vehicles', label: 'Cars', ic: 'car-front', sec: 'Fleet', sub: 'How much each car is used, and how much money it brings in', at: ['vehicles.js', 'renderVehicles'] },
  /* The garage (docs/GARAGE-PLAN.md) and Tesla's own record of our cars. */
  { id: 'off-road', label: 'Off the road', ic: 'circle-parking-off', sec: 'Fleet', sub: 'Every car that is not working, why, since when, and when it is expected back', at: ['offroad.js', 'renderOffRoad'] },
  { id: 'garage', label: 'Garage', ic: 'wrench', sec: 'Fleet', sub: 'Every garage visit, what was done, what it cost, and work that was done twice', at: ['garage.js', 'renderGarage'] },
  { id: 'service-due', label: 'Service due', ic: 'calendar-cog', sec: 'Fleet', sub: 'Which cars are due for service by km or by date, and what was last read on each', at: ['servicedue.js', 'renderServiceDue'] },
  { id: 'parts', label: 'Spare parts', ic: 'package', sec: 'Fleet', sub: 'What is on the shelf, what was used on which car, and what to buy', at: ['parts.js', 'renderParts'] },
  { id: 'accidents', label: 'Accidents', ic: 'traffic-cone', sec: 'Fleet', sub: 'What happened, who pays, and whether the insurer has paid', at: ['accidents.js', 'renderAccidents'] },
  { id: 'car-health', label: 'Tesla health', ic: 'battery-charging', sec: 'Fleet', sub: 'Battery, range, tyres, warnings, warranty and service visits, as each Tesla reports them', at: ['carhealth.js', 'renderCarHealth'] },
  { id: 'tesla-control', label: 'Tesla control', ic: 'sliders-horizontal', sec: 'Fleet', sub: 'Every Tesla as it is now, and what can be done to it from here: lock, cool, charge, find, update', at: ['teslacontrol.js', 'renderTeslaControl'] },
  { id: 'handover', label: 'Handover', ic: 'key-round', sec: 'Fleet', sub: 'Who gave which car to whom, when, its km and its marks, signed by both', at: ['handover.js', 'renderHandover'] },
  { id: 'compliance', label: 'Papers due', ic: 'file-clock', sec: 'Fleet', sub: 'Which drivers and cars cannot legally work today, and which papers run out next', at: ['papersdue.js', 'renderPapersDue'] },
  { id: 'safety', label: 'Driving safety', ic: 'shield-check', sec: 'Fleet', sub: 'Harsh braking, speeding and sharp turns from the car trackers, plus tracker faults', at: ['safety.js', 'renderSafety'] },
  /* Asked for as "a tab on fleet with the vehicles numbers active on uber but
     not receiving any seat sensor or FMS data and which one's receiving". One
     row per car Uber lists as active, green or red per feed, and who to ring.
     Every rule behind it is in api/feed_routes.js. */
  { id: 'feeds', label: 'Tracker data', ic: 'satellite-dish', sec: 'Fleet', sub: 'Which cars active on Uber are sending seat-sensor and FMS data, and which are not, with each driver and their phone', at: ['feeds.js', 'renderFeeds'] },
  /* ── Unauthorized trips ──────────────────────────────────────────────── */
  { id: 'unauthorized', label: 'Unauthorized trips', ic: 'shield-alert', sec: 'Unauthorized trips', sub: 'Trips where the seat sensor saw a rider but no platform has a booking', at: ['unauthorized.js', 'renderUnauthorized'] },
  /* Each such trip followed until a person has decided it, and the money that
     comes back (docs/COMPANY-SYSTEM-PLAN.md section 5A). */
  { id: 'to-review', label: 'To review', ic: 'gavel', sec: 'Unauthorized trips', sub: 'Each trip with no booking, followed until somebody has decided what it was', at: ['to_review.js', 'renderToReview'] },
  { id: 'money-recovered', label: 'Money recovered', ic: 'circle-check-big', sec: 'Unauthorized trips', sub: 'What drivers paid back for trips with no booking, and where every one of those trips went', at: ['recovered.js', 'renderMoneyRecovered'] },
  /* THE LIST ITSELF, WITH AN ADDRESS. Asked for as "another tab of all
     unauthorized trips" — and until now there was no way to ask for one. The
     page above folds its segment list to eight of N and has no tab bar;
     #segments has always held the full filterable list and was reachable only
     by clicking a donut slice or a verdict chip, which is not a destination
     anybody can be sent to. It is the same page, not a second one: it now
     carries the attribution — who the evidence names beside each journey, on
     which rung, and how much of the list cannot be narrowed to one person at
     all. DRILL_PAGE already mapped `segments` into this section, so the strip
     lit correctly before this row existed and still does. */
  { id: 'segments', label: 'Full list', ic: 'list', sec: 'Unauthorized trips', sub: 'Every trip that carried a passenger nobody booked, with the likely driver and how sure we are', at: ['segments.js', 'renderSegments'] },
  /* ── Operations ──────────────────────────────────────────────────────── */
  { id: 'overview', label: 'Fleet activity', ic: 'activity', sec: 'Operations', sub: 'How many trips the fleet ran, on which platforms, and how they ended', at: ['overview.js', 'renderOverview'] },
  /* The record itself, browsable. Every other page here aggregates it; this
     one lists it, which is what an operator wants when they remember a job
     and not a statistic. */
  { id: 'trips', label: 'Every booking', ic: 'book-open', sec: 'Operations', sub: 'One row per booking, completed or not, newest first', at: ['trips.js', 'renderTrips'] },
  { id: 'complaints', label: 'Complaints and lost property', ic: 'message-square-warning', sec: 'Operations', sub: 'What a passenger or a hotel reported, who follows it up, and how it ended', at: ['complaints.js', 'renderComplaints'] },
  /* CASHSTOP, 2026-12-29: Uber has not given us the cash block, so a person sets
     it in Uber and says so here. */
  { id: 'cash-stop', label: 'Block Uber cash trips', ic: 'banknote-x', sec: 'Operations', sub: 'Drivers who hold too much cash: block their cash trips in Uber, and allow them again once the cash is in', at: ['cashstop.js', 'renderCashStop'] },
  { id: 'platforms', label: 'Platforms', ic: 'layers', sec: 'Operations', sub: 'Uber, Bolt, Yango and the hotel channel side by side: bookings, money, completion and offers accepted', at: ['platforms.js', 'renderPlatforms'] },
  { id: 'demand', label: 'When bookings come in', ic: 'chart-no-axes-column', sec: 'Operations', sub: 'Bookings by hour, weekday and day for the chosen dates', at: ['demand.js', 'renderDemand'] },
  /* The other half of the market, and the only page in the product that
     measures supply. It sits beside Demand because it is the same axes with
     the other series on them. */
  { id: 'supply', label: 'Online time', ic: 'radio', sec: 'Operations', sub: 'When and where drivers on Uber are online without a trip', at: ['supply.js', 'renderSupply'] },
  { id: 'optimise', label: 'Where cars wait', ic: 'circle-parking', sec: 'Operations', sub: 'Where cars wait for their next booking, and which cars to move', at: ['optimise.js', 'renderOptimise'] },
  { id: 'corridors', label: 'Routes', ic: 'waypoints', sec: 'Operations', sub: 'Which pickup areas feed which drop-off areas, and what each route earns', at: ['corridors.js', 'renderCorridors'] },
  /* The operator, 2026-11-16: "add flight details and flights actually
     landing, and how that impacts the airport trips" — landings at DXB and
     DWC from the OpenSky Network beside the fleet's airport pickups, hour by
     hour, and the relationship over a window (./airport.js, /api/airport). */
  { id: 'airport', label: 'Airport', ic: 'plane', sec: 'Operations', sub: 'Flights landing at DXB and DWC hour by hour, the fleet’s airport pickups, and how the two move together', at: ['airport.js', 'renderAirport'] },
  { id: 'forecast', label: 'Forecast', ic: 'cloud-sun', sec: 'Operations', sub: 'Expected bookings for the next three months, and how sure that is', at: ['forecast.js', 'renderForecast'] },
  { id: 'capacity', label: 'Driver cover', ic: 'layout-grid', sec: 'Operations', sub: 'Which hours of the week need more drivers next month than work them now', at: ['capacity.js', 'renderCapacity'] },
  { id: 'causes', label: 'Why bookings changed', ic: 'circle-question-mark', sec: 'Operations', sub: 'Sharp changes from month to month, split into more or fewer drivers and more or less work for each', at: ['causes.js', 'renderCauses'] },
  { id: 'analyst', label: 'Automated findings', ic: 'sparkles', sec: 'Operations', sub: 'Patterns a model finds in the bookings each night, and which of them the data confirms', at: ['analyst.js', 'renderAnalyst'] },
  /* ── Records and set-up ──────────────────────────────────────────────── */
  { id: 'hr-roster', label: 'HR documents', ic: 'id-card', sec: 'Records and set-up', sub: 'Whose passport, Emirates ID, licence, visa or RTA driver permit has expired by HR’s dates, and the upload of a new HR export', at: ['hrroster.js', 'renderHrRoster'] },
  { id: 'office-staff', label: 'Office staff', ic: 'briefcase', sec: 'Records and set-up', sub: 'People who work in the office: their job, papers, leave and last day', at: ['officestaff.js', 'renderOfficeStaff'] },
  { id: 'identity', label: 'Driver records', ic: 'fingerprint', sec: 'Records and set-up', sub: 'Platform records joined into one driver, and the evidence for each', at: ['identity.js', 'renderIdentity'] },
  { id: 'same-person', label: 'Possible duplicates', ic: 'copy', sec: 'Records and set-up', sub: 'Pairs of records only a person can settle: one driver, or two', at: ['sameperson.js', 'renderSamePerson'] },
  { id: 'suppliers', label: 'Suppliers', ic: 'truck', sec: 'Records and set-up', sub: 'What the company owes each supplier, what is late, and what is expected every month', at: ['suppliers.js', 'renderSuppliers'] },
  { id: 'cost-types', label: 'Cost types', ic: 'list-tree', sec: 'Records and set-up', sub: 'The list a cost is filed under, the line each lands on, and what the form asks', at: ['costtypes.js', 'renderCostTypes'] },
  { id: 'sources', label: 'Collection health', ic: 'heart-pulse', sec: 'Records and set-up', sub: 'Whether each source is still collecting, and how far back it goes', at: ['sources.js', 'renderSources'] },
  { id: 'coverage', label: 'Missing days', ic: 'calendar-x', sec: 'Records and set-up', sub: 'Which days each source collected, and which days are missing', at: ['coverage.js', 'renderCoverage'] },
  { id: 'providers', label: 'Provider fields', ic: 'database', sec: 'Records and set-up', sub: 'What each provider sends, where we keep it, and what no page uses', at: ['providers.js', 'renderProviders'] },
  { id: 'settings', label: 'Settings', ic: 'settings', sec: 'Records and set-up', sub: 'The logins each provider needs, when each runs out, and re-collecting days', at: ['settings.js', 'renderSettings'] },
];

/* EIGHT SECTIONS, by what the reader came to do (docs/MASTER-PLAN.md section 4,
   approved by the operator 2026-12-25).
   ─────────────────────────────────────────────────────────────────────────
   The seven before these (Today, Money, Finance, Work, People, Fleet, Sources)
   split by subject, and the audit of 2026-12-24 found what that cost: money
   sat under two headings with seven pages each, five forms that RECORD money
   were filed among the reports that read it, and unauthorized trips — money
   nobody has yet — were two of seven tabs under Fleet. So: Finance is every
   report about money, Record is every form, and Unauthorized trips is a job
   of its own. Every address is what it was; only its place and name moved,
   and the pages the plan adds take their places here as each is built. */
export const SECTIONS = [
  { id: 'Today', ic: 'sun', to: 'target' },
  { id: 'Finance', ic: 'coins', to: 'income' },
  { id: 'Record', ic: 'square-pen', to: 'deposits' },
  { id: 'Drivers', ic: 'users', to: 'drivers' },
  { id: 'Fleet', ic: 'car', to: 'live' },
  { id: 'Unauthorized trips', ic: 'triangle-alert', to: 'unauthorized' },
  { id: 'Operations', ic: 'route', to: 'overview' },
  { id: 'Records and set-up', ic: 'folder-cog', to: 'hr-roster' },
];
/* Pages that are a tab of another page's address (#settlement/cash) and have a
   place of their own in the menu: how much cash drivers hold, and what hotels
   owe, are two of the first questions Finance is asked. */
export const SUB_PAGES = {
  settlement: [{ param: 'cash', ic: 'wallet', label: 'Cash held by drivers', sub: 'How much cash each driver has not handed in yet' }, { param: 'receivables', ic: 'hourglass', label: 'Hotels owed', sub: 'Rides hotels and companies have not paid for yet' }],
  salik: [{ param: 'doubtful', ic: 'split', label: 'Crossings to decide', sub: 'Toll crossings where it is not certain who drove' }],
};

/* THE LINES OF THE MENU: which pages stand together, in each section.
   ─────────────────────────────────────────────────────────────────────────
   The operator, 2026-12-29: "The UI with the nested links on desktop became too
   complicated for the users. How can we make it easier whilst keeping the
   terminologies same?" Measured that day: 111 names in eight sections, Finance
   alone 27 in three rows of links, and over four of five pages a second row of tabs of
   their own; a Finance manager had 91 names on offer to do 8 daily jobs.

   A line of the menu is the first name here, and the pages of a line are the ONE
   row of tabs under the title. So the menu is 40 lines and never a second row.
   Every page keeps its name and its address; only what it stands beside changed.
   The first page a reader may open names the line for them. A page left out of
   every line, or put in two, fails test/side_menu.test.mjs. */
export const LINES = {
  Today: [['target', 'month-target', 'compare'], ['to-do', 'playbook', 'insights'], ['shift-plan']],
  Finance: [['income', 'revenue', 'finance'], ['unit', 'profit-car', 'profit-driver', 'cars-sold'], ['vehicle-costs', 'charging'], ['salik', 'salik/doubtful'],
    ['driver-pay', 'pay-run', 'advances', 'end-of-service'], ['where', 'settlement', 'settlement/cash', 'settlement/receivables'], ['corporate', 'hotel-invoices'],
    ['month-close', 'bank-match', 'payouts', 'reconcile', 'receipts', 'provenance']],
  Record: [['deposits', 'cash-taken', 'cash-day', 'cash-box', 'opening'], ['advance', 'policy'], ['salary', 'monthly-totals'], ['recovered-trip'], ['make-invoice', 'hotel-payment'],
    ['record-cost', 'fine', 'salik-statement'], ['add-car', 'record-car'], ['driver-sheet'], ['import-sheet', 'missing']],
  Drivers: [['drivers', 'roster', 'driver-category', 'retention', 'leavers'], ['top-performers', 'low-performers', 'performance'], ['online-hours', 'online-time', 'cancellations'],
    ['contracts', 'leave', 'pay-rules', 'driver-notes'], ['driver-questions', 'send-text', 'messages']],
  Fleet: [['live', 'feeds'], ['vehicles', 'handover', 'compliance'], ['garage', 'off-road', 'service-due', 'parts'], ['accidents', 'safety'], ['car-health', 'tesla-control']],
  'Unauthorized trips': [['unauthorized', 'to-review', 'money-recovered', 'segments']],
  Operations: [['overview', 'supply', 'capacity', 'forecast'], ['trips', 'platforms', 'demand', 'causes'], ['optimise', 'corridors', 'airport'], ['complaints'], ['cash-stop'], ['analyst']],
  'Records and set-up': [['hr-roster', 'identity', 'same-person', 'office-staff'], ['suppliers', 'cost-types'], ['sources', 'coverage', 'providers'], ['settings']],
};
/** One name of the menu, whether a page of its own ('income') or a tab with a
    place in the menu ('settlement/cash'): what it is called, drawn as, and where
    it goes. Null for a page the menu does not name. */
export function placeOf(id) {
  const [view, param] = String(id || '').split('/');
  const v = VIEWS.find((x) => x.id === view); if (!v) return null;
  if (!param) return { id: view, view, param: null, label: v.label, sub: v.sub, ic: v.ic, sec: v.sec };
  const x = (SUB_PAGES[view] || []).find((s) => s.param === param);
  return x ? { id: `${view}/${param}`, view, param, label: x.label, sub: x.sub || v.sub, ic: x.ic, sec: v.sec } : null;
}
/** Every name of the menu, in its order. */
export const PLACES = Object.values(LINES).flat(2);
/** The name an address stands on: #settlement/cash has one of its own, every
    other tab stands on its page's. Null for a page reached from a link. */
export const placeAt = (view, param) => (placeOf(`${view}/${param}`) && param ? `${view}/${param}` : VIEWS.some((v) => v.id === view) ? view : null);
/** The line a name stands on: its section, and the names beside it. */
export function lineOf(id) {
  for (const [sec, lines] of Object.entries(LINES)) { const l = lines.find((x) => x.includes(id)); if (l) return { sec, ids: l }; }
  return null;
}

/* MY PAGES: the six to eight pages each desk opens every day, first in the menu.
   ─────────────────────────────────────────────────────────────────────────
   Measured 2026-12-29: the daily work of one desk lay in up to five sections. A
   desk is a STARTING list, never a permission: anybody may choose any desk, a page
   the reader may not open is left out, and pins add to it or take from it. Signed
   in, the desk is the reader's role until they choose another (sidemenu.js). */
export const DESKS = {
  ALL: { name: 'Everyone', pages: ['target', 'to-do', 'live', 'drivers', 'vehicles', 'income'] },
  OWN: { name: 'Owner', pages: ['target', 'to-do', 'income', 'where', 'month-target', 'profit-car'] },
  FIN: { name: 'Finance manager', pages: ['to-do', 'income', 'settlement/cash', 'record-cost', 'hotel-invoices', 'pay-run', 'bank-match', 'month-close'] },
  CLK: { name: 'Cash desk', pages: ['to-do', 'deposits', 'cash-day', 'cash-box', 'advance', 'recovered-trip'] },
  OPS: { name: 'Operations manager', pages: ['target', 'to-do', 'shift-plan', 'live', 'tesla-control', 'low-performers', 'off-road', 'complaints'] },
  DSP: { name: 'Dispatcher', pages: ['to-do', 'shift-plan', 'live', 'tesla-control', 'online-time', 'handover', 'complaints', 'send-text'] },
  HRO: { name: 'HR officer', pages: ['to-do', 'hr-roster', 'driver-sheet', 'contracts', 'leave', 'leavers', 'compliance'] },
  SAF: { name: 'Safety & compliance', pages: ['to-do', 'to-review', 'accidents', 'safety', 'compliance', 'complaints'] },
  TEC: { name: 'Fleet technician', pages: ['to-do', 'off-road', 'garage', 'service-due', 'parts', 'compliance', 'handover'] },
};

/* Which section a view belongs to — EVERY view, including the ones with no
   VIEWS row.
   ─────────────────────────────────────────────────────────────────────────
   This replaces PARENT, which mapped a detail page to the top-level page it
   sits within so the rail could light it. PARENT had entries for driver,
   vehicle, property, day, performer, action, slot, segments and segment — and
   none for `trip` or `cohort`, so #trip/<id> and #cohort/<key> lit nothing at
   all and forced no group open: exactly the defect the comment it carried said
   had been fixed for the other three.

   Keyed on the section rather than on a parent page, because that is what the
   rail now shows, and covered by a test that walks every key of V and every
   VIEWS id — so the next view added cannot repeat it. */
export const DRILL_SECTION = {
  driver: 'Drivers', performer: 'Drivers', cohort: 'Drivers', watchlist: 'Drivers',
  vehicle: 'Fleet', 'garage-visit': 'Fleet', accident: 'Fleet', segment: 'Unauthorized trips',
  property: 'Finance', 'hotel-invoice': 'Finance',
  day: 'Operations', slot: 'Operations', trip: 'Operations',
  action: 'Today',
  access: 'Records and set-up', approvals: 'Records and set-up', 'fleet-names': 'Records and set-up',
};
/* A cohort is reached from six different pages, so its key says where it came
   from and the rail follows it home rather than guessing. */
export const COHORT_SECTION = { unit: 'Finance', settlement: 'Finance', tiers: 'Operations',
  vehicles: 'Fleet', safety: 'Fleet', roster: 'Drivers', retention: 'Drivers' };
export const sectionOf = (view, param) => {
  if (view === 'cohort') {
    return COHORT_SECTION[String(param || '').split('-')[0]] || DRILL_SECTION.cohort;
  }
  return (VIEWS.find((v) => v.id === view) || {}).sec || DRILL_SECTION[view] || null;
};
/* Which page inside the section a drill-down belongs to. Only for lighting the
   strip — the section itself comes from sectionOf, which covers more keys. */
export const DRILL_PAGE = { driver: 'drivers', performer: 'top-performers', watchlist: 'low-performers', vehicle: 'vehicles',
  property: 'corporate', 'hotel-invoice': 'hotel-invoices', day: 'demand', slot: 'demand', trip: 'trips',
  segment: 'segments', action: 'playbook',
  access: 'settings', approvals: 'settings', 'fleet-names': 'settings' };
/* A crumb names a page by the name the menu gives it, never a second one. */
export const viewLabel = (id) => (VIEWS.find((v) => v.id === id) || {}).label || id;

/* PAGES REACHED FROM A LINK, not from the menu: the same two names, for the
   phone's frame. */
export const DRILL_AT = {
  driver: ['driver.js', 'renderDriver'], vehicle: ['vehicle.js', 'renderVehicle'],
  performer: ['performers.js', 'renderPerformer'], watchlist: ['lowperf.js', 'watchListPage'],
  cohort: ['cohort.js', 'renderCohort'], property: ['corporate.js', 'renderProperty'],
  day: ['day.js', 'renderDay'], slot: ['slot.js', 'renderSlot'], trip: ['trip.js', 'renderTrip'],
  segment: ['segments.js', 'renderSegment'], action: ['action.js', 'renderAction'],
  'garage-visit': ['garagevisit.js', 'renderGarageVisit'], accident: ['accidents.js', 'renderAccident'], 'hotel-invoice': ['hotelinvoices.js', 'renderHotelInvoice'],
  account: ['account.js', 'accountPage'], access: ['accessadmin.js', 'accessPage'],
  approvals: ['approvals.js', 'approvalsPage'], 'fleet-names': ['fleetsadmin.js', 'fleetsPage'],
};
/* What a page reached from a link is called where nothing better is known. */
export const DRILL_LABEL = { driver: 'Driver', vehicle: 'Car', performer: 'One driver’s week', watchlist: 'Watch list',
  cohort: 'The list behind the figure', property: 'Hotel or company', day: 'One day', slot: 'One hour of the week',
  trip: 'One booking', segment: 'One unauthorized trip', action: 'One finding', 'garage-visit': 'Garage visit', accident: 'Accident', 'hotel-invoice': 'Hotel invoice',
  account: 'My account', access: 'Access', approvals: 'Approvals', 'fleet-names': 'Fleet names' };
export const rowOf = (id) => VIEWS.find((v) => v.id === id) || null;
/** The module and function that draw a page, or null where none is named. */
export const drawnBy = (id) => rowOf(id)?.at || DRILL_AT[id] || null;

/* THE JOBS DONE ON THE MOVE, for the top of the phone's first screen: what a
   supervisor does standing beside a car. Each is one page of the menu above and
   is offered only while that page is ON the menu, so a job appears by itself
   the day its page is added and nobody is sent to a form that does not exist.
   `to` is the address the job opens: the form, where the page has one of its own.
   `cap` is the right its Save asks for and `cls` what it cannot be done without
   (access.js mayJob): until 2026-12-28 a button was offered to whoever could
   open the page, so Safety was offered a garage visit the server refuses. */
export const JOBS = [
  { view: 'deposits', cap: 'cash.record', label: 'Take cash', sub: 'from a driver', ic: 'banknote-arrow-down', to: ['deposits'] },
  { view: 'cash-taken', cap: 'cash.take', label: 'Take cash for Accounts', sub: 'from a driver, they accept it', ic: 'banknote-check', to: ['cash-taken'] },
  { view: 'handover', cap: ['garage.record', 'desk.record'], label: 'Hand over a car', sub: 'signed by both', ic: 'key-round', to: ['handover', 'new'] },
  { view: 'garage', cap: 'garage.record', label: 'Book a garage visit', sub: 'with photos', ic: 'wrench', to: ['garage-visit', 'new'] },
  { view: 'fine', cap: 'cost.record', label: 'Record a fine', sub: 'who had the car', ic: 'siren', to: ['fine'] },
  { view: 'accidents', cap: ['garage.record', 'desk.record'], label: 'Record an accident', sub: 'on the road', ic: 'traffic-cone', to: ['accident', 'new'] },
  { view: 'to-review', cap: 'finding.own', label: 'Answer an unauthorized trip', sub: 'what it was', ic: 'gavel', to: ['to-review'] },
  { view: 'online-time', cls: 'CT', label: 'Call a late starter', sub: 'who has not come online', ic: 'phone', to: ['online-time'] },
  { view: 'record-cost', cap: 'cost.record', label: 'Record a bill', sub: 'with its picture', ic: 'receipt', to: ['record-cost'] },
  { view: 'advance', cap: 'cash.record', label: 'Give an advance', sub: 'or a deduction', ic: 'diff', to: ['advance'] },
  { view: 'recovered-trip', cap: 'cash.record', label: 'Take money for a trip', sub: 'an agreed unauthorized trip', ic: 'undo-2', to: ['recovered-trip'] },
];
export const jobs = (views = VIEWS) => JOBS.filter((j) => views.some((v) => v.id === j.view));
