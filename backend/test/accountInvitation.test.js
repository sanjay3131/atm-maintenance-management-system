import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Employee from "../src/modules/employees/employee.model.js";
import AccountSecurityAudit from "../src/modules/users/accountSecurityAudit.model.js";
import PendingAccount from "../src/modules/users/pendingAccount.model.js";
import User from "../src/modules/users/user.model.js";
import authRoutes from "../src/modules/auth/auth.routes.js";
import userRoutes from "../src/modules/users/user.routes.js";
import {
  accountActivatedEmail,
  accountSetupInvitationEmail,
  accountVerificationOtpEmail,
} from "../src/modules/users/accountInvitation.emailTemplates.js";
import {
  createInvitationSchema,
  verifyInvitationOtpSchema,
} from "../src/modules/users/accountInvitation.validate.js";
import {
  assertCanInvite,
  completeAccountSetup,
  createAccountInvitation,
  createOtpDigest,
  getAccountInvitationConfig,
  hashInvitationToken,
  requestAccountVerificationOtp,
  resendAccountInvitation,
  safeDigestEqual,
  verifyAccountInvitationOtp,
} from "../src/modules/users/accountInvitation.service.js";
import { verifyAccessToken } from "../src/middlewares/auth.middleware.js";

const inviterId = "64b000000000000000000001";
const invitationId = "64b000000000000000000002";
const userId = "64b000000000000000000003";
const testOtpKey = Buffer.alloc(32, 7).toString("base64url");
const baseEmployeeDetails = {
  designation: "ATM Technician",
  department: "Field Service",
  joiningDate: "2026-01-15",
  effectiveExitDate: null,
  employmentType: "full-time",
  districtIds: [],
  assignedAtmIds: [],
  regionIds: [],
};

const withOverrides = async (overrides, callback) => {
  const originals = overrides.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    await callback();
  } finally {
    for (const [target, key, value] of originals.reverse()) {
      target[key] = value;
    }
  }
};

