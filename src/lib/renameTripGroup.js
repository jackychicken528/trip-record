// Renames a grouped itinerary. Group membership is implicit (Trip.trip_name),
// so every trip carrying the old name moves, including trashed ones so a later
// restore lands in the renamed group. The TripGroup metadata record and any
// share links (resolved by group_name) follow, keeping existing links working.
export async function renameTripGroup(entities, oldName, newName) {
  const from = String(oldName || '').trim();
  const to = String(newName || '').trim();
  if (!to) throw new Error('行程名稱不可為空白。');
  if (to === from) return { name: from, trips: [] };

  const [trips, existingTrips, groups, existingGroups, shares] = await Promise.all([
    entities.Trip.filter({ trip_name: oldName }),
    entities.Trip.filter({ trip_name: to }),
    entities.TripGroup.filter({ name: oldName }),
    entities.TripGroup.filter({ name: to }),
    entities.TripShare.filter({ group_name: oldName }),
  ]);
  if (existingTrips.length > 0 || existingGroups.length > 0) throw new Error('已有同名的行程，請使用其他名稱。');

  const renamed = [];
  for (const trip of trips) renamed.push(await entities.Trip.update(trip.id, { trip_name: to }));
  for (const group of groups) await entities.TripGroup.update(group.id, { name: to });
  for (const share of shares) await entities.TripShare.update(share.id, { group_name: to });
  return { name: to, trips: renamed };
}
