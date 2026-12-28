/* One human's two person records become one: what the pay pages hold about him
   follows (src/persons.js, api/person_merge_routes.js). The estimates of the
   record that goes are the app's own working and are dropped: the next pass
   works his month out whole. What a person typed or decided is moved. */
export async function followPayFold(q, survivor, gone) {
  await q(`DELETE FROM pay_estimate_day WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_match', 'toll_decision', 'work_fact', 'service_month_person', 'service_payment', 'bank_file_person']) {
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
