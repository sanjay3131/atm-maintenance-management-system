import nodemailer from "nodemailer";

const EMAIL_CONFIGURATION_INVALID = "EMAIL_CONFIGURATION_INVALID";
const EMAIL_TRANSPORT_UNAVAILABLE = "EMAIL_TRANSPORT_UNAVAILABLE";
const EMAIL_TRANSPORT_VERIFICATION_FAILED =
  "EMAIL_TRANSPORT_VERIFICATION_FAILED";
const EMAIL_SEND_FAILED = "EMAIL_SEND_FAILED";
const EMAIL_MESSAGE_INVALID = "EMAIL_MESSAGE_INVALID";

const SAFE_MESSAGES = {
  [EMAIL_CONFIGURATION_INVALID]:
    "Email service configuration is incomplete or invalid.",
  [EMAIL_TRANSPORT_UNAVAILABLE]: "Email service is unavailable.",
  [EMAIL_TRANSPORT_VERIFICATION_FAILED]:
    "Email service verification failed.",
  [EMAIL_SEND_FAILED]: "Email delivery failed.",
  [EMAIL_MESSAGE_INVALID]: "Email message is invalid.",
};

export class EmailServiceError extends Error {
  constructor(code, { deliveryUncertain = false } = {}) {
    super(SAFE_MESSAGES[code] ?? "Email service failed.");
    this.name = "EmailServiceError";
    this.code = code;
    this.deliveryUncertain = deliveryUncertain;
  }
}

const requiredValue = (env, name) => {
  const value = env[name]?.trim();
  if (!value) throw new EmailServiceError(EMAIL_CONFIGURATION_INVALID);
  return value;
};

const parsePort = (value) => {
  if (!/^\d+$/.test(value)) {
    throw new EmailServiceError(EMAIL_CONFIGURATION_INVALID);
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EmailServiceError(EMAIL_CONFIGURATION_INVALID);
  }
  return port;
};

const parseSecure = (value) => {
  if (value === "true") return true;
  if (value === "false") return false;
  throw new EmailServiceError(EMAIL_CONFIGURATION_INVALID);
};

const parseSmtpConfiguration = (env) => {
  const host = requiredValue(env, "SMTP_HOST");
  const port = parsePort(requiredValue(env, "SMTP_PORT"));
  const secure = parseSecure(requiredValue(env, "SMTP_SECURE"));
  const user = requiredValue(env, "SMTP_USER");
  const password = requiredValue(env, "SMTP_PASS");
  const fromName = requiredValue(env, "SMTP_FROM_NAME");
  const fromEmail = requiredValue(env, "SMTP_FROM_EMAIL");

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromEmail)) {
    throw new EmailServiceError(EMAIL_CONFIGURATION_INVALID);
  }

  return {
    host,
    port,
    secure,
    auth: { user, pass: password },
    from: { name: fromName, address: fromEmail },
  };
};

const isEmailAddress = (value) =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const createEmailService = ({
  env = process.env,
  createTransport = nodemailer.createTransport,
} = {}) => {
  let transporter;
  let sender;

  const getTransporter = () => {
    if (transporter) return transporter;

    const config = parseSmtpConfiguration(env);
    const options = {
      ...config,
      requireTLS: !config.secure,
      tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      logger: false,
      debug: false,
    };

    try {
      transporter = createTransport(options);
      sender = config.from;
      return transporter;
    } catch {
      throw new EmailServiceError(EMAIL_TRANSPORT_UNAVAILABLE);
    }
  };

  return {
    async verifyTransporter() {
      try {
        await getTransporter().verify();
        return true;
      } catch (error) {
        if (error instanceof EmailServiceError) throw error;
        throw new EmailServiceError(EMAIL_TRANSPORT_VERIFICATION_FAILED);
      }
    },

    async sendEmail({ to, subject, text, html }) {
      if (
        !isEmailAddress(to) ||
        typeof subject !== "string" ||
        !subject.trim() ||
        (typeof text !== "string" && typeof html !== "string")
      ) {
        throw new EmailServiceError(EMAIL_MESSAGE_INVALID);
      }

      try {
        const info = await getTransporter().sendMail({
          from: sender,
          to,
          subject,
          ...(typeof text === "string" ? { text } : {}),
          ...(typeof html === "string" ? { html } : {}),
        });
        const acceptedRecipient = info.accepted?.some((recipient) => {
          const address =
            typeof recipient === "string" ? recipient : recipient?.address;
          return (
            typeof address === "string" &&
            address.toLowerCase() === to.toLowerCase()
          );
        });
        if (info.rejected?.length || !acceptedRecipient) {
          throw new EmailServiceError(EMAIL_SEND_FAILED);
        }
        return { messageId: info.messageId ?? null };
      } catch (error) {
        if (error instanceof EmailServiceError) throw error;
        throw new EmailServiceError(EMAIL_SEND_FAILED, {
          deliveryUncertain: !Number.isInteger(error?.responseCode),
        });
      }
    },
  };
};

const emailService = createEmailService();

export const verifyEmailTransport = () => emailService.verifyTransporter();
export const sendEmail = (message) => emailService.sendEmail(message);
