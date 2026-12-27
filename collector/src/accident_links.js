/* WHEN TWO RECORDS OF ONE DRIVER ARE JOINED, his accidents follow him.
   ─────────────────────────────────────────────────────────────────────────
   An accident, the part of it he was asked to pay (sql/schema_v169.sql) and an
   accident visit to a garage (garage_visit.driver_id, schema_v150) all point at
   a driver. The visit's pointer was missed when the garage was built: joining
   two records of a man who had an accident visit was refused by the database
   ("violates foreign key constraint"), so the records could not be joined at
   all (found 2026-12-25; test/person_merge.test.mjs).

   A part he was charged is also a line on his account, and a record with one
   of those is joined only by a person who authorises it
   (api/person_merge_routes.js), which calls this too. */
export async function followAccidentFold(q, survivor, gone) {
  const drop = [...new Set((gone || []).map(Number))].filter((n) => Number.isInteger(n) && n !== Number(survivor));
  if (!drop.length) return { accidents: 0, shares: 0, visits: 0 };
  const move = async (table, col) => (await q(`UPDATE ${table} SET ${col} = $1 WHERE ${col} = ANY($2::bigint[]) RETURNING 1 AS x`, [Number(survivor), drop])).length;
  return { accidents: await move('accident', 'person_id'), shares: await move('accident_share', 'person_id'), visits: await move('garage_visit', 'driver_id') };
}
