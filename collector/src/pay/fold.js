/* One human's two person records become one: what the pay pages hold about him
   follows (src/persons.js, api/person_merge_routes.js). The estimates of the
   record that goes are the app's own working and are dropped: the next pass
   works his month out whole. What a person typed or decided is moved. */
export async function followPayFold(q, survivor, gone) {
  await q(`DELETE FROM pay_estimate_day WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_match', 'toll_decision', 'work_fact', 'service_month_person', 'service_payment', 'bank_file_person',
    /* papers typed by hand, leave asked for, notes (sql/schema_v182.sql) */
    'person_paper', 'leave_request', 'driver_note',
    /* cash waiting for a second person, and who held a card machine (sql/schema_v184.sql) */
    'ledger_ask', 'card_machine_hold']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
  /* What HR wrote about him as a record of our own (sql/schema_v181.sql). One
     number stands for a person at a time: where both records had one, the number
     of the record that stays is his, and the other ends with that said. */
  await q(`UPDATE driver_phone SET ended_by = 'system', ended_at = now(), ended_why = 'Two records became one. The number of the other record stands.'
            WHERE ended_at IS NULL AND person_id = ANY($2::bigint[])
              AND (EXISTS (SELECT 1 FROM driver_phone k WHERE k.person_id = $1 AND k.ended_at IS NULL)
                   OR person_id <> (SELECT min(m.person_id) FROM driver_phone m WHERE m.ended_at IS NULL AND m.person_id = ANY($2::bigint[])))`, [survivor, gone]);
  for (const t of ['driver_added', 'driver_expected_account', 'driver_phone', 'driver_fleet', 'driver_sheet_row']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
  for (const c of ['from_person', 'to_person']) await q(`UPDATE driver_account_split SET ${c} = $1 WHERE ${c} = ANY($2::bigint[])`, [survivor, gone]);
  /* A driver who leaves and the last money (sql/schema_v183.sql), a month with
     nothing due and a target typed for one driver (v190). Where both records say
     the same thing for the same month, the one that stays is kept and the other
     is taken back, or the move would meet the one-a-month rule. */
  for (const [t, key] of [['leaver', 'last_day'], ['pay_nothing_due', 'month'], ['driver_target', 'from_month']]) {
    await q(`UPDATE ${t} x SET undone_by = 'the app', undone_at = now(), undone_why = 'Two records of one person were joined, and the other had it too' WHERE x.person_id = ANY($2::bigint[]) AND x.undone_at IS NULL
        AND (EXISTS (SELECT 1 FROM ${t} y WHERE y.person_id = $1 AND y.${key} = x.${key} AND y.undone_at IS NULL) OR EXISTS (SELECT 1 FROM ${t} y WHERE y.person_id = ANY($2::bigint[]) AND y.id < x.id AND y.${key} = x.${key} AND y.undone_at IS NULL))`, [survivor, gone]);
  }
  for (const t of ['leaver', 'last_money', 'pay_nothing_due', 'driver_target']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
  /* The shift plan, texts and complaints (sql/schema_v185.sql, v186). The plan
     holds a person once in a shift and one usual car: where both records had one,
     the row of the record that goes is taken back, with that reason. */
  const twice = "undone_by = 'the system', undone_at = now(), undone_why = 'Two records of one driver became one'";
  await q(`UPDATE shift_plan p SET ${twice} WHERE p.undone_at IS NULL AND p.person_id = ANY($2::bigint[]) AND EXISTS (SELECT 1 FROM shift_plan o WHERE o.undone_at IS NULL AND o.day = p.day AND o.shift = p.shift AND (o.person_id = $1 OR (o.person_id = ANY($2::bigint[]) AND o.id > p.id)))`, [survivor, gone]);
  await q(`UPDATE usual_car p SET ${twice} WHERE p.undone_at IS NULL AND p.person_id = ANY($2::bigint[]) AND EXISTS (SELECT 1 FROM usual_car o WHERE o.undone_at IS NULL AND (o.person_id = $1 OR (o.person_id = ANY($2::bigint[]) AND o.id > p.id)))`, [survivor, gone]);
  for (const t of ['shift_plan', 'usual_car', 'person_text_to', 'complaint']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
  /* Uber cash blocked by hand (sql/schema_v196.sql): one open block to a driver.
     Where both records had one, the first set stands, whichever record it is on: the
     cash is counted from the 30 days before it (api/cash_stop.js), and the later
     block would drop what the first was set for. */
  await q(`UPDATE cash_stop p SET ${twice} WHERE p.undone_at IS NULL AND p.allowed_at IS NULL AND p.person_id = ANY(ARRAY[$1::bigint] || $2::bigint[]) AND EXISTS (SELECT 1 FROM cash_stop o WHERE o.undone_at IS NULL AND o.allowed_at IS NULL AND o.person_id = ANY(ARRAY[$1::bigint] || $2::bigint[]) AND (o.blocked_at, o.id) < (p.blocked_at, p.id))`, [survivor, gone]);
  await q(`UPDATE cash_stop SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  /* What the calls to him gave (sql/schema_v197.sql). */
  await q(`UPDATE driver_call SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  /* Who was named on a fine before it was put right (sql/schema_v187.sql). */
  for (const c of ['person_id', 'was_person_id']) await q(`UPDATE fine_change SET ${c} = $1 WHERE ${c} = ANY($2::bigint[])`, [survivor, gone]);
  /* His own page (sql/schema_v174.sql): what he asked and whether he may use the
     page follow him. A phone signed in as the record that goes is signed out,
     and a code sent to it no longer opens anything: he signs in again and sees
     the whole of his figures. */
  await q(`DELETE FROM driver_session WHERE person_id = ANY($1::bigint[])`, [gone]);
  await q(`DELETE FROM driver_code WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['driver_question', 'driver_page_person']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
}
