# Fleet Collector Agents

Automated collectors that **backfill a full operational year** and then **keep the data fresh** for the
Ecosine / Egari analytics dashboard. Node + Postgres, containerized. One agent per source, all
normalized on **license plate** so a driver/vehicle rolls up across every platform.

## What each source gives (tested 2026-08-21)

| Source | Fleets | History | Pull mechanism | Limits |
|---|---|---|---|---|
| **FMS/InfoTrack** | Ecosine + Egari | ≥12 months | `GetTripPassenger` + `GetAlertData`, monthly chunks | 31-day max range |
| **Uber** | Ecosine | ~12 months | report pipeline → CSV (`GenerateReport`→poll→`DownloadReport`) | 31-day range · **3 concurrent** · async |
| **Yango** | Ecosine | ≥12 months | `orders/list` cursor pages + driver summary + ledger | 40 rows/page |
| **CABMAN/DT** | Ecosine | realtime only | poll `GetIVDData`, append snapshots | no history param |
| **Bolt** | Egari (roster) | portal blocked | FI API roster; portal trips/earnings need a fresh refresh token | ~7-day token |
| **PowerDrive** (YoCharge, charging) | both, as fleet groups | every session | `/open/v1/users` (all customers, pruned to ours) + `/open/v1/mini-transactions` + `/v3/mini-transactions?user_id=`; GET only | 40 users/page (more times out) · MENA host + tenant `client-id` · `src/sources/yocharge.js` (2026-11-03) |
| **Network International** (card machines, via the team's Google Sheet) | both | since 2025-12-13 | Google Sheets API as a service account, hourly; each read replaces the days it covers | day, terminal, amount and Emirates ID only — no time, no reference |
| **OpenSky Network** (flights, not fleet data) | Dubai's airports: OMDB (DXB), OMDW (DWC) | yesterday and back 30 days; today only as live estimates | `/api/flights/arrival` per airport per UTC day (30 credits) + `/api/states/all` over Dubai every 2 min (1 credit, a separate pool); OAuth2 client credentials | 4,000 credits a day each · published in a nightly batch (today 404s) · no aircraft type · `src/sources/flights.js` (2026-11-16) |

## Run

```bash
cp .env.example .env      # fill in credentials
docker compose up -d db
docker compose run --rm collector node src/index.js backfill   # one-off: pull the last 12 months
docker compose up -d collector api                             # scheduler + read API on :8080
```

Local (no Docker): `npm install && npm run migrate && npm run backfill && npm start` (needs a Postgres in `.env`).

## How it stays up to date

- **backfill** (once): walks back `BACKFILL_MONTHS` months per source.
- **scheduler** (container default):
  - **CABMAN every 5 minutes** (`CABMAN_CRON=*/5 * * * *`) — pulls `GetIVDData` and saves each snapshot
    to `telemetry_snapshot`. `polled_at` advances every poll (so "last seen" is never >5 min stale),
    while position rows dedupe on the device fix time so idle vehicles don't create fake movement.
  - Uber/FMS live status every `LIVE_STATUS_SECONDS` (default 120s). The Uber leg
    (`/v1/vehicle-suppliers/drivers/actions`) writes three things besides the plate-keyed
    `telemetry_snapshot`: `driver_status_now` / `driver_status_event` (the driver's own
    ONLINE/ONTRIP/OFFLINE with **the instant the provider says it changed**), and the phone
    and email on `driver_compliance`. All three were being discarded until 2026-09-14 — see
    `docs/COVERAGE.md`, "The live driver status was arriving every two minutes".
  - a cron **incremental** every 30 min re-pulls the trailing `INCREMENTAL_DAYS` of trips/earnings.
  - **PowerDrive charging** every six hours (`YOCHARGE_CRON=17 */6 * * *`, Dubai): every customer and
    wallet, the links to our people, our customers' sessions and the charges put on cars
    (`src/sources/yocharge.js`; job mode `charging` for a run on demand). Between them, at 03:17,
    09:17, 15:17 and 21:17 (`YOCHARGE_WALLETS_CRON`), our customers' wallets only, one by one, with
    the day's sessions (job mode `charging-wallets`).
  - **Flights (OpenSky)** at 01:41 UTC and every third hour after: arrivals at DXB and DWC for each
    UTC day not yet collected, back `OPENSKY_BACKFILL_DAYS` (30), never below
    `OPENSKY_CREDIT_FLOOR`; and every two minutes, the live state vectors over Dubai, from which
    landings are inferred by the final-approach rule (`src/sources/flights.js`; read by
    `/api/airport` and the Airport page). Silent but for "no OpenSky client configured" until
    `OPENSKY_CLIENT_ID` and `OPENSKY_CLIENT_SECRET` are set.
- All writes are **idempotent upserts** keyed on the source's natural id (Uber Trip UUID, Yango order
  id, FMS `plate|start`, CABMAN `plate|fix-time`), so re-runs never duplicate.

## The supervisory ("AI agent") layer — where an LLM earns its place

Bulk ETL is deterministic (the code above). An LLM agent is worth adding for the judgment calls:
- **Re-auth**: Uber-web and Yango ride on browser cookies that expire; Bolt's refresh token lasts ~7
  days. A supervisor watches for 401/redirect/`REFRESH_TOKEN_INVALID` in `collection_run.error` and
  drives re-login / re-capture.
- **Schema drift**: alert when a source adds/renames fields (the `raw` JSONB preserves everything).
- **Anomaly digests**: summarize sudden drops in trips/earnings or spikes in cancellations/alerts.

## Public driver API

For another site to read, with no sign-in (FIX-STATUS PUB). GET only, CORS open (narrow it with `PUBLIC_API_ORIGINS`).

- `GET /api/public/v1/drivers`: everyone listed, in last-month rank order, with `windows`, `fleets` and `ranked`
  counts.
- `GET /api/public/v1/drivers/{id}`: one driver.
- `GET /api/public/v1/drivers/{id}/photo`: the photograph (`photo_url` in each row points here).

Each driver: `id`, `name`, `fleet{id,name}`, `photo_url` (or `photo_absent_reason`), `earned{last_month, all_time,
today}`, and `rank{last_month, all_time, today}`.
- Each money figure is `{aed, basis}`, or `{aed: null, absent_reason}`.
- Each rank is `{fleet, overall}`, or the reason it has none.
- Today is ranked by completed trips (refreshed every 30 minutes). Today's money is gross fares priced so far.

The id is opaque and stable per person. Fields are added in one place: `FIELDS` in `api/public_api_routes.js`.

To hide a driver, `POST /api/public-api/hidden` with `{"id": "...", "hidden": true}` and the admin token.

## Store

See `sql/schema.sql`. Facts: `trip`, `driver_performance`, `ledger_entry`, `alert`,
`telemetry_snapshot`. Dimensions: `vehicle`, `driver` (+ `driver_platform_id`). Bookkeeping:
`collection_run`, `source_state`. The read API (`api/server.js`) serves the dashboard:
`/api/kpis`, `/api/trips/daily`, `/api/trips/hourly`, `/api/mix`, `/api/drivers/leaderboard`,
`/api/platforms`, `/api/live`.

## Security

No secrets in the repo. All credentials come from `.env` / container secrets. Rotate anything shared
in plaintext. `.env` is gitignored.
