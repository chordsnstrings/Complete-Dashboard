/* One human's two person records become one: what the pay pages hold about him
   follows (src/persons.js, api/person_merge_routes.js). The estimates of the
   record that goes are the app's own working and are dropped: the next pass
   works his month out whole. What a person typed or decided is moved. */
export async function followPayFold(q, survivor, gone) {
  await q(`DELETE FROM pay_estimate_day WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_match', 'toll_decision', 'work_fact', 'service_month_person', 'service_payment', 'bank_file_person']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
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