const query = (value) => ({
  select() {
    return this;
  },
  session() {
    return this;
  },
  sort() {
    return this;
  },
  lean() {
    return Promise.resolve(value);
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const mockSession = async () => ({
  async withTransaction(operation) {
    return operation(this);
  },
  async endSession() {},
});

const employeeInvitationBody = () => ({
  role: "employee",
  user: {
    firstName: "Asha",
    lastName: "Kumar",
    email: "asha@example.test",
    phoneNumber: "5550101000",
  },
  employee: baseEmployeeDetails,
});

test("invitation authorization permits only the approved creator-role combinations", () => {
  assert.doesNotThrow(() =>
    assertCanInvite(
      { _id: inviterId, userType: "superAdmin", status: "active" },
      "admin",
    ),
  );
  assert.doesNotThrow(() =>
    assertCanInvite(
      { _id: inviterId, userType: "superAdmin", status: "active" },
      "employee",
    ),
  );
  assert.doesNotThrow(() =>
    assertCanInvite(
      { _id: inviterId, userType: "admin", status: "active" },
      "employee",
    ),
  );
  assert.throws(
    () =>
      assertCanInvite(
        {
          _id: inviterId,
          userType: "admin",
          actorRole: "superAdmin",
          status: "active",
        },
        "admin",
      ),
    { statusCode: 403 },
  );
  assert.throws(
    () =>
      assertCanInvite(
        { _id: inviterId, userType: "employee", status: "active" },
        "employee",
      ),
    { statusCode: 403 },
  );
});

test("invitation validation requires employment details and rejects creator passwords", () => {
  assert.equal(createInvitationSchema.safeParse(employeeInvitationBody()).success, true);
  assert.equal(
    createInvitationSchema.safeParse({
      ...employeeInvitationBody(),
      user: {
        ...employeeInvitationBody().user,
        password: "creator-entered-password",
      },
    }).success,
    false,
  );
  assert.equal(
    createInvitationSchema.safeParse({
      ...employeeInvitationBody(),
      employee: undefined,
    }).success,
    false,
  );
});

test("trusted setup URL and invitation lifetime are strictly configured", () => {
  assert.deepEqual(
    getAccountInvitationConfig({
      ACCOUNT_SETUP_URL: "https://portal.example.test",
      ACCOUNT_INVITATION_TTL_HOURS: "48",
      NODE_ENV: "production",
    }),
    {
      frontendOrigin: "https://portal.example.test",
      invitationTtlMs: 48 * 60 * 60 * 1000,
    },
  );
  assert.deepEqual(
    getAccountInvitationConfig({
      ACCOUNT_SETUP_URL: "http://localhost:5173/account-setup",
      NODE_ENV: "development",
    }),
    {
      frontendOrigin: "http://localhost:5173",
      invitationTtlMs: 24 * 60 * 60 * 1000,
    },
  );
  for (const env of [
    { ACCOUNT_SETUP_URL: "https://portal.example.test?next=evil" },
    { ACCOUNT_SETUP_URL: "http://portal.example.test", NODE_ENV: "production" },
    {
      ACCOUNT_SETUP_URL: "https://portal.example.test",
      ACCOUNT_INVITATION_TTL_HOURS: "0",
    },
    {
      ACCOUNT_SETUP_URL: "https://portal.example.test",
      ACCOUNT_INVITATION_TTL_HOURS: "1.5",
    },
  ]) {
    assert.throws(() => getAccountInvitationConfig(env), {
      statusCode: 503,
    });
  }
});

test("invitation and OTP digests are bound to their recipient and challenge", () => {
  const base = {
    invitationId,
    email: "asha@example.test",
    challengeId: "challenge-a",
    code: "012345",
    key: Buffer.from(testOtpKey, "base64url"),
  };
  const digest = createOtpDigest(base);
  assert.equal(safeDigestEqual(digest, digest), true);
  assert.equal(safeDigestEqual(digest, createOtpDigest({ ...base, code: "999999" })), false);
  assert.equal(
    safeDigestEqual(
      digest,
      createOtpDigest({ ...base, email: "other@example.test" }),
    ),
    false,
  );
  assert.equal(
    safeDigestEqual(
      digest,
      createOtpDigest({ ...base, challengeId: "challenge-b" }),
    ),
    false,
  );
  assert.equal(
    safeDigestEqual(digest, createOtpDigest({ ...base, purpose: "password-reset" })),
    false,
  );
  assert.equal(hashInvitationToken("token-a").length, 64);
  assert.equal(hashInvitationToken("token-a") === hashInvitationToken("token-b"), false);
});

test("OTP endpoints fail closed when the dedicated HMAC secret is missing or invalid", async () => {
  const previousKey = process.env.OTP_HMAC_SECRET;
  for (const invalidKey of ["", "not-base64url", Buffer.alloc(8, 1).toString("base64url")]) {
    process.env.OTP_HMAC_SECRET = invalidKey;
    await assert.rejects(
      requestAccountVerificationOtp("A".repeat(43)),
      (error) =>
        error.statusCode === 503 &&
        error.message === "Account verification is temporarily unavailable",
    );
  }
  if (previousKey === undefined) delete process.env.OTP_HMAC_SECRET;
  else process.env.OTP_HMAC_SECRET = previousKey;
});

test("account email templates include text alternatives, expiry and anti-sharing guidance", () => {
  const invitation = accountSetupInvitationEmail({
    firstName: "<Asha>",
    role: "employee",
    setupUrl: "https://portal.example.test/account-setup#opaque",
    expiresAt: new Date("2026-01-01T12:00:00Z"),
  });
  const otp = accountVerificationOtpEmail({
    firstName: "Asha",
    code: "012345",
  });
  const activated = accountActivatedEmail({
    firstName: "Asha",
    loginUrl: "https://portal.example.test/login",
  });

  for (const email of [invitation, otp, activated]) {
    assert.ok(email.text.length > 0);
    assert.ok(email.html.includes("ATM MANAGEMENT SYSTEM"));
  }
  assert.match(invitation.text, /expires at/);
  assert.match(invitation.html, /&lt;Asha&gt;/);
  assert.match(otp.text, /expires in 5 minutes/);
  assert.match(otp.text, /Do not share/);
  assert.match(otp.html, /012345/);
  assert.match(activated.text, /ready to use/);
});

test("creator endpoints authenticate and public setup endpoints are rate limited", () => {
  const createRoute = userRoutes.stack.find(
    (layer) => layer.route?.path === "/invitations" && layer.route.methods.post,
  )?.route;
  assert.ok(createRoute);
  assert.equal(createRoute.stack[0].handle, verifyAccessToken);
  assert.equal(createRoute.stack.length, 6);
  const authRoute = authRoutes.stack.find(
    (layer) =>
      layer.route?.path === "/invitations/otp/verify" &&
      layer.route.methods.post,
  )?.route;
  assert.ok(authRoute);
  assert.equal(authRoute.stack.length, 3);
  assert.equal(verifyInvitationOtpSchema.safeParse({
    token: "A".repeat(43),
    code: "123456",
  }).success, true);
});

test("successful OTP verification consumes the challenge and returns one setup authorization", async () => {
  const previousKey = process.env.OTP_HMAC_SECRET;
  process.env.OTP_HMAC_SECRET = testOtpKey;
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    role: "employee",
    state: "pending",
    isOpen: true,
    invitationExpiresAt: new Date(Date.now() + 60_000),
    otpExpiresAt: new Date(Date.now() + 60_000),
    otpPurpose: "account-setup",
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
    otpChallengeId: "challenge-a",
    otpHash: createOtpDigest({
      invitationId,
      email: "asha@example.test",
      challengeId: "challenge-a",
      code: "012345",
      key: Buffer.from(testOtpKey, "base64url"),
    }),
  };
  const auditEvents = [];
  let updated = false;
  try {
    await withOverrides(
      [
        [mongoose, "startSession", mockSession],
        [
          PendingAccount,
          "findOne",
          () => query(invitation.state === "pending" ? invitation : null),
        ],
        [
          PendingAccount,
          "findOneAndUpdate",
          async (filter, update) => {
            assert.equal(filter.otpFailedAttempts.$lt, 5);
            assert.equal(filter.cumulativeOtpFailedAttempts.$lt, 10);
            if (
              invitation.state !== "pending" ||
              filter.otpHash !== invitation.otpHash
            ) {
              return null;
            }
            Object.assign(invitation, update.$set);
            for (const field of Object.keys(update.$unset)) {
              delete invitation[field];
            }
            updated = true;
            return invitation;
          },
        ],
        [
          AccountSecurityAudit,
          "create",
          async (events) => {
            auditEvents.push(...events);
          },
        ],
      ],
      async () => {
        const result = await verifyAccountInvitationOtp(
          "A".repeat(43),
          "012345",
        );
        assert.match(result.authorization, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(invitation.state, "verified");
        assert.equal(invitation.otpHash, undefined);
        assert.notEqual(
          invitation.passwordSetupAuthorizationHash,
          result.authorization,
        );
        await assert.rejects(
          verifyAccountInvitationOtp("A".repeat(43), "012345"),
          { statusCode: 400 },
        );
      },
    );
  } finally {
    if (previousKey === undefined) delete process.env.OTP_HMAC_SECRET;
    else process.env.OTP_HMAC_SECRET = previousKey;
  }
  assert.equal(updated, true);
  assert.equal(auditEvents.length, 1);
  assert.equal(JSON.stringify(auditEvents).includes("012345"), false);
});

test("invalid OTP attempts are atomically bounded and audited without the code", async () => {
  const previousKey = process.env.OTP_HMAC_SECRET;
  process.env.OTP_HMAC_SECRET = testOtpKey;
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    role: "employee",
    state: "pending",
    isOpen: true,
    invitationExpiresAt: new Date(Date.now() + 60_000),
    otpExpiresAt: new Date(Date.now() + 60_000),
    otpPurpose: "account-setup",
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
    otpChallengeId: "challenge-a",
    otpHash: createOtpDigest({
      invitationId,
      email: "asha@example.test",
      challengeId: "challenge-a",
      code: "012345",
      key: Buffer.from(testOtpKey, "base64url"),
    }),
  };
  const auditEvents = [];
  let queryFilter;
  const recordAttempts = async () => {
    await assert.rejects(
      verifyAccountInvitationOtp("A".repeat(43), "999999"),
      { statusCode: 400 },
    );
  };
  try {
    await withOverrides(
      [
        [mongoose, "startSession", mockSession],
        [
          PendingAccount,
          "findOne",
          (filter) => {
            queryFilter = filter;
            return query(
              invitation.otpFailedAttempts < filter.otpFailedAttempts.$lt
                ? invitation
                : null,
            );
          },
        ],
        [
          PendingAccount,
          "findOneAndUpdate",
          async (_filter, update) => {
            invitation.otpFailedAttempts += update.$inc.otpFailedAttempts;
            invitation.cumulativeOtpFailedAttempts +=
              update.$inc.cumulativeOtpFailedAttempts;
            return invitation;
          },
        ],
        [
          AccountSecurityAudit,
          "create",
          async (events) => {
            auditEvents.push(...events);
          },
        ],
      ],
      async () => {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          await recordAttempts();
        }
        await recordAttempts();
      },
    );
  } finally {
    if (previousKey === undefined) delete process.env.OTP_HMAC_SECRET;
    else process.env.OTP_HMAC_SECRET = previousKey;
  }
  assert.ok(queryFilter.otpExpiresAt.$gt instanceof Date);
  assert.ok(queryFilter.invitationExpiresAt.$gt instanceof Date);
  assert.equal(invitation.otpFailedAttempts, 5);
  assert.equal(invitation.cumulativeOtpFailedAttempts, 5);
  assert.equal(JSON.stringify(auditEvents).includes("999999"), false);
});

test("OTP requests enforce resend cooldown and send only through the injected mailer", async () => {
  const previousKey = process.env.OTP_HMAC_SECRET;
  process.env.OTP_HMAC_SECRET = testOtpKey;
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    role: "employee",
    accountDetails: { firstName: "Asha" },
    state: "pending",
    isOpen: true,
    invitationExpiresAt: new Date(Date.now() + 60_000),
    cumulativeOtpFailedAttempts: 0,
    otpSendCount: 0,
    otpResendAvailableAt: null,
  };
  let sendCount = 0;
  let email;
  const mockFindOne = (filter) => {
    const allowed =
      invitation.isOpen &&
      invitation.invitationExpiresAt > new Date() &&
      invitation.otpSendCount < 6 &&
      (!invitation.otpResendAvailableAt ||
        invitation.otpResendAvailableAt <= new Date()) &&
      (filter.$and?.length === 2);
    return query(allowed ? invitation : null);
  };
  try {
    await withOverrides(
      [
        [PendingAccount, "findOne", mockFindOne],
        [
          PendingAccount,
          "findOneAndUpdate",
          async (_filter, update) => {
            Object.assign(invitation, update.$set);
            invitation.otpSendCount += update.$inc.otpSendCount;
            invitation.otpFailedAttempts = update.$set.otpFailedAttempts;
            return invitation;
          },
        ],
        [
          PendingAccount,
          "updateOne",
          async (_filter, update) => {
            Object.assign(invitation, update.$set);
            return { modifiedCount: 1 };
          },
        ],
        [AccountSecurityAudit, "create", async () => {}],
      ],
      async () => {
        const mailer = async (message) => {
          sendCount += 1;
          email = message;
        };
        assert.deepEqual(
          await requestAccountVerificationOtp("A".repeat(43), {
            emailSender: mailer,
          }),
          { accepted: true },
        );
        const firstChallenge = invitation.otpChallengeId;
        const firstOtpHash = invitation.otpHash;
        assert.match(email.text.match(/\b\d{6}\b/)?.[0] ?? "", /^\d{6}$/);
        assert.equal(invitation.otpSendCount, 1);
        assert.equal(invitation.emailDeliveryState, "sent");

        await requestAccountVerificationOtp("A".repeat(43), {
          emailSender: mailer,
        });
        assert.equal(sendCount, 1);
        assert.equal(invitation.otpChallengeId, firstChallenge);

        invitation.otpResendAvailableAt = new Date(Date.now() - 1);
        await requestAccountVerificationOtp("A".repeat(43), {
          emailSender: mailer,
        });
        assert.equal(sendCount, 2);
        assert.notEqual(invitation.otpChallengeId, firstChallenge);
        assert.notEqual(invitation.otpHash, firstOtpHash);
        assert.equal(invitation.otpSendCount, 2);

        invitation.otpResendAvailableAt = new Date(Date.now() - 1);
        invitation.otpSendCount = 6;
        await requestAccountVerificationOtp("A".repeat(43), {
          emailSender: mailer,
        });
        assert.equal(sendCount, 2);
      },
    );
  } finally {
    if (previousKey === undefined) delete process.env.OTP_HMAC_SECRET;
    else process.env.OTP_HMAC_SECRET = previousKey;
  }
});

