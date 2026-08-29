import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20260829170000_add_metadata_only_attendance_service_review.sql",
    import.meta.url
  ),
  "utf8"
);

test("metadata review migration never deletes time allocation rows", () => {
  assert.doesNotMatch(
    migration,
    /delete\s+from\s+public\.(attendance_service_hours|unassigned_service_hours)/i
  );
});

test("metadata review update cannot modify service time or duration columns", () => {
  const serviceUpdate = migration.match(
    /update\s+public\.attendance_service_hours\s+set([\s\S]*?)where\s+id\s*=\s*service_id/i
  );

  assert.ok(serviceUpdate, "Expected a scoped service metadata update.");
  assert.doesNotMatch(serviceUpdate[1], /\bstart_at\s*=/i);
  assert.doesNotMatch(serviceUpdate[1], /\bend_at\s*=/i);
  assert.doesNotMatch(serviceUpdate[1], /\bhours\s*=/i);
});

test("metadata review does not update unassigned rows", () => {
  assert.doesNotMatch(
    migration,
    /update\s+public\.unassigned_service_hours/i
  );
});
