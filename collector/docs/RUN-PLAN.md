# RUN: what was missing so that the company runs through this app alone

Asked for on 2026-12-28: "audit all changes required then build it". Three people's worth of work was tried on a practice
copy (771,853 made-up trips, 315 drivers, 140 cars, one signed-in made-up person per role): the cash desk and Finance, HR and pay,
cars, garage and operations. 73 jobs: 20 went through, 31 went through in part, 22 did not.

**What stopped most of them was one thing.** Every form that names a driver or adds a picture used the cash desk's
addresses, so it was empty for the HR officer, Operations, the Technician and Safety, who are the people who fill it in.

## 1. The shared base (built first; everything below stands on it)

| what | where |
|---|---|
| The names a form chooses from: a name and a number, for whoever may name a driver | `api/people_routes.js`, `GET /api/people/names` |
| Pictures of a car or of a person, in the one store, through a door of their own; a PDF is accepted | `api/picture_routes.js`, `sql/schema_v180.sql` |
| Another door for one role (`subjectFor`), more than one action (`capAny`) | `api/access/shape.js`, `middleware.js`, `manifest.js` |
| A refusal says what in words and who can do it | `cannotSentence`, `api/public/access_model.js` |
| Opened to the role whose job it is | Finance: doubtful Salik crossings, contract facts and their approval, the hotel plan, the last day a leaver is paid by, the pick-up of a hotel ride, charging wallets with no driver. Cash desk and Finance: card payments with no driver. Safety: recording a renewed paper of a car |

## 2. The parts

| part | pages | tables | what it closes |
|---|---|---|---|
| ROLES | every page a role opens | none | false zeros where a figure is only hidden, pages that break for one role, the first page and the job buttons by role, a download on the seven lists people work from |
| PEOPLE | Add drivers | v181 | a driver before the first trip; every contract from one sheet with one approval; a mobile number; the fleet from a date; joining records and taking them apart |
| HR | Warnings and notes, Office staff, Leave, Papers due | v182 | a paper renewed between two HR exports; leave asked for, approved, refused; who is away, for Operations; office staff |
| LEAVERS | Leaving drivers | v183 | the steps, and the last pay, end of service, leave, advances and cash in one figure, written on his account |
| MONEY | Pay run, Month close | v190 | a waiting driver paid on what is known; nothing due; closing with an estimate; a target for one driver |
| CASH | Cash of one day, Office cash box, Bank match | v184 | thirty hand-ins on one list; the box counted against what went in and out; a second person for a large advance; a printed receipt; who held a card machine; one bank line for many payments |
| PLAN | Shift plan, Send a text | v185 | who drives what tomorrow; free cars; a text to one or many |
| DESK | Complaints and lost property | v186 | what was reported, who follows it, how it ended |
| CARS | Add a car, Fine, Off the road | v187 | a car before a platform reports it; a list of fines from a file; a second person for a garage bill; one reason for many cars |
| UPKEEP | Service due, Spare parts | v188 | service by km or by date; the shelf |
| TODO | To do | v189 | one list of what is late, waiting or running out, by whose job it is, and the e-mails that say so; a warning when the app itself is down |

## 3. What is assumed until the operator says otherwise

1. The second person's limit is the cost book's (AED 1,000) for an advance, cash paid out of the box and a garage bill too. For an
   advance and for the box it is the limit of a day: what one driver was given, or one shop or one person had from the box.
2. Finance or Management approves a wage, a worker number and a bank account.
3. ~~The Dispatcher reads handovers, accidents and reasons a car stands, and records none of them.~~ **Decided, 2026-12-30: "All,
   texts included".** The Dispatcher records what came of a call, handovers, accidents, reasons a car stands and the shift plan, and
   writes to drivers (`desk.record`, `texts.send`). More than 20 drivers still need a second person's yes.
4. The text receipt for cash stays off (decision D5). A receipt can be printed.
5. Leave: HR records and Management approves; Operations and the Dispatcher see from when to when, never the kind.
6. A garage bill waits for somebody who may approve a cost and did not enter it.
7. Bank details in the HR export are still not kept. The driver sheet takes them, and a second person approves them.
8. November 2026 is typed from a sheet; the app works pay out from December.
9. The reminder e-mails are off until somebody writes down who gets them (Settings).
10. A toll refund kept over is not paid out when a driver leaves: it is said on the last money.

### 3b. The operator's seven answers for the daily work of Operations (2026-12-30; built as FIX-STATUS OPSDAY)

1. **Late** is late against the planned shift; without a plan, against the driver's own usual start, and the list says which. Neither
   known: "no start time known", never late.
2. The Dispatcher may record all of it, texts included (assumption 3 above).
3. **No WhatsApp**, only Call.
4. Texts about unauthorized trips: "Turn on with this update". Nothing is switched on before the operator has read the exact words.
5. Sign-in stays optional. A text a person writes still needs somebody signed in to send it.
6. The Operations manager may take a driver's cash; it stays open until Accounts (Finance) accepts it.
7. 20 to 60 calls a day: the plan's saving of about 25 hours a month stands.
11. A last money paid on what is known that day is final; nobody is asked for a difference later.
12. Between 22:00 and 07:00 no text a person wrote and no receipt goes out; the cash text waits for 05:00.
13. After the last working day a driver's mobile joins no new account; a platform account still does.

## 4. Outside, by decision

Dispatching rides, recruitment, chat, moving money at the bank, the legal books and the VAT return. Security work is later.
