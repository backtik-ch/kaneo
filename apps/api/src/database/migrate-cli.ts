import { fileURLToPath } from "node:url";
import { getDatabase, getDatabasePool } from ".";
import { migrateDatabase } from "./migrate-database";

try {
  await migrateDatabase(
    getDatabase(),
    fileURLToPath(new URL("../../drizzle", import.meta.url)),
  );
} finally {
  await getDatabasePool().end();
}