test("failed confirmation email does not block account activation or login", async () => {
  const previousSetupUrl = process.env.ACCOUNT_SETUP_URL;
  process.env.ACCOUNT_SETUP_URL = "https://portal.example.test";
  const invitation = {
    _id: invitationId,
    email: "admin@example.test",
    phoneNumber: "5550101001",
    role: "admin",
    state: "verified",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationHash: hashInvitationToken("setup-authorization"),
    passwordSetupAuthorizationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationConsumedAt: null,
    accountDetails: { firstName: "Admin", lastName: "Test" },
    emailDeliveryState: "pending",
    async save() {},
  };
  const inviter = {
    _id: inviterId,
    status: "active",
    userType: "superAdmin",
  };
  let user;
  let transactionCommitted = false;
  const auditEvents = [];
  try {
    await withOverrides(
      [
        [
          mongoose,
          "startSession",
          async () => ({
            async withTransaction(operation) {
              const result = await operation(this);
              transactionCommitted = true;
              return result;
            },
            async endSession() {},
          }),
        ],
        [PendingAccount, "findOne", () => query(invitation)],
        [PendingAccount, "updateOne", async (_filter, update) => {
          Object.assign(invitation, update.$set);
          return { matchedCount: 1, modifiedCount: 1 };
        }],
        [User, "findById", () => query(inviter)],
        [User, "findOne", () => query(null)],
        [
          User,
          "create",
          async ([document]) => {
            user = {
              ...document,
              _id: userId,
              async save() {},
            };
            return [user];
          },
        ],
        [
          AccountSecurityAudit,
          "create",
          async (events) => {
            auditEvents.push(...events);
          },
        ],
      ],
      async () => {
        const account = await completeAccountSetup({
            authorization: "setup-authorization",
            password: "recipient-chosen-password",
            emailSender: async () => {
              assert.equal(transactionCommitted, true);
              assert.equal(user.status, "active");
              throw new Error("SMTP_PASS sensitive test data");
            },
          });
        assert.deepEqual(account, {
          id: userId,
          email: "admin@example.test",
          userType: "admin",
          status: "active",
        });
      },
    );
  } finally {
    if (previousSetupUrl === undefined) delete process.env.ACCOUNT_SETUP_URL;
    else process.env.ACCOUNT_SETUP_URL = previousSetupUrl;
  }
  assert.equal(user.emailVerified, true);
  assert.notEqual(user.password, "recipient-chosen-password");
  assert.equal(user.status, "active");
  assert.equal(invitation.state, "completed");
  assert.equal(invitation.isOpen, false);
  assert.equal(invitation.passwordSetupAuthorizationHash, null);
  assert.equal(invitation.emailDeliveryState, "failed");
  assert.ok(auditEvents.some((event) => event.eventType === "account_activated"));
  assert.ok(
    auditEvents.some(
      (event) => event.eventType === "account_confirmation_email_failed",
    ),
  );
  assert.ok(
    auditEvents.every(
      (event) =>
        !JSON.stringify(event).includes("recipient-chosen-password") &&
        !JSON.stringify(event).includes("setup-authorization"),
    ),
  );
});

