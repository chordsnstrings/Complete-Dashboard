/* One human's two person records become one: what the pay pages hold about him
   follows (src/persons.js, api/person_merge_routes.js). The estimates of the
   record that goes are the app's own working and are dropped: the next pass
   works his month out whole. What a person typed or decided is moved. */
export async function followPayFold(q, survivor, gone) {
  await q(`DELETE FROM pay_estimate_day WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_match', 'toll_decision', 'work_fact', 'service_month_person', 'service_payment', 'bank_file_person',
    /* papers typed by hand, leave asked for, notes (sql/schema_v182.sql) */
    'person_paper', 'leave_request', 'driver_note']) {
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
