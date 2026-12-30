import test from "node:test";
import assert from "node:assert/strict";
import {
  createEmailService,
  EmailServiceError,
} from "../src/services/email.service.js";

const validEnv = (overrides = {}) => ({
  SMTP_HOST: "smtp.example.test",
  SMTP_PORT: "587",
  SMTP_SECURE: "false",
  SMTP_USER: "sender@example.test",
  SMTP_PASS: "test-only-not-a-real-password",
  SMTP_FROM_NAME: "Test Sender",
  SMTP_FROM_EMAIL: "sender@example.test",
  ...overrides,
});

test("email service creation is lazy and does not require SMTP at application startup", () => {
  let transportCreations = 0;
  const service = createEmailService({
    env: {},
    createTransport: () => {
      transportCreations += 1;
    },
  });

  assert.ok(service);
  assert.equal(transportCreations, 0);
});

test("SMTP configuration is parsed and enforces validated STARTTLS", async () => {
  let options;
  const service = createEmailService({
    env: validEnv(),
    createTransport: (nextOptions) => {
      options = nextOptions;
      return { verify: async () => true };
    },
  });

  assert.equal(await service.verifyTransporter(), true);
  assert.equal(options.host, "smtp.example.test");
  assert.equal(options.port, 587);
  assert.equal(options.secure, false);
  assert.equal(options.requireTLS, true);
  assert.deepEqual(options.tls, {
    rejectUnauthorized: true,
    minVersion: "TLSv1.2",
  });
  assert.equal(options.connectionTimeout, 10_000);
  assert.equal(options.greetingTimeout, 10_000);
  assert.equal(options.socketTimeout, 20_000);
  assert.equal(options.logger, false);
  assert.equal(options.debug, false);
});

test("SMTP secure mode and numeric port are parsed strictly", async () => {
  let options;
  const service = createEmailService({
    env: validEnv({ SMTP_PORT: "465", SMTP_SECURE: "true" }),
    createTransport: (nextOptions) => {
      options = nextOptions;
      return { verify: async () => true };
    },
  });

  await service.verifyTransporter();
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.equal(options.requireTLS, false);
});

test("missing and malformed SMTP configuration fails without creating a transporter", async () => {
  for (const env of [
    validEnv({ SMTP_PASS: "" }),
    validEnv({ SMTP_PORT: "587.5" }),
    validEnv({ SMTP_SECURE: "sometimes" }),
  ]) {
    let transportCreations = 0;
    const service = createEmailService({
      env,
      createTransport: () => {
        transportCreations += 1;
      },
    });

    await assert.rejects(service.verifyTransporter(), (error) => {
      assert.ok(error instanceof EmailServiceError);
      assert.equal(error.code, "EMAIL_CONFIGURATION_INVALID");
      return true;
    });
    assert.equal(transportCreations, 0);
  }
});

test("email sending submits the configured sender and returns only a message ID", async () => {
  let message;
  const service = createEmailService({
    env: validEnv(),
    createTransport: () => ({
      sendMail: async (nextMessage) => {
        message = nextMessage;
        return {
          messageId: "test-message-id",
          accepted: [nextMessage.to],
          rejected: [],
        };
      },
    }),
  });

  assert.deepEqual(
    await service.sendEmail({
      to: "recipient@example.test",
      subject: "Test",
      text: "Body",
    }),
    { messageId: "test-message-id" },
  );
  assert.deepEqual(message.from, {
    name: "Test Sender",
    address: "sender@example.test",
  });
  assert.equal(message.to, "recipient@example.test");
});

test("SMTP response without acceptance of the requested recipient is a dispatch failure", async () => {
  const service = createEmailService({
    env: validEnv(),
    createTransport: () => ({
      sendMail: async () => ({
        messageId: "test-message-id",
        accepted: [],
        rejected: [],
      }),
    }),
  });

  await assert.rejects(
    service.sendEmail({
      to: "recipient@example.test",
      subject: "Test",
      text: "Body",
    }),
    (error) => {
      assert.equal(error.code, "EMAIL_SEND_FAILED");
      assert.equal(error.deliveryUncertain, false);
      return true;
    },
  );
});

test("SMTP failures are sanitized and do not retain raw provider errors", async () => {
  const providerError = new Error(
    "provider response contained test-only-not-a-real-password",
  );
  const service = createEmailService({
    env: validEnv(),
    createTransport: () => ({
      verify: async () => {
        throw providerError;
      },
      sendMail: async () => {
        throw providerError;
      },
    }),
  });

  await assert.rejects(service.verifyTransporter(), (error) => {
    assert.equal(error.code, "EMAIL_TRANSPORT_VERIFICATION_FAILED");
    assert.equal(error.message.includes(providerError.message), false);
    assert.equal(error.cause, undefined);
    return true;
  });
  await assert.rejects(
    service.sendEmail({
      to: "recipient@example.test",
      subject: "Test",
      text: "Body",
    }),
    (error) => {
      assert.equal(error.code, "EMAIL_SEND_FAILED");
      assert.equal(error.message.includes(providerError.message), false);
      assert.equal(error.cause, undefined);
      return true;
    },
  );
});