test("failed invitation email leaves only a pending record and never creates a User", async () => {
  const previousSetupUrl = process.env.ACCOUNT_SETUP_URL;
  const previousOtpKey = process.env.OTP_HMAC_SECRET;
  process.env.ACCOUNT_SETUP_URL = "https://portal.example.test";
  process.env.OTP_HMAC_SECRET = testOtpKey;
  let invitation;
  let userCreationAttempted = false;
  let emailAttempts = 0;
  const auditEvents = [];
  try {
    await withOverrides(
      [
        [mongoose, "startSession", mockSession],
        [User, "findOne", () => query(null)],
        [User, "create", async () => {
          userCreationAttempted = true;
          throw new Error("User creation must wait for setup completion");
        }],
        [PendingAccount, "updateMany", async () => ({ modifiedCount: 0 })],
        [
          PendingAccount,
          "create",
          async ([document], options) => {
            assert.ok(options.session);
            invitation = { ...document, _id: invitationId };
            return [invitation];
          },
        ],
        [PendingAccount, "updateOne", async (_filter, update) => {
          Object.assign(invitation, update.$set);
          return { modifiedCount: 1 };
        }],
        [AccountSecurityAudit, "create", async (events) => {
          auditEvents.push(...events);
        }],
      ],
      async () => {
        await assert.rejects(
          createAccountInvitation({
            actor: {
              _id: inviterId,
              userType: "superAdmin",
              status: "active",
            },
            body: {
              role: "admin",
              user: {
                firstName: "Admin",
                lastName: "Test",
                email: "admin@example.test",
                phoneNumber: "5550101001",
              },
            },
            emailSender: async () => {
              emailAttempts += 1;
              throw new Error("SMTP_PASS sensitive test data");
            },
          }),
          (error) =>
            error.statusCode === 503 &&
            !error.message.includes("SMTP_PASS"),
        );
      },
    );
  } finally {
    if (previousSetupUrl === undefined) delete process.env.ACCOUNT_SETUP_URL;
    else process.env.ACCOUNT_SETUP_URL = previousSetupUrl;
    if (previousOtpKey === undefined) delete process.env.OTP_HMAC_SECRET;
    else process.env.OTP_HMAC_SECRET = previousOtpKey;
  }
  assert.equal(emailAttempts, 1);
  assert.equal(userCreationAttempted, false);
  assert.equal(invitation.state, "pending");
  assert.equal(invitation.emailDeliveryState, "failed");
  assert.equal(Object.hasOwn(invitation, "password"), false);
  assert.ok(auditEvents.some((event) => event.eventType === "invitation_created"));
  assert.ok(auditEvents.some((event) => event.eventType === "invitation_email_failed"));
});

