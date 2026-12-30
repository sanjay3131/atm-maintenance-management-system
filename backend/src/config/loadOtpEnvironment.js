import dotenv from "dotenv";
import { homedir } from "node:os";
import { join } from "node:path";

export const getPrivateOtpEnvironmentPath = (home = homedir()) =>
  join(home, ".config", "atm-management", "otp.env");

export class LocalOtpEnvironmentError extends Error {
  constructor() {
    super("Unable to load the private OTP environment configuration.");
    this.name = "LocalOtpEnvironmentError";
    this.code = "LOCAL_OTP_ENVIRONMENT_LOAD_FAILED";
  }
}

export const loadPrivateOtpEnvironment = ({
  env = process.env,
  home = homedir(),
  configure = dotenv.config,
} = {}) => {
  if (env.OTP_HMAC_SECRET) return false;

  let result;
  try {
    result = configure({
      path: getPrivateOtpEnvironmentPath(home),
      override: false,
      processEnv: env,
      quiet: true,
    });
  } catch {
    throw new LocalOtpEnvironmentError();
  }

  if (result.error) {
    if (result.error.code === "ENOENT") return false;
    throw new LocalOtpEnvironmentError();
  }

  if (!env.OTP_HMAC_SECRET && result.parsed?.OTP_HMAC_SECRET) {
    env.OTP_HMAC_SECRET = result.parsed.OTP_HMAC_SECRET;
  }
  return Boolean(env.OTP_HMAC_SECRET);
};
