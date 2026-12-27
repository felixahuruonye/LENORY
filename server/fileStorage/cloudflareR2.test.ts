import { test } from "node:test";
import assert from "node:assert/strict";
import { createCloudflareR2Provider, readR2Config } from "./providers/cloudflareR2";
import { FileStorageError } from "./types";
import { resolveStorageProviderId, resetFileStorageProviderCache } from "./index";

const ENV_KEYS = [
  "CLOUDFLARE_ACCOUNT_ID",
  "R2_ACCESS_KEY_ID",
  "R2_SECRET_ACCESS_KEY",
  "R2_BUCKET_NAME",
  "R2_ENDPOINT",
  "R2_PUBLIC_BASE_URL",
  "R2_SIGNED_URL_TTL_SECONDS",
  "FILE_STORAGE_PROVIDER",
] as const;

function withR2Env(overrides: Record<string, string | undefined>, run: () => void) {
  const previous = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  Object.assign(process.env, overrides);
  try { run(); } finally {
    for (const key of ENV_KEYS) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

const configured = {
  CLOUDFLARE_ACCOUNT_ID: "account-123",
  R2_ACCESS_KEY_ID: "access-key",
  R2_SECRET_ACCESS_KEY: "secret-key",
  R2_BUCKET_NAME: "lenory-private",
};

test("R2 config remains disabled until all server credentials are present", () => {
  withR2Env({ CLOUDFLARE_ACCOUNT_ID: "account-123" }, () => {
    assert.equal(readR2Config(), null);
  });
});

test("R2 config accepts HTTPS public domain and clamps signed URL TTL", () => {
  withR2Env({
    ...configured,
    R2_PUBLIC_BASE_URL: "https://files.example.com/",
    R2_SIGNED_URL_TTL_SECONDS: "999999",
  }, () => {
    const config = readR2Config();
    assert.ok(config);
    assert.equal(config.publicBaseUrl, "https://files.example.com");
    assert.equal(config.signedUrlTtlSeconds, 604800);
  });
});

test("R2 config rejects non-HTTPS public domains", () => {
  withR2Env({ ...configured, R2_PUBLIC_BASE_URL: "http://files.example.com" }, () => {
    assert.equal(readR2Config(), null);
  });
});

test("unconfigured R2 provider fails closed instead of pretending an upload worked", async () => {
  const provider = createCloudflareR2Provider(null);
  await assert.rejects(
    provider.upload({
      buffer: new Uint8Array([1, 2, 3]),
      contentType: "image/jpeg",
      originalName: "board.jpg",
      ownerUserId: "user-1",
      namespace: "folder-1",
    }),
    (error: unknown) => error instanceof FileStorageError && error.code === "NOT_CONFIGURED",
  );
});


test("automatic provider selection activates R2 only after complete configuration", () => {
  withR2Env({ ...configured, R2_PUBLIC_BASE_URL: "https://files.example.com" }, () => {
    assert.equal(resolveStorageProviderId(), "r2");
  });
  withR2Env({ ...configured }, () => {
    assert.equal(resolveStorageProviderId(), "supabase");
  });
  withR2Env({ ...configured, R2_PUBLIC_BASE_URL: "https://files.example.com", FILE_STORAGE_PROVIDER: "supabase" }, () => {
    assert.equal(resolveStorageProviderId(), "supabase");
  });
  withR2Env({ ...configured, R2_PUBLIC_BASE_URL: "https://files.example.com", FILE_STORAGE_PROVIDER: "r2" }, () => {
    assert.equal(resolveStorageProviderId(), "r2");
  });
  resetFileStorageProviderCache();
});