test("Employee setup creates active User and profile atomically before confirmation email", async () => {
  const previousSetupUrl = process.env.ACCOUNT_SETUP_URL;
  process.env.ACCOUNT_SETUP_URL = "https://portal.example.test";
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    phoneNumber: "5550101000",
    role: "employee",
    state: "verified",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationHash: hashInvitationToken("employee-setup"),
    passwordSetupAuthorizationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationConsumedAt: null,
    accountDetails: { firstName: "Asha", lastName: "Kumar" },
    employeeDetails: baseEmployeeDetails,
    async save({ session }) {
      assert.ok(session);
    },
  };
  const inviter = {
    _id: inviterId,
    status: "active",
    userType: "admin",
  };
  const sessions = [];
  let transactionCommitted = false;
  const auditEvents = [];
  let user;
  let employee;
  try {
    await withOverrides(
      [
        [
          mongoose,
          "startSession",
          async () => {
            const session = {
              async withTransaction(operation) {
                const result = await operation(this);
                transactionCommitted = true;
                return result;
              },
              async endSession() {},
            };
            sessions.push(session);
            return session;
          },
        ],
        [PendingAccount, "findOne", () => query(invitation)],
        [User, "findById", (id) => query(String(id) === inviterId ? inviter : user)],
        [User, "findOne", () => query(null)],
        [
          User,
          "create",
          async ([document], options) => {
            assert.ok(options.session);
            user = {
              ...document,
              _id: userId,
              async save({ session }) {
                assert.ok(session);
              },
            };
            return [user];
          },
        ],
        [Employee, "findOne", () => query(null)],
        [
          Employee,
          "create",
          async ([document], options) => {
            assert.ok(options.session);
            employee = {
              ...document,
              _id: "64b000000000000000000004",
              status: "active",
              async save({ session }) {
                assert.ok(session);
              },
            };
            return [employee];
          },
        ],
        [Employee, "findById", () => query(employee)],
        [AccountSecurityAudit, "create", async (events) => {
          auditEvents.push(...events);
        }],
      ],
      async () => {
        const account = await completeAccountSetup({
          authorization: "employee-setup",
          password: "recipient-chosen-password",
          emailSender: async (message) => {
            assert.equal(transactionCommitted, true);
            assert.equal(message.to, "asha@example.test");
          },
        });
        assert.deepEqual(account, {
          id: userId,
          email: "asha@example.test",
          userType: "employee",
          status: "active",
        });
      },
    );
  } finally {
    if (previousSetupUrl === undefined) delete process.env.ACCOUNT_SETUP_URL;
    else process.env.ACCOUNT_SETUP_URL = previousSetupUrl;
  }
  assert.equal(sessions.length, 1);
  assert.equal(user.emailVerified, true);
  assert.equal(user.status, "active");
  assert.notEqual(user.password, "recipient-chosen-password");
  assert.equal(employee.userId, userId);
  assert.equal(employee.status, "active");
  assert.equal(employee.createdBy, inviterId);
  assert.equal(invitation.state, "completed");
  assert.equal(invitation.isOpen, false);
  assert.equal(
    invitation.passwordSetupAuthorizationConsumedAt.getTime(),
    invitation.setupCompletedAt.getTime(),
  );
  assert.equal(String(invitation.createdEmployeeId), employee._id);
  assert.ok(auditEvents.some((event) => event.eventType === "account_activated"));
});

