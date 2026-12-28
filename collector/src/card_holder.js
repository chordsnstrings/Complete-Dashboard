/* WHOSE A CARD PAYMENT IS — the one place that says it.
   ─────────────────────────────────────────────────────────────────────────
   Two answers, in this order.
     1. The Google Sheet names a driver by Emirates ID, and the view
        card_id_person (sql/schema_v127.sql) knows the person: he is it.
     2. The sheet names nobody, and the office wrote down who had the machine
        that day (card_machine_hold, sql/schema_v184.sql): that driver is it.
   A payment whose sheet DOES name an Emirates ID we cannot place stays on
   nobody: the sheet says it was somebody, and a machine's holder is not proof
   that the sheet was wrong. That one is placed by linking the ID.

   The payments are deleted and read again from the sheet every hour
   (src/sources/network_cards.js), so whose they are is never written on them:
   every reader works it out with the words below, and a holder typed or taken
   back moves that machine's payments of those days and no other. */

/** The driver who had the machine that day, or NULL. `p` is card_payment. */
export const HOLDER = (p = 'p') => `(SELECT h.person_id FROM card_machine_hold h WHERE h.undone_at IS NULL AND ${p}.emirates_id IS NULL
    AND h.terminal_id = ${p}.terminal_id AND ${p}.txn_day >= h.from_day AND (h.to_day IS NULL OR ${p}.txn_day <= h.to_day) LIMIT 1)`;

/** The person a payment is on, or NULL. `m` is card_id_person, LEFT JOINed on
    the Emirates ID. */
export const ON_PERSON = (p = 'p', m = 'm') => `coalesce(${m}.person_id, ${HOLDER(p)})`;
