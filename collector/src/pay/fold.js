/* One human's two person records become one: what the pay pages hold about him
   follows (src/persons.js, api/person_merge_routes.js). The estimates of the
   record that goes are the app's own working and are dropped: the next pass
   works his month out whole. What a person typed or decided is moved. */
export async function followPayFold(q, survivor, gone) {
  await q(`DELETE FROM pay_estimate_day WHERE person_id = ANY($1::bigint[])`, [gone]);
  for (const t of ['pay_person_term', 'person_absence', 'pay_run_person', 'fine_notice', 'toll_match', 'toll_decision', 'work_fact', 'service_month_person', 'service_payment', 'bank_file_person']) {
    await q(`UPDATE ${t} SET person_id = $1 WHERE person_id = ANY($2::bigint[])`, [survivor, gone]);
  }
}