test("invalid, expired, or revoked setup authorization cannot create an account", async () => {
  const validUntil = new Date(Date.now() + 10 * 60_000);
  const cases = [
    {
      label: "invalid setup authorization",
      authorization: "wrong-authorization",
      state: "verified",
      setupExpiresAt: validUntil,
      invitationExpiresAt: validUntil,
    },
    {
      label: "expired setup authorization",
      authorization: "valid-authorization",
      state: "verified",
      setupExpiresAt: new Date(Date.now() - 1),
      invitationExpiresAt: validUntil,
    },
    {
      label: "revoked invitation",
      authorization: "valid-authorization",
      state: "revoked",
      setupExpiresAt: validUntil,
      invitationExpiresAt: validUntil,
    },
    {
      label: "expired invitation",
      authorization: "valid-authorization",
      state: "verified",
      setupExpiresAt: validUntil,
      invitationExpiresAt: new Date(Date.now() - 1),
    },
  ];

  for (const testCase of cases) {
    let userCreationAttempts = 0;
    let emailAttempts = 0;
    const invitation = {
      _id: invitationId,
      state: testCase.state,
      isOpen: testCase.state === "verified",
      passwordSetupAuthorizationHash: hashInvitationToken(
        "valid-authorization",
      ),
      passwordSetupAuthorizationExpiresAt: testCase.setupExpiresAt,
      passwordSetupAuthorizationConsumedAt: null,
      invitationExpiresAt: testCase.invitationExpiresAt,
    };

    await withOverrides(
      [
        [
          PendingAccount,
          "findOne",
          (filter) => {
            const matches =
              filter.passwordSetupAuthorizationHash ===
                invitation.passwordSetupAuthorizationHash &&
              invitation.state === filter.state &&
              invitation.isOpen === filter.isOpen &&
              invitation.passwordSetupAuthorizationConsumedAt === null &&
              invitation.passwordSetupAuthorizationExpiresAt >
                filter.passwordSetupAuthorizationExpiresAt.$gt &&
              invitation.invitationExpiresAt >
                filter.invitationExpiresAt.$gt;
            return query(matches ? invitation : null);
          },
        ],
        [
          User,
          "create",
          async () => {
            userCreationAttempts += 1;
            return [];
          },
        ],
      ],
      async () => {
        await assert.rejects(
          completeAccountSetup({
            authorization: testCase.authorization,
            password: "recipient-chosen-password",
            emailSender: async () => {
              emailAttempts += 1;
            },
          }),
          { statusCode: 400 },
          testCase.label,
        );
      },
    );

    assert.equal(userCreationAttempts, 0, testCase.label);
    assert.equal(emailAttempts, 0, testCase.label);
  }
});

