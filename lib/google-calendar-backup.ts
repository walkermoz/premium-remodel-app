export type CalendarBackupConnection = {
  organization_id: string;
  profile_id: string;
};
export type CalendarSyncResult = {
  synced: number;
  failed: number;
  skipped: number;
};

/** A failed connection/business must not stop the remaining backups. */
export async function runCalendarBackupBatch(
  connections: CalendarBackupConnection[],
  sync: (
    organizationId: string,
    profileIds: string[],
  ) => Promise<CalendarSyncResult>,
) {
  const organizations = new Map<string, Set<string>>();
  for (const connection of connections) {
    const profiles =
      organizations.get(connection.organization_id) || new Set<string>();
    profiles.add(connection.profile_id);
    organizations.set(connection.organization_id, profiles);
  }
  const result = { processed: 0, synced: 0, failed: 0, skipped: 0 };
  for (const [organizationId, ids] of organizations) {
    const profileIds = [...ids];
    result.processed += profileIds.length;
    try {
      const batch = await sync(organizationId, profileIds);
      result.synced += batch.synced;
      result.failed += batch.failed;
      result.skipped += batch.skipped;
    } catch {
      result.failed += profileIds.length;
    }
  }
  return result;
}
