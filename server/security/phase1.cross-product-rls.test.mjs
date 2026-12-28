import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../../migrations/20261227_phase1_sensitive_rls_hardening.sql", import.meta.url), "utf8");

describe("Phase 1 cross-product RLS hardening", () => {
  it("removes permissive policies from sensitive and financial records", () => {
    for (const policy of [
      "Allow payment operations",
      "Admins can manage user reports",
      "Admins can view all documents",
      "Admins can manage withdrawal requests",
      "Allow admin access to system errors",
      "Allow task submissions",
      "Allow telegram operations",
      "Allow activity logging",
      "Allow users to manage their own checkins",
    ]) assert.ok(migration.includes(policy), policy);
  });

  it("replaces admin-only policies with a real admin-role predicate", () => {
    assert.match(migration, /public\.has_role\(auth\.uid\(\), 'admin'::public\.app_role\)/);
    assert.match(migration, /Admins can manage all payments/);
    assert.match(migration, /Admins can manage verification documents/);
  });

  it("uses owner-scoped access for user records", () => {
    for (const table of ["chat_responses", "live_chat_sessions", "task_submissions", "video_jobs", "user_activity_logs", "user_checkins"]) {
      assert.ok(migration.includes("public." + table), table);
    }
    assert.match(migration, /user_id = auth\.uid\(\)/);
    assert.match(migration, /user_id = auth\.uid\(\)::text/);
  });

  it("restricts private verification objects to their owner or an admin", () => {
    assert.match(migration, /bucket_id = 'verification-documents'/);
    assert.match(migration, /storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/);
    assert.match(migration, /Admins can access verification documents/);
  });
});