test("Employee setup transaction failure leaves no partial account", async () => {
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    phoneNumber: "5550101000",
    role: "employee",
    state: "verified",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationHash: hashInvitationToken("rollback-setup"),
    passwordSetupAuthorizationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationConsumedAt: null,
    accountDetails: { firstName: "Asha", lastName: "Kumar" },
    employeeDetails: baseEmployeeDetails,
    async save({ session }) {
      assert.ok(session);
    },
  };
  const inviter = {
    _id: inviterId,
    status: "active",
    userType: "admin",
  };
  const committedUsers = [];
  const committedEmployees = [];
  let stagedUsers = [];
  let stagedEmployees = [];
  let emailAttempts = 0;
  await withOverrides(
    [
      [
        mongoose,
        "startSession",
        async () => ({
          async withTransaction(operation) {
            stagedUsers = [];
            stagedEmployees = [];
            try {
              const result = await operation(this);
              committedUsers.push(...stagedUsers);
              committedEmployees.push(...stagedEmployees);
              return result;
            } catch (error) {
              stagedUsers = [];
              stagedEmployees = [];
              throw error;
            }
          },
          async endSession() {},
        }),
      ],
      [PendingAccount, "findOne", () => query(invitation)],
      [User, "findById", () => query(inviter)],
      [User, "findOne", () => query(null)],
      [
        User,
        "create",
        async ([document], options) => {
          assert.ok(options.session);
          const user = { ...document, _id: userId };
          stagedUsers.push(user);
          return [user];
        },
      ],
      [Employee, "findOne", () => query(null)],
      [
        Employee,
        "create",
        async ([document], options) => {
          assert.ok(options.session);
          stagedEmployees.push(document);
          throw new Error("simulated profile persistence failure");
        },
      ],
    ],
    async () => {
      await assert.rejects(
        completeAccountSetup({
          authorization: "rollback-setup",
          password: "recipient-chosen-password",
          emailSender: async () => {
            emailAttempts += 1;
          },
        }),
        /simulated profile persistence failure/,
      );
    },
  );

  assert.deepEqual(committedUsers, []);
  assert.deepEqual(committedEmployees, []);
  assert.equal(invitation.state, "verified");
  assert.notEqual(invitation.passwordSetupAuthorizationHash, null);
  assert.equal(emailAttempts, 0);
});

test("concurrent setup completion consumes authorization only once", async () => {
  const previousSetupUrl = process.env.ACCOUNT_SETUP_URL;
  process.env.ACCOUNT_SETUP_URL = "https://portal.example.test";
  const invitation = {
    _id: invitationId,
    email: "admin@example.test",
    phoneNumber: "5550101001",
    role: "admin",
    state: "verified",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationHash: hashInvitationToken("single-use-setup"),
    passwordSetupAuthorizationExpiresAt: new Date(Date.now() + 10 * 60_000),
    passwordSetupAuthorizationConsumedAt: null,
    accountDetails: { firstName: "Admin", lastName: "Test" },
    async save({ session }) {
      assert.ok(session);
    },
  };
  const inviter = {
    _id: inviterId,
    status: "active",
    userType: "superAdmin",
  };
  let transactionTail = Promise.resolve();
  let userCreationCount = 0;
  let emailAttemptCount = 0;
  const auditEvents = [];

  await withOverrides(
    [
      [
        mongoose,
        "startSession",
        async () => ({
          async withTransaction(operation) {
            const result = transactionTail.then(() => operation(this));
            transactionTail = result.catch(() => {});
            return result;
          },
          async endSession() {},
        }),
      ],
      [
        PendingAccount,
        "findOne",
        (filter) =>
          query(
            invitation.state === filter.state &&
              invitation.isOpen === filter.isOpen
              ? invitation
              : null,
          ),
      ],
      [PendingAccount, "updateOne", async (_filter, update) => {
        Object.assign(invitation, update.$set);
        return { matchedCount: 1, modifiedCount: 1 };
      }],
      [User, "findById", () => query(inviter)],
      [User, "findOne", () => query(null)],
      [
        User,
        "create",
        async ([document], options) => {
          assert.ok(options.session);
          userCreationCount += 1;
          return [{ ...document, _id: userId }];
        },
      ],
      [AccountSecurityAudit, "create", async (events) => {
        auditEvents.push(...events);
      }],
    ],
    async () => {
      const attempts = await Promise.allSettled([
        completeAccountSetup({
          authorization: "single-use-setup",
          password: "recipient-chosen-password",
          emailSender: async () => {
            emailAttemptCount += 1;
          },
        }),
        completeAccountSetup({
          authorization: "single-use-setup",
          password: "recipient-chosen-password",
          emailSender: async () => {
            emailAttemptCount += 1;
          },
        }),
      ]);
      assert.equal(attempts.filter(({ status }) => status === "fulfilled").length, 1);
      assert.equal(attempts.filter(({ status }) => status === "rejected").length, 1);
    },
  );
  try {
    assert.equal(userCreationCount, 1);
    assert.equal(emailAttemptCount, 1);
    assert.equal(invitation.state, "completed");
    assert.equal(invitation.passwordSetupAuthorizationHash, null);
    assert.ok(auditEvents.some((event) => event.eventType === "account_activated"));
  } finally {
    if (previousSetupUrl === undefined) delete process.env.ACCOUNT_SETUP_URL;
    else process.env.ACCOUNT_SETUP_URL = previousSetupUrl;
  }
});

