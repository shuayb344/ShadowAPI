import {
  MIGRATION_EXIT_CODES,
  runMigrationEntryPoint,
} from "./migrate.js";

// This module is the CLI entry and always runs when it is executed. It is kept
// separate from `migrate.ts` so no path comparison can skip the run and exit
// with code 0 without attempting a migration.
void runMigrationEntryPoint()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch(() => {
    // `runMigrationEntryPoint` does not reject, but the process must still fail
    // safely if that ever changes.
    process.exitCode = MIGRATION_EXIT_CODES.failure;
  });
