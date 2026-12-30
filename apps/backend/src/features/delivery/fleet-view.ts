import type { Sql } from '../../database.js';
export async function links(
  sql: Sql,
  uid: string | null,
  restaurant: string | null,
  id: string | null = null,
) {
  return (
    await sql.query(
      `SELECT f.id,f.restaurant_id AS "restaurantId",f.user_id AS "courierId",f.branch_ids AS "branchIds",f.status,f.version,r.data->>'name' AS "restaurantName",p.details->>'name' AS "courierName" FROM fleets f JOIN restaurants r ON f.restaurant_id=r.id JOIN rider_profiles p ON p.user_id=f.user_id WHERE ($1::uuid IS NULL OR f.user_id=$1) AND ($2::uuid IS NULL OR f.restaurant_id=$2) AND ($3::uuid IS NULL OR f.id=$3)`,
      [uid, restaurant, id],
    )
  ).rows;
}
