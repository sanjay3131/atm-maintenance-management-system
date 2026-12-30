export class OtpHmacConfigurationError extends Error {
  constructor() {
    super("OTP HMAC secret is missing or invalid.");
    this.name = "OtpHmacConfigurationError";
    this.code = "OTP_HMAC_SECRET_INVALID";
  }
}

export const getOtpHmacKey = (env = process.env) => {
  const secret = env.OTP_HMAC_SECRET;
  if (
    typeof secret !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(secret)
  ) {
    throw new OtpHmacConfigurationError();
  }

  const key = Buffer.from(secret, "base64url");
  if (key.byteLength < 32 || key.toString("base64url") !== secret) {
    throw new OtpHmacConfigurationError();
  }

  return key;
};