test("Super Admin can recover a verified historical Employee without its inviter", async () => {
  const setupCompletedAt = new Date(Date.now() - 5 * 60_000);
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    phoneNumber: "5550101000",
    role: "employee",
    state: "activation_pending",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 5 * 60_000),
    passwordSetupAuthorizationConsumedAt: setupCompletedAt,
    setupCompletedAt,
    createdUserId: userId,
    createdEmployeeId: "64b000000000000000000004",
    revokedAt: null,
    expiredAt: null,
  };
  const user = {
    _id: userId,
    email: invitation.email,
    phoneNumber: invitation.phoneNumber,
    userType: "employee",
    status: "inactive",
    emailVerified: true,
    password: "$2b$10$historical-password-hash",
    async save({ session }) {
      assert.ok(session);
    },
  };
  const employee = {
    _id: invitation.createdEmployeeId,
    userId,
    createdBy: inviterId,
    status: "inactive",
    async save({ session }) {
      assert.ok(session);
    },
  };
  const actor = {
    _id: "64b000000000000000000005",
    userType: "superAdmin",
    status: "active",
  };
  const auditEvents = [];
  let transactionCommitted = false;
  let userCreationAttempts = 0;
  const previousSetupUrl = process.env.ACCOUNT_SETUP_URL;
  process.env.ACCOUNT_SETUP_URL = "https://portal.example.test";

  try {
    await withOverrides(
      [
        [
          mongoose,
          "startSession",
          async () => ({
            async withTransaction(operation) {
              const result = await operation(this);
              transactionCommitted = true;
              return result;
            },
            async endSession() {},
          }),
        ],
        [PendingAccount, "findOne", () => query(invitation)],
        [PendingAccount, "updateOne", async (_filter, update, options) => {
          assert.ok(options.session);
          Object.assign(invitation, update.$set);
          return { matchedCount: 1, modifiedCount: 1 };
        }],
        [User, "findById", (id) => query(String(id) === userId ? user : null)],
        [User, "findOne", () => query(null)],
        [User, "create", async () => {
          userCreationAttempts += 1;
          throw new Error("recovery must reuse its existing User");
        }],
        [Employee, "findById", () => query(employee)],
        [AccountSecurityAudit, "create", async (events) => {
          auditEvents.push(...events);
        }],
      ],
      async () => {
        const result = await resendAccountInvitation({
          actor,
          id: invitationId,
          emailSender: async () => {
            assert.equal(transactionCommitted, true);
          },
        });
        assert.deepEqual(result, {
          id: invitationId,
          email: invitation.email,
          role: "employee",
          status: "active",
        });
      },
    );
  } finally {
    if (previousSetupUrl === undefined) delete process.env.ACCOUNT_SETUP_URL;
    else process.env.ACCOUNT_SETUP_URL = previousSetupUrl;
  }

  assert.equal(user.status, "active");
  assert.equal(employee.status, "active");
  assert.equal(userCreationAttempts, 0);
  assert.equal(invitation.state, "completed");
  assert.equal(invitation.isOpen, false);
  assert.ok(
    auditEvents.some(
      (event) => event.eventType === "historical_account_recovered",
    ),
  );
});

test("historical activation recovery rejects unverified and revoked accounts", async () => {
  const setupCompletedAt = new Date(Date.now() - 5 * 60_000);
  const invitation = {
    _id: invitationId,
    email: "asha@example.test",
    phoneNumber: "5550101000",
    role: "admin",
    state: "activation_pending",
    isOpen: true,
    invitedBy: inviterId,
    invitationExpiresAt: new Date(Date.now() + 5 * 60_000),
    passwordSetupAuthorizationConsumedAt: setupCompletedAt,
    setupCompletedAt,
    createdUserId: userId,
    createdEmployeeId: null,
  };
  const user = {
    _id: userId,
    email: invitation.email,
    phoneNumber: invitation.phoneNumber,
    userType: "admin",
    status: "inactive",
    emailVerified: false,
    password: "$2b$10$historical-password-hash",
  };
  let accountUpdates = 0;
  let emailAttempts = 0;
  await withOverrides(
    [
      [mongoose, "startSession", mockSession],
      [PendingAccount, "findOne", () => query(invitation)],
      [PendingAccount, "updateOne", async () => {
        accountUpdates += 1;
        return { matchedCount: 1, modifiedCount: 1 };
      }],
      [User, "findById", () => query(user)],
      [User, "findOne", () => query(null)],
    ],
    async () => {
      await assert.rejects(
        resendAccountInvitation({
          actor: {
            _id: "64b000000000000000000005",
            userType: "superAdmin",
            status: "active",
          },
          id: invitationId,
          emailSender: async () => {
            emailAttempts += 1;
          },
        }),
        { statusCode: 409 },
      );
    },
  );
  assert.equal(user.status, "inactive");
  assert.equal(accountUpdates, 0);
  assert.equal(emailAttempts, 0);
});

test("security audit has immutable fields and pending invitation indexes", () => {
  const pendingIndexes = PendingAccount.schema.indexes();
  const auditIndexes = AccountSecurityAudit.schema.indexes();
  assert.ok(
    pendingIndexes.some(
      ([fields]) => Object.hasOwn(fields, "invitationTokenHash"),
    ),
  );
  assert.ok(
    pendingIndexes.some(
      ([fields, options]) =>
        Object.hasOwn(fields, "email") && options.unique === true,
    ),
  );
  assert.equal(AccountSecurityAudit.schema.path("eventType").options.immutable, true);
  assert.equal(AccountSecurityAudit.schema.path("metadata").options.immutable, true);
  assert.ok(auditIndexes.length >= 3);
});
