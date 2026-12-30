import test from "node:test";
import assert from "node:assert/strict";
import {
  getOtpHmacKey,
  OtpHmacConfigurationError,
} from "../src/config/otpSecurity.js";
import {
  getPrivateOtpEnvironmentPath,
  loadPrivateOtpEnvironment,
} from "../src/config/loadOtpEnvironment.js";

test("OTP HMAC configuration accepts at least 32 decoded random bytes", () => {
  const configuredKey = Buffer.alloc(32, 7).toString("base64url");
  assert.equal(
    getOtpHmacKey({ OTP_HMAC_SECRET: configuredKey }).byteLength,
    32,
  );
});

test("OTP HMAC configuration rejects missing, short, and malformed secrets", () => {
  for (const secret of [undefined, "", Buffer.alloc(31, 7).toString("base64url"), "not base64"]) {
    assert.throws(
      () => getOtpHmacKey({ OTP_HMAC_SECRET: secret }),
      OtpHmacConfigurationError,
    );
  }
});

test("private OTP environment path follows the supplied home directory", () => {
  assert.equal(
    getPrivateOtpEnvironmentPath("/home/test-user"),
    "/home/test-user/.config/atm-management/otp.env",
  );
});

test("private OTP environment is loaded when no environment value exists", () => {
  const secret = Buffer.alloc(32, 9).toString("base64url");
  const env = {};
  let options;
  const loaded = loadPrivateOtpEnvironment({
    env,
    home: "/home/test-user",
    configure: (nextOptions) => {
      options = nextOptions;
      return { parsed: { OTP_HMAC_SECRET: secret } };
    },
  });

  assert.equal(loaded, true);
  assert.equal(getOtpHmacKey(env).byteLength, 32);
  assert.equal(options.path, "/home/test-user/.config/atm-management/otp.env");
  assert.equal(options.override, false);
  assert.equal(options.processEnv, env);
});

test("the configured private OTP file loads and validates without exposing its value", () => {
  const env = {};
  assert.equal(loadPrivateOtpEnvironment({ env }), true);
  assert.equal(getOtpHmacKey(env).byteLength, 32);
});

test("valid environment-provided OTP secret is never overridden or reloaded", () => {
  const secret = Buffer.alloc(32, 11).toString("base64url");
  const env = { OTP_HMAC_SECRET: secret };
  let loadCalls = 0;

  const loaded = loadPrivateOtpEnvironment({
    env,
    configure: () => {
      loadCalls += 1;
      return { parsed: { OTP_HMAC_SECRET: "different-secret" } };
    },
  });

  assert.equal(loaded, false);
  assert.equal(loadCalls, 0);
  assert.equal(getOtpHmacKey(env).byteLength, 32);
});

test("missing private OTP environment file does not prevent normal startup", () => {
  const loaded = loadPrivateOtpEnvironment({
    env: {},
    configure: () => ({ error: Object.assign(new Error(), { code: "ENOENT" }) }),
  });
  assert.equal(loaded, false);
});
