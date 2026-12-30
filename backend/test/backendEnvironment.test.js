import test from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  getPrivateBackendEnvironmentPath,
  isProductionEnvironment,
  loadBackendEnvironment,
  LocalBackendEnvironmentError,
  validateBackendConfiguration,
} from "../src/config/loadBackendEnvironment.js";

const createHome = () => {
  const home = mkdtempSync(join(tmpdir(), "atm-backend-env-"));
  const configRoot = join(home, ".config");
  const privateDirectory = join(configRoot, "atm-management");
  mkdirSync(configRoot, { mode: 0o700 });
  mkdirSync(privateDirectory, { mode: 0o700 });
  return { home, configRoot, privateDirectory };
};

const cleanHome = (home) => rmSync(home, { recursive: true, force: true });

test("private backend config loads before fallbacks without overriding process values", () => {
  const { home } = createHome();
  const privatePath = getPrivateBackendEnvironmentPath(home);
  const legacyPath = join(home, "legacy.env");
  writeFileSync(privatePath, "JWT_ACCESS_SECRET=private\nJWT_REFRESH_SECRET=refresh\n", {
    mode: 0o600,
  });
  writeFileSync(legacyPath, "LEGACY_ONLY=not-loaded\n");
  const env = {
    JWT_ACCESS_SECRET: "process",
  };

  try {
    assert.equal(
      loadBackendEnvironment({ env, home, legacyPath }),
      "private",
    );
    assert.equal(env.JWT_ACCESS_SECRET, "process");
    assert.equal(env.JWT_REFRESH_SECRET, "refresh");
    assert.equal(env.LEGACY_ONLY, undefined);
  } finally {
    cleanHome(home);
  }
});

test("legacy repository config is used only when private config is absent", () => {
  const home = mkdtempSync(join(tmpdir(), "atm-backend-env-"));
  const legacyPath = join(home, "legacy.env");
  writeFileSync(legacyPath, "LEGACY_VALUE=available\n");
  const env = {};

  try {
    assert.equal(
      loadBackendEnvironment({ env, home, legacyPath }),
      "legacy",
    );
    assert.equal(env.LEGACY_VALUE, "available");
  } finally {
    cleanHome(home);
  }
});

test("unsafe private config permissions fail closed", () => {
  const { home } = createHome();
  const privatePath = getPrivateBackendEnvironmentPath(home);
  writeFileSync(privatePath, "LOCAL_VALUE=ignored\n", { mode: 0o600 });
  chmodSync(privatePath, 0o644);

  try {
    assert.throws(
      () => loadBackendEnvironment({ env: {}, home, legacyPath: join(home, "legacy.env") }),
      LocalBackendEnvironmentError,
    );
  } finally {
    cleanHome(home);
  }
});

test("production environment never reads local or home configuration", () => {
  let localLoads = 0;
  assert.equal(isProductionEnvironment({ NODE_ENV: "production" }), true);
  assert.equal(isProductionEnvironment({ RENDER_SERVICE_ID: "service-id" }), true);
  assert.equal(
    loadBackendEnvironment({
      env: { NODE_ENV: "production" },
      home: "/unused",
      configure: () => {
        localLoads += 1;
        throw new Error("local config must not be loaded");
      },
      loadOtpEnvironment: () => {
        localLoads += 1;
      },
    }),
    "process",
  );
  assert.equal(localLoads, 0);
});

test("startup configuration validates JWT and explicit database targets", () => {
  assert.equal(
    validateBackendConfiguration({
      JWT_ACCESS_SECRET: "access",
      JWT_REFRESH_SECRET: "refresh",
      MONGODB_URL: "mongodb://localhost:27017/atm_test",
      MONGODB_EXPECTED_DATABASE: "atm_test",
    }),
    true,
  );
  assert.throws(
    () => validateBackendConfiguration({}),
    /JWT_ACCESS_SECRET, JWT_REFRESH_SECRET/,
  );
});
