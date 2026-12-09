import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { getDatabase } from ".";

// SQL hashes from the pre-upstream fork and the v2.50.0 Backtik release.
// That release recorded the compatibility migration ahead of upstream 0074–0078.
const legacyBacktikHashes = [
  "bb47bff4b54681f0591a58ff4c446b5390e960ab1b883eea390f1810e3eea570",
  "dbc2108977089120c122aec5e51db6b7849401cbb5a92b2d378073225be5862c",
  "1264307759c3754c9ee1906866abcc3fa000bb7c07ce1fb1496f1221475daa16",
];

export async function migrateDatabase(
  db: ReturnType<typeof getDatabase>,
  migrationsFolder: string,
) {
  const repairedLegacyJournal = await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('kaneo-backtik-drizzle-upgrade'))`,
    );
    const migrationTable = await tx.execute<{ present: boolean }>(
      sql`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present`,
    );
    if (!migrationTable.rows[0]?.present) return false;

    const history = await tx.execute<{ hash: string }>(
      sql`SELECT hash FROM drizzle.__drizzle_migrations`,
    );
    const applied = new Set(history.rows.map(({ hash }) => hash));
    if (!legacyBacktikHashes.some((hash) => applied.has(hash))) return false;

    // The last fork timestamp can be newer than unapplied upstream migrations.
    // Keep the recorded timestamps and execute the missing SQL in journal order.
    for (const { hash, sql: statements, folderMillis } of readMigrationFiles({
      migrationsFolder,
    })) {
      if (applied.has(hash)) continue;
      for (const statement of statements) {
        if (statement.trim()) await tx.execute(sql.raw(statement));
      }
      await tx.execute(
        sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (${hash}, ${folderMillis})`,
      );
    }
    return true;
  });

  if (!repairedLegacyJournal) await migrate(db, { migrationsFolder });
}
