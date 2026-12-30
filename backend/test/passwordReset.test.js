import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import { Server } from "socket.io";
import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import AccountSecurityAudit from "../src/modules/users/accountSecurityAudit.model.js";
import PasswordResetAuthorization from "../src/modules/users/passwordResetAuthorization.model.js";
import Notification from "../src/modules/notification/notification.model.js";
import Employee from "../src/modules/employees/employee.model.js";
import User from "../src/modules/users/user.model.js";
import authRoutes from "../src/modules/auth/auth.routes.js";
import userRoutes from "../src/modules/users/user.routes.js";
import { verifyAccessToken } from "../src/middlewares/auth.middleware.js";
import {
  closeSocketServer,
  initSocketServer,
} from "../src/realtime/socket.js";
import {
  completePasswordReset,
  createPasswordResetOtpDigest,
  PASSWORD_RESET_OTP_TTL_MS,
  PASSWORD_RESET_RESEND_COOLDOWN_MS,
  PASSWORD_RESET_TTL_MS,
  approvePasswordResetRequest,
  getPendingPasswordResetRequest,
  grantPasswordResetAuthorization,
  invalidatePasswordResetAuthorizationsForUser,
  resendPasswordResetOtp,
  rejectPasswordResetRequest,
  retryPasswordResetOtpDispatch,
  submitPasswordResetRequest,
  renewPasswordResetAuthorization,
  revokePasswordResetAuthorization,
  verifyPasswordResetOtp,
} from "../src/modules/users/passwordReset.service.js";
import { createOtpDigest as createInvitationOtpDigest } from "../src/modules/users/accountInvitation.service.js";
import { comparePassword } from "../src/modules/auth/auth.utils.js";
import {
  passwordChangedEmail,
  passwordResetOtpEmail,
} from "../src/modules/users/accountInvitation.emailTemplates.js";
import {
  passwordResetRequestParamsSchema,
  passwordResetCompletionSchema,
  passwordResetOtpSchema,
  resetTargetParamsSchema,
} from "../src/modules/users/passwordReset.validate.js";

process.env.JWT_ACCESS_SECRET = "password-reset-test-access-secret";
process.env.JWT_REFRESH_SECRET = "password-reset-test-refresh-secret";
process.env.OTP_HMAC_SECRET = Buffer.alloc(32, 9).toString("base64url");
process.env.ACCOUNT_SETUP_URL = "http://localhost:5173/account-setup";

const superAdminId = "64b000000000000000000001";
const targetId = "64b000000000000000000002";
const authorizationId = "64b000000000000000000003";
const completionToken = Buffer.alloc(32, 4).toString("base64url");
const otpKey = Buffer.from(process.env.OTP_HMAC_SECRET, "base64url");
const targetUser = (overrides = {}) => ({
  _id: targetId,
  email: "worker@example.test",
  firstName: "Asha",
  userType: "employee",
  status: "active",
  authVersion: 0,
  password: "old-password-hash",
  refreshToken: "old-refresh-token-hash",
  ...overrides,
});

const query = (value) => ({
  select() {
    return this;
  },
  session() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(value).then(resolve, reject);
  },
});

const authorizationQuery = (read, selections = []) => {
  const hiddenFields = [
    "activeResetTargetUserId",
    "otpChallengeId",
    "otpHash",
    "otpDispatchAttemptId",
    "completionAuthorizationHash",
  ];
  const selectedHiddenFields = new Set();
  const result = Promise.resolve().then(() => {
    const authorization = read();
    const projected = authorization
      ? { ...authorization }
      : authorization;
    if (projected) {
      for (const field of hiddenFields) {
        if (!selectedHiddenFields.has(field)) delete projected[field];
      }
    }
    return projected;
  });
  result.select = (projection) => {
    selections.push(projection);
    for (const field of projection.split(/\s+/)) {
      if (field.startsWith("+")) selectedHiddenFields.add(field.slice(1));
    }
    return result;
  };
  result.session = () => result;
  return result;
};

const withOverrides = async (overrides, operation) => {
  const originals = overrides.map(([target, key]) => [target, key, target[key]]);
  for (const [target, key, value] of overrides) target[key] = value;
  try {
    await operation();
  } finally {
    for (const [target, key, value] of originals.reverse()) {
      target[key] = value;
    }
  }
};

const transactionOverrides = () => [
  [
    PasswordResetAuthorization.collection,
    "listIndexes",
    () => ({
      toArray: async () => [
        {
          key: { activeResetTargetUserId: 1 },
          unique: true,
          partialFilterExpression: {
            activeResetTargetUserId: { $type: "objectId" },
          },
          name: "password_reset_one_active_workflow_per_user",
        },
      ],
    }),
  ],
  [
    mongoose,
    "startSession",
    async () => ({
      async withTransaction(operation) {
        return operation(this);
      },
      async endSession() {},
    }),
  ],
];

const auditCreateOverride = (events) => [
  AccountSecurityAudit,
  "create",
  async (entries) => {
    events.push(...entries);
    return entries;
  },
];

test("reset management routes require access authentication and Super Admin", () => {
  for (const path of [
    "/:id/password-reset/authorize",
    "/:id/password-reset/status",
    "/:id/password-reset/renew",
    "/:id/password-reset/revoke",
    "/:id/password-reset/requests/:requestId/approve",
    "/:id/password-reset/requests/:requestId/reject",
    "/:id/password-reset/retry",
    "/:id/password-reset/resend",
    "/:id/password-reset/requests/:requestId",
  ]) {
    const route = userRoutes.stack.find(
      (layer) => layer.route?.path === path,
    )?.route;
    assert.ok(route, `missing route ${path}`);
    assert.equal(route.stack[0].handle, verifyAccessToken);
    const authorize = route.stack[1].handle;
    assert.doesNotThrow(() =>
      authorize({ user: { userType: "superAdmin" } }, {}, () => {}),
    );
    assert.throws(
      () => authorize({ user: { userType: "admin" } }, {}, () => {}),
      { statusCode: 403 },
    );
  }
});

test("public reset schemas reject caller-selected targets and malformed credentials", () => {
  assert.equal(resetTargetParamsSchema.safeParse({ id: targetId }).success, true);
  assert.equal(
    passwordResetRequestParamsSchema.safeParse({
      id: targetId,
      requestId: authorizationId,
    }).success,
    true,
  );
  assert.equal(
    passwordResetOtpSchema.safeParse({
      email: "worker@example.test",
      code: "012345",
      userId: targetId,
    }).success,
    false,
  );
  assert.equal(
    passwordResetCompletionSchema.safeParse({
      completionAuthorization: completionToken,
      password: "valid-password",
      confirmPassword: "different-password",
    }).success,
    false,
  );
});

test("password reset fails closed when the dedicated OTP HMAC secret is missing", async () => {
  const previous = process.env.OTP_HMAC_SECRET;
  delete process.env.OTP_HMAC_SECRET;
  try {
    await withOverrides(transactionOverrides(), async () =>
      assert.rejects(
        grantPasswordResetAuthorization({
          actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
          targetUserId: targetId,
        }),
        { statusCode: 503 },
      ),
    );
  } finally {
    if (previous !== undefined) process.env.OTP_HMAC_SECRET = previous;
  }
});

test("password reset OTP digest is recipient, challenge, and purpose bound", () => {
  const values = {
    authorizationId,
    email: "worker@example.test",
    challengeId: "challenge-1",
    code: "012345",
    key: otpKey,
  };
  const digest = createPasswordResetOtpDigest(values);
  assert.notEqual(
    digest,
    createPasswordResetOtpDigest({ ...values, email: "other@example.test" }),
  );
  assert.notEqual(
    digest,
    createPasswordResetOtpDigest({ ...values, challengeId: "challenge-2" }),
  );
  assert.notEqual(
    digest,
    createPasswordResetOtpDigest({ ...values, code: "543210" }),
  );
  assert.notEqual(
    digest,
    createInvitationOtpDigest({
      invitationId: authorizationId,
      email: values.email,
      challengeId: values.challengeId,
      code: values.code,
      key: otpKey,
    }),
  );
});

test("password reset emails provide accessible text alternatives and safe guidance", () => {
  const otp = passwordResetOtpEmail({
    firstName: "<Asha>",
    code: "012345",
  });
  assert.match(otp.text, /expires in 5 minutes/i);
  assert.match(otp.text, /do not share/i);
  assert.match(otp.text, /contact your Super Admin/i);
  assert.match(otp.html, /&lt;Asha&gt;/);
  assert.match(otp.html, /012345/);

  const changed = passwordChangedEmail({ firstName: "Asha" });
  assert.match(changed.text, /sign in again/i);
  assert.match(changed.text, /contact your Super Admin/i);
  assert.equal(changed.text.includes("password:"), false);
});

test("only an active Super Admin can grant reset authorization to active Admin or Employee targets", async () => {
  for (const role of ["admin", "employee"]) {
    const target = targetUser({ userType: role });
    const authorization = {
      _id: authorizationId,
      targetUserId: target._id,
      targetEmail: target.email,
      targetRole: role,
      status: "authorized",
      grantedBy: superAdminId,
      grantedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
      otpSendCount: 0,
      otpFailedAttempts: 0,
      cumulativeOtpFailedAttempts: 0,
    };
    const events = [];
    await withOverrides(
      [
        ...transactionOverrides(),
        [User, "findById", () => query(target)],
        [PasswordResetAuthorization, "findOne", () => query(null)],
        [PasswordResetAuthorization, "create", async () => [authorization]],
        [PasswordResetAuthorization, "updateOne", async () => ({ modifiedCount: 1 })],
        auditCreateOverride(events),
      ],
      async () => {
        const result = await grantPasswordResetAuthorization({
          actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
          targetUserId: targetId,
          emailSender: async () => {},
        });
        assert.equal(result.targetRole, role);
        assert.equal(result.status, "authorized");
        assert.equal(events[0].eventType, "password_reset_authorization_granted");
      },
    );
  }

  await assert.rejects(
    grantPasswordResetAuthorization({
      actor: { _id: superAdminId, userType: "admin", status: "active" },
      targetUserId: targetId,
    }),
    { statusCode: 403 },
  );
});

test("reset grant rejects inactive, deleted, and ineligible account roles", async () => {
  for (const target of [
    null,
    targetUser({ status: "inactive" }),
    targetUser({ userType: "superAdmin" }),
    targetUser({ userType: "supervisor" }),
  ]) {
    await withOverrides(
      [
        ...transactionOverrides(),
        [User, "findById", () => query(target)],
      ],
      async () => {
        await assert.rejects(
          grantPasswordResetAuthorization({
            actor: {
              _id: superAdminId,
              userType: "superAdmin",
              status: "active",
            },
            targetUserId: targetId,
          }),
          { statusCode: target ? 409 : 404 },
        );
      },
    );
  }
});

test("duplicate active grants are rejected", async () => {
  const active = {
    status: "authorized",
    expiresAt: new Date(Date.now() + 60_000),
  };
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(targetUser())],
      [PasswordResetAuthorization, "findOne", () => query(active)],
    ],
    async () => {
      await assert.rejects(
        grantPasswordResetAuthorization({
          actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
          targetUserId: targetId,
        }),
        { statusCode: 409 },
      );
    },
  );
});

test("renewal invalidates old credentials without resetting authorization-wide abuse counters", async () => {
  const target = targetUser();
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    grantedBy: superAdminId,
    grantedAt: new Date(),
    expiresAt: new Date(Date.now() + 86_400_000),
    otpSendCount: 4,
    cumulativeOtpFailedAttempts: 7,
    otpFailedAttempts: 2,
  };
  let update;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(target)],
      [PasswordResetAuthorization, "findOneAndUpdate", async (_filter, change) => {
        update = change;
        return authorization;
      }],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await renewPasswordResetAuthorization({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
      });
      assert.equal(result.status, "authorized");
    },
  );
  assert.equal(update.$set.otpHash, null);
  assert.equal(update.$set.completionAuthorizationHash, null);
  assert.equal(Object.hasOwn(update.$set, "otpSendCount"), false);
  assert.equal(Object.hasOwn(update.$set, "cumulativeOtpFailedAttempts"), false);
  assert.equal(events[0].eventType, "password_reset_authorization_renewed");
});

test("Super Admin can revoke authorization and user identity changes invalidate active authorizations", async () => {
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetRole: "employee",
    status: "authorized",
  };
  let revokeUpdate;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(targetUser())],
      [PasswordResetAuthorization, "findOneAndUpdate", async (_filter, update) => {
        revokeUpdate = update;
        return authorization;
      }],
      [
        PasswordResetAuthorization,
        "find",
        () => ({
          session() {
            return this;
          },
          then(resolve, reject) {
            return Promise.resolve([authorization]).then(resolve, reject);
          },
        }),
      ],
      [PasswordResetAuthorization, "updateOne", async () => ({ modifiedCount: 1 })],
      auditCreateOverride(events),
    ],
    async () => {
      await revokePasswordResetAuthorization({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
      });
      await invalidatePasswordResetAuthorizationsForUser({
        targetUserId: targetId,
        actorId: superAdminId,
        reason: "email-changed",
      });
    },
  );
  assert.equal(revokeUpdate.$set.status, "revoked");
  assert.equal(revokeUpdate.$set.otpHash, null);
  assert.equal(events[0].eventType, "password_reset_authorization_revoked");
  assert.equal(events[1].metadata.reason, "email-changed");
});

test("public reset requests persist pending notifications without creating an OTP", async () => {
  const target = targetUser();
  const employee = { _id: "64b000000000000000000040", employeeCode: "EMP-0040" };
  const recipients = [
    { _id: "64b000000000000000000011" },
    { _id: "64b000000000000000000012" },
  ];
  const events = [];
  const records = [];
  const realtimeEvents = [];
  let transactionOpen = false;
  const server = http.createServer();
  const originalTo = Server.prototype.to;
  Server.prototype.to = function (room) {
    return {
      emit: (event, payload) => {
        assert.equal(transactionOpen, false);
        realtimeEvents.push({ room, event, payload });
      },
    };
  };
  initSocketServer(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const transactionMock = [
    mongoose,
    "startSession",
    async () => ({
      async withTransaction(operation) {
        transactionOpen = true;
        await operation(this);
        transactionOpen = false;
      },
      async endSession() {},
    }),
  ];
  try {
    await withOverrides(
      [
        ...transactionOverrides().filter(([model]) => model !== mongoose),
        transactionMock,
        [User, "findOne", () => query(target)],
        [User, "find", () => query(recipients)],
        [Employee, "findOne", () => query(employee)],
        [PasswordResetAuthorization, "findOne", () => query(null)],
        [
          PasswordResetAuthorization,
          "create",
          async (documents) => documents.map((document) => ({ ...document[0] })),
        ],
        [
          Notification,
          "create",
          async (notifications) => {
            assert.equal(transactionOpen, true);
            records.push(...notifications);
            return notifications.map((notification, index) => ({
              ...notification,
              _id: `64b0000000000000000000${50 + index}`,
              isRead: false,
              createdAt: new Date(),
            }));
          },
        ],
        auditCreateOverride(events),
      ],
      async () => {
        assert.deepEqual(
          await submitPasswordResetRequest(" WORKER@EXAMPLE.TEST "),
          { accepted: true },
        );
      },
    );
  } finally {
    await closeSocketServer();
    if (server.listening) {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
    Server.prototype.to = originalTo;
  }
  assert.equal(records.length, 2);
  assert.deepEqual(
    records.map(({ userId }) => userId),
    recipients.map(({ _id }) => String(_id)),
  );
  for (const record of records) {
    assert.equal(record.type, "password_reset_request");
    assert.equal(record.title, "Password Reset Requested");
    assert.match(record.message, /pending approval/i);
    assert.equal(record.data.targetRole, "employee");
    assert.equal(record.data.employeeId, employee._id);
    assert.equal(record.data.route, `/admin/employees/${employee._id}`);
    assert.ok(record.dedupeKey.startsWith("password-reset-request:"));
    assert.equal("otpHash" in record.data, false);
  }
  assert.equal(records[0].dedupeKey, records[1].dedupeKey);
  assert.equal(realtimeEvents.length, 2);
  assert.ok(realtimeEvents.every(({ event }) => event === "notification:new"));
  assert.deepEqual(
    realtimeEvents.map(({ payload }) => payload.data.requestId),
    records.map(({ data }) => data.requestId),
  );
  assert.ok(events.some((event) => event.eventType === "password_reset_request_submitted"));
  assert.ok(events.some((event) => event.eventType === "password_reset_notification_created"));
  assert.equal(events.some((event) => event.eventType === "password_reset_otp_issued"), false);
});

test("unknown and ineligible reset requests receive the generic accepted result", async () => {
  for (const target of [
    null,
    targetUser({ status: "inactive" }),
    targetUser({ userType: "supervisor" }),
  ]) {
    await withOverrides(
      [
        ...transactionOverrides(),
        [
          User,
          "findOne",
          (filter) =>
            query(
              target?.status === filter.status &&
                filter.userType.$in.includes(target.userType)
                ? target
                : null,
            ),
        ],
      ],
      async () => {
        assert.deepEqual(
          await submitPasswordResetRequest("unknown@example.test"),
          { accepted: true },
        );
      },
    );
  }
});

test("request creation fails closed until the active-workflow index is verified", async () => {
  const errors = [];
  const restoreConsole = console.error;
  console.error = (...args) => errors.push(args);
  try {
    await withOverrides(
      [
        [
          PasswordResetAuthorization.collection,
          "listIndexes",
          () => ({ toArray: async () => [] }),
        ],
        [User, "findOne", () => assert.fail("must not query before index readiness")],
      ],
      async () => {
        await assert.rejects(
          submitPasswordResetRequest("worker@example.test"),
          { statusCode: 503 },
        );
      },
    );
  } finally {
    console.error = restoreConsole;
  }
  assert.ok(errors.length > 0);
});

test("Super Admin can retrieve a pending request and reject it atomically", async () => {
  const target = targetUser();
  const pending = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "pendingApproval",
    requestSource: "userRequest",
    requestedAt: new Date(),
  };
  let update;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => query(pending)],
      [
        PasswordResetAuthorization,
        "findOneAndUpdate",
        async (_filter, change) => {
          update = change;
          return { ...pending, ...change.$set };
        },
      ],
      auditCreateOverride(events),
    ],
    async () => {
      const request = await getPendingPasswordResetRequest({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
        requestId: authorizationId,
      });
      assert.equal(request.status, "pendingApproval");
      const rejected = await rejectPasswordResetRequest({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
        requestId: authorizationId,
      });
      assert.equal(rejected.status, "rejected");
    },
  );
  assert.equal(update.$set.status, "rejected");
  assert.equal(update.$set.activeResetTargetUserId, null);
  assert.equal(events[0].eventType, "password_reset_request_rejected");
});

test("duplicate pending requests do not create duplicate notifications", async () => {
  const existing = {
    _id: authorizationId,
    status: "pendingApproval",
    expiresAt: null,
  };
  let notificationWrites = 0;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(targetUser())],
      [PasswordResetAuthorization, "findOne", () => query(existing)],
      [
        Notification,
        "create",
        async () => {
          notificationWrites += 1;
        },
      ],
    ],
    async () => {
      assert.deepEqual(
        await submitPasswordResetRequest("worker@example.test"),
        { accepted: true },
      );
    },
  );
  assert.equal(notificationWrites, 0);
});

test("notification persistence failure aborts request processing and is logged", async () => {
  const errors = [];
  const restoreConsole = console.error;
  console.error = (...args) => errors.push(args);
  try {
    await withOverrides(
      [
        ...transactionOverrides(),
        [User, "findOne", () => query(targetUser())],
        [User, "find", () => query([{ _id: superAdminId }])],
        [Employee, "findOne", () => query(null)],
        [PasswordResetAuthorization, "findOne", () => query(null)],
        [PasswordResetAuthorization, "create", async (documents) => documents],
        [
          Notification,
          "create",
          async () => {
            throw new Error("notification store unavailable");
          },
        ],
      ],
      async () => {
        await assert.rejects(
          submitPasswordResetRequest("worker@example.test"),
          /notification store unavailable/,
        );
      },
    );
  } finally {
    console.error = restoreConsole;
  }
  assert.ok(errors.some(([message]) => String(message).includes("transaction failed")));
});

test("Admin reset notifications navigate by User ID without an Employee lookup", async () => {
  const admin = targetUser({
    _id: targetId,
    email: "admin@example.test",
    userType: "admin",
  });
  const records = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(admin)],
      [User, "find", () => query([{ _id: superAdminId }])],
      [PasswordResetAuthorization, "findOne", () => query(null)],
      [PasswordResetAuthorization, "create", async (documents) => documents],
      [
        Notification,
        "create",
        async (notifications) => {
          records.push(...notifications);
          return notifications;
        },
      ],
      [Employee, "findOne", () => assert.fail("Admin should not query Employee")],
      auditCreateOverride([]),
    ],
    async () => {
      await submitPasswordResetRequest(admin.email);
    },
  );
  assert.equal(records[0].data.targetRole, "admin");
  assert.equal(records[0].data.route, `/super-admin/admins/${targetId}`);
  assert.equal(records[0].data.employeeId, null);
});

test("approval automatically sends a fresh OTP and persists only its digest", async () => {
  const target = targetUser();
  const pending = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "pendingApproval",
    otpSendCount: 0,
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  let delivered;
  let approvalUpdate;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(target)],
      [
        PasswordResetAuthorization,
        "findOneAndUpdate",
        async (_filter, update) => {
          approvalUpdate = update;
          return { ...pending, ...update.$set };
        },
      ],
      [PasswordResetAuthorization, "updateOne", async () => ({ modifiedCount: 1 })],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await approvePasswordResetRequest({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
        requestId: authorizationId,
        emailSender: async (message) => {
          delivered = message;
        },
      });
      assert.equal(result.status, "authorized");
      assert.equal(result.otpSendCount, 1);
      assert.equal(result.dispatchState, "accepted");
      assert.equal("otpHash" in result, false);
    },
  );
  assert.equal(approvalUpdate.$set.status, "authorized");
  assert.equal(typeof approvalUpdate.$set.otpHash, "string");
  assert.match(delivered.subject, /Password Reset Approved/);
  assert.match(delivered.text, /\b\d{6}\b/);
  assert.match(delivered.text, /expires in 5 minutes/i);
  assert.match(delivered.text, /forgot-password\?step=verify/);
  assert.ok(events.some((event) => event.eventType === "password_reset_request_approved"));
  assert.ok(events.some((event) => event.eventType === "password_reset_otp_dispatch_accepted"));
  assert.equal(
    JSON.stringify(events).includes(delivered.text.match(/\b\d{6}\b/)?.[0]),
    false,
  );
});

test("request, approval, accepted dispatch, OTP verification, and completion share one persisted challenge", async (t) => {
  t.mock.timers.enable({
    apis: ["Date"],
    now: Date.UTC(2026, 0, 1, 12),
  });
  assert.equal(PASSWORD_RESET_OTP_TTL_MS, 300_000);
  assert.equal(PASSWORD_RESET_TTL_MS, 86_400_000);
  assert.equal(PASSWORD_RESET_RESEND_COOLDOWN_MS, 60_000);

  const target = targetUser();
  let user = { ...target };
  let authorization = null;
  const auditEvents = [];
  const selections = [];
  const sentMessages = [];
  let issuedCode;
  const hiddenProjectionQuery = (read) =>
    authorizationQuery(read, selections);
  const sameValue = (actual, expected) =>
    actual === expected ||
    (actual !== null && actual !== undefined &&
      expected !== null && expected !== undefined &&
      String(actual) === String(expected));
  const matchesFilter = (document, filter) => {
    if (!document) return false;
    return Object.entries(filter).every(([field, expected]) => {
      if (field.startsWith("$")) return true;
      const actual = document[field];
      if (
        expected &&
        typeof expected === "object" &&
        !(expected instanceof Date)
      ) {
        let hasOperator = false;
        if ("$in" in expected) {
          hasOperator = true;
          if (!expected.$in.some((value) => sameValue(actual, value))) {
            return false;
          }
        }
        if ("$gt" in expected) {
          hasOperator = true;
          if (!(new Date(actual).getTime() > new Date(expected.$gt).getTime())) {
            return false;
          }
        }
        if ("$lt" in expected) {
          hasOperator = true;
          if (!(actual < expected.$lt)) return false;
        }
        if ("$exists" in expected) {
          hasOperator = true;
          if ((actual !== undefined) !== expected.$exists) return false;
        }
        if ("$ne" in expected) {
          hasOperator = true;
          if (sameValue(actual, expected.$ne)) return false;
        }
        return hasOperator || sameValue(actual, expected);
      }
      if (expected instanceof Date) {
        return actual instanceof Date && actual.getTime() === expected.getTime();
      }
      if (expected === null) return actual === null || actual === undefined;
      return sameValue(actual, expected);
    });
  };
  const applyUpdate = (document, update) => {
    Object.assign(document, update.$set ?? {});
    for (const [field, amount] of Object.entries(update.$inc ?? {})) {
      document[field] = (document[field] ?? 0) + amount;
    }
    for (const field of Object.keys(update.$unset ?? {})) {
      delete document[field];
    }
  };

  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(user)],
      [User, "findById", () => query(user)],
      [User, "find", () => query([{ _id: superAdminId }])],
      [User, "findOneAndUpdate", async (_filter, update) => {
        applyUpdate(user, update);
        return { ...user };
      }],
      [Employee, "findOne", () => query(null)],
      [Notification, "create", async (documents) =>
        documents.map((document) => ({
          ...document,
          _id: new mongoose.Types.ObjectId(),
          createdAt: new Date(),
          updatedAt: new Date(),
        }))],
      [PasswordResetAuthorization, "create", async (documents) => {
        authorization = {
          ...documents[0],
          otpSendCount: 0,
          otpFailedAttempts: 0,
          cumulativeOtpFailedAttempts: 0,
          otpEmailDeliveryState: null,
          otpResendAvailableAt: null,
        };
        return [authorization];
      }],
      [PasswordResetAuthorization, "findOne", (filter) =>
        hiddenProjectionQuery(() =>
          matchesFilter(authorization, filter) ? authorization : null,
        )],
      [PasswordResetAuthorization, "findOneAndUpdate", async (filter, update) => {
        if (!matchesFilter(authorization, filter)) return null;
        applyUpdate(authorization, update);
        return { ...authorization };
      }],
      [PasswordResetAuthorization, "updateOne", async (filter, update) => {
        if (!matchesFilter(authorization, filter)) return { modifiedCount: 0 };
        applyUpdate(authorization, update);
        return { modifiedCount: 1 };
      }],
      auditCreateOverride(auditEvents),
    ],
    async () => {
      const request = await submitPasswordResetRequest(
        " Worker@Example.Test ",
      );
      assert.deepEqual(request, { accepted: true });
      assert.equal(authorization.status, "pendingApproval");

      const approval = await approvePasswordResetRequest({
        actor: {
          _id: superAdminId,
          userType: "superAdmin",
          status: "active",
        },
        targetUserId: targetId,
        requestId: authorization._id,
        emailSender: async (message) => {
          sentMessages.push(message);
          const match = message.text.match(
            /Your six-digit verification code is (\d{6})\./,
          );
          if (match) issuedCode = match[1];
        },
      });
      assert.equal(approval.status, "authorized");
      assert.equal(approval.dispatchState, "accepted");
      assert.equal(authorization.otpSendCount, 1);
      assert.equal(sentMessages.length, 1);
      assert.equal(typeof issuedCode, "string");
      assert.equal(
        authorization.otpExpiresAt.getTime() -
          authorization.otpIssuedAt.getTime(),
        PASSWORD_RESET_OTP_TTL_MS,
      );
      assert.equal(
        authorization.expiresAt.getTime() - authorization.grantedAt.getTime(),
        PASSWORD_RESET_TTL_MS,
      );
      assert.equal(
        authorization.otpResendAvailableAt.getTime() -
          authorization.otpIssuedAt.getTime(),
        PASSWORD_RESET_RESEND_COOLDOWN_MS,
      );
      assert.equal(
        authorization.otpHash,
        createPasswordResetOtpDigest({
          authorizationId: authorization._id,
          email: target.email,
          challengeId: authorization.otpChallengeId,
          code: issuedCode,
          key: otpKey,
        }),
      );
      assert.equal(authorization.otpEmailDeliveryState, "accepted");

      t.mock.timers.tick(25_000);
      assert.ok(Date.now() - authorization.otpIssuedAt.getTime() < 30_000);
      const result = await verifyPasswordResetOtp({
        email: " WORKER@EXAMPLE.TEST ",
        code: issuedCode,
      });
      assert.match(result.completionAuthorization, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(authorization.status, "otpVerified");
      assert.equal("otpChallengeId" in authorization, false);
      assert.ok(
        selections.some((selection) =>
          selection.split(/\s+/).includes("+otpChallengeId"),
        ),
      );

      const completion = await completePasswordReset({
        completionAuthorization: result.completionAuthorization,
        password: "synthetic-only-reset-password",
        emailSender: async (message) => sentMessages.push(message),
      });
      assert.deepEqual(completion, { passwordChanged: true });
      assert.equal(authorization.status, "consumed");
      assert.equal(user.authVersion, 1);
      assert.equal(user.refreshToken, null);
      assert.notEqual(user.password, target.password);
      assert.equal(sentMessages.length, 2);
      assert.ok(
        auditEvents.some(
          (event) =>
            event.eventType === "password_reset_otp_dispatch_accepted",
        ),
      );
      assert.ok(
        auditEvents.some(
          (event) =>
            event.eventType === "password_reset_otp_verification_succeeded",
        ),
      );
      assert.ok(
        auditEvents.some(
          (event) => event.eventType === "password_reset_completed",
        ),
      );
    },
  );
});

test("a valid OTP is accepted one millisecond before its persisted expiry", async (t) => {
  const issuedAt = Date.UTC(2026, 0, 1, 12);
  t.mock.timers.enable({ apis: ["Date"], now: issuedAt });
  const target = targetUser();
  const challengeId = "last-valid-millisecond";
  const code = "012345";
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(issuedAt + PASSWORD_RESET_TTL_MS),
    otpChallengeId: challengeId,
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email: target.email,
      challengeId,
      code,
      key: otpKey,
    }),
    otpIssuedAt: new Date(issuedAt),
    otpExpiresAt: new Date(issuedAt + PASSWORD_RESET_OTP_TTL_MS),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  const selections = [];
  let verificationFilter;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () =>
        authorizationQuery(() => authorization, selections)],
      [PasswordResetAuthorization, "findOneAndUpdate", async (filter) => {
        verificationFilter = filter;
        return {
          ...authorization,
          status: "otpVerified",
          completionAuthorizationExpiresAt: new Date(
            Date.now() + 600_000,
          ),
        };
      }],
      auditCreateOverride([]),
    ],
    async () => {
      t.mock.timers.tick(PASSWORD_RESET_OTP_TTL_MS - 1);
      assert.equal(
        authorization.otpExpiresAt.getTime() - Date.now(),
        1,
      );
      const result = await verifyPasswordResetOtp({ email: target.email, code });
      assert.match(result.completionAuthorization, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(verificationFilter.otpChallengeId, challengeId);
      assert.equal(verificationFilter.otpHash, authorization.otpHash);
      assert.equal(verificationFilter.otpExpiresAt.$gt.getTime(), Date.now());
      assert.ok(
        selections.some((selection) =>
          selection.split(/\s+/).includes("+otpChallengeId"),
        ),
      );
    },
  );
});

test("concurrent approval loser receives conflict and sends no OTP", async () => {
  let deliveries = 0;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(targetUser())],
      [PasswordResetAuthorization, "findOneAndUpdate", async () => null],
    ],
    async () => {
      await assert.rejects(
        approvePasswordResetRequest({
          actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
          targetUserId: targetId,
          requestId: authorizationId,
          emailSender: async () => {
            deliveries += 1;
          },
        }),
        { statusCode: 409 },
      );
    },
  );
  assert.equal(deliveries, 0);
});

test("controlled Super Admin resend reports SMTP failure without exposing the code or provider error", async () => {
  const target = targetUser();
  const now = new Date();
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    activeResetTargetUserId: targetId,
    expiresAt: new Date(now.getTime() + 86_400_000),
    otpSendCount: 1,
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
    otpEmailDeliveryState: "accepted",
    otpResendAvailableAt: new Date(now.getTime() - 1),
  };
  const events = [];
  let update;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => query(authorization)],
      [
        PasswordResetAuthorization,
        "findOneAndUpdate",
        async (_filter, change) => {
          update = change;
          return { ...authorization, otpSendCount: 2, ...change.$set };
        },
      ],
      [PasswordResetAuthorization, "updateOne", async () => ({ modifiedCount: 1 })],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await resendPasswordResetOtp({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
        emailSender: async () => {
          const error = new Error("provider secret must not escape");
          error.deliveryUncertain = false;
          throw error;
        },
      });
      assert.equal(result.dispatchState, "failed");
      assert.equal(result.otpSendCount, 2);
      assert.equal("otpHash" in result, false);
    },
  );
  assert.equal(typeof update.$set.otpHash, "string");
  assert.equal(update.$inc.otpSendCount, 1);
  assert.ok(events.some((event) => event.eventType === "password_reset_otp_dispatch_failed"));
  assert.equal(JSON.stringify(events).includes("provider secret"), false);
  await assert.rejects(
    resendPasswordResetOtp({
      actor: { _id: superAdminId, userType: "admin", status: "active" },
      targetUserId: targetId,
    }),
    { statusCode: 403 },
  );
});

test("dispatch retry invalidates the prior OTP and counts against the authorization limit", async () => {
  const target = targetUser();
  const previousCode = "012345";
  const previousChallengeId = "previous-challenge";
  const previousDispatchAttemptId = "previous-attempt";
  const previousHash = createPasswordResetOtpDigest({
    authorizationId,
    email: target.email,
    challengeId: previousChallengeId,
    code: previousCode,
    key: otpKey,
  });
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    activeResetTargetUserId: targetId,
    expiresAt: new Date(Date.now() + 86_400_000),
    otpSendCount: 2,
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
    otpEmailDeliveryState: "failed",
    otpResendAvailableAt: new Date(Date.now() - 1),
    otpDispatchAttemptId: previousDispatchAttemptId,
    otpHash: previousHash,
    otpChallengeId: previousChallengeId,
    otpExpiresAt: new Date(Date.now() + 300_000),
  };
  let update;
  let delivered;
  let replacementCode;
  let verificationFilter;
  const events = [];
  const applyUpdate = (document, change) => {
    Object.assign(document, change.$set ?? {});
    for (const [field, amount] of Object.entries(change.$inc ?? {})) {
      document[field] = (document[field] ?? 0) + amount;
    }
    for (const field of Object.keys(change.$unset ?? {})) {
      delete document[field];
    }
  };
  const matchesVerificationFilter = (filter) =>
    String(filter._id) === String(authorization._id) &&
    String(filter.targetUserId) === String(authorization.targetUserId) &&
    filter.status.$in.includes(authorization.status) &&
    filter.otpChallengeId === authorization.otpChallengeId &&
    filter.otpHash === authorization.otpHash &&
    authorization.otpExpiresAt > filter.otpExpiresAt.$gt &&
    authorization.otpFailedAttempts < filter.otpFailedAttempts.$lt &&
    authorization.cumulativeOtpFailedAttempts <
      filter.cumulativeOtpFailedAttempts.$lt;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findById", () => query(target)],
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () =>
        authorizationQuery(() => authorization)],
      [
        PasswordResetAuthorization,
        "findOneAndUpdate",
        async (filter, change) => {
          if ("otpChallengeId" in filter) {
            verificationFilter = filter;
            if (!matchesVerificationFilter(filter)) return null;
          } else {
            update = change;
          }
          applyUpdate(authorization, change);
          return { ...authorization };
        },
      ],
      [PasswordResetAuthorization, "updateOne", async (filter, change) => {
        if (
          String(filter._id) !== String(authorization._id) ||
          filter.otpDispatchAttemptId !== authorization.otpDispatchAttemptId
        ) {
          return { modifiedCount: 0 };
        }
        applyUpdate(authorization, change);
        return { modifiedCount: 1 };
      }],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await retryPasswordResetOtpDispatch({
        actor: { _id: superAdminId, userType: "superAdmin", status: "active" },
        targetUserId: targetId,
        emailSender: async (message) => {
          delivered = message;
          replacementCode = message.text.match(
            /Your six-digit verification code is (\d{6})\./,
          )?.[1];
        },
      });
      assert.equal(result.otpSendCount, 3);
      assert.equal(result.dispatchState, "accepted");
      assert.equal("otpHash" in result, false);

      await assert.rejects(
        verifyPasswordResetOtp({
          email: target.email,
          code: previousCode,
        }),
        { statusCode: 400 },
      );
      assert.equal(authorization.otpFailedAttempts, 1);

      const verified = await verifyPasswordResetOtp({
        email: target.email,
        code: replacementCode,
      });
      assert.match(verified.completionAuthorization, /^[A-Za-z0-9_-]{43}$/);
      assert.equal(authorization.status, "otpVerified");
    },
  );
  assert.notEqual(update.$set.otpHash, previousHash);
  assert.notEqual(update.$set.otpChallengeId, previousChallengeId);
  assert.notEqual(update.$set.otpDispatchAttemptId, previousDispatchAttemptId);
  assert.equal(update.$inc.otpSendCount, 1);
  assert.equal(typeof replacementCode, "string");
  assert.match(delivered.text, /Your six-digit verification code is \d{6}\./);
  assert.equal(verificationFilter.otpChallengeId, update.$set.otpChallengeId);
  assert.notEqual(verificationFilter.otpChallengeId, previousChallengeId);
  assert.ok(events.some((event) => event.eventType === "password_reset_otp_dispatch_accepted"));
  assert.ok(events.some((event) => event.eventType === "password_reset_otp_verification_failed"));
  assert.ok(events.some((event) => event.eventType === "password_reset_otp_verification_succeeded"));
});

test("successful OTP verification consumes one challenge and returns an opaque authorization", async () => {
  const target = targetUser();
  const challengeId = "reset-challenge";
  const code = "012345";
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(Date.now() + 86_400_000),
    otpChallengeId: challengeId,
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email: target.email,
      challengeId,
      code,
      key: otpKey,
    }),
    otpExpiresAt: new Date(Date.now() + 300_000),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  let update;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve(authorization);
        },
      })],
      [PasswordResetAuthorization, "findOneAndUpdate", async (_filter, change) => {
        update = change;
        return {
          ...authorization,
          completionAuthorizationExpiresAt: new Date(Date.now() + 600_000),
        };
      }],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await verifyPasswordResetOtp({
        email: target.email,
        code,
      });
      assert.match(result.completionAuthorization, /^[A-Za-z0-9_-]{43}$/);
      assert.ok(result.expiresAt instanceof Date);
    },
  );
  assert.equal(update.$set.status, "otpVerified");
  assert.equal(update.$set.activeResetTargetUserId, targetId);
  assert.equal(update.$unset.otpHash, 1);
  assert.equal(events[0].eventType, "password_reset_otp_verification_succeeded");
});

test("wrong and replayed OTP challenges are rejected without issuing completion authorization", async () => {
  const target = targetUser();
  const challengeId = "reset-challenge";
  const code = "999999";
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(Date.now() + 86_400_000),
    otpChallengeId: challengeId,
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email: target.email,
      challengeId,
      code: "012345",
      key: otpKey,
    }),
    otpExpiresAt: new Date(Date.now() + 300_000),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  const events = [];
  let failureFilter;
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve(authorization);
        },
      })],
      [PasswordResetAuthorization, "findOneAndUpdate", async (filter) => {
        failureFilter = filter;
        return {
        ...authorization,
        otpFailedAttempts: 1,
        };
      }],
      auditCreateOverride(events),
    ],
    async () => {
      await assert.rejects(
        verifyPasswordResetOtp({ email: target.email, code }),
        { statusCode: 400 },
      );
    },
  );
  assert.equal(events[0].eventType, "password_reset_otp_verification_failed");
  assert.equal(failureFilter.otpFailedAttempts.$lt, 5);
  assert.equal(failureFilter.cumulativeOtpFailedAttempts.$lt, 10);

  await withOverrides(
    [
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve({ ...authorization, otpHash: null });
        },
      })],
    ],
    async () => {
      await assert.rejects(
        verifyPasswordResetOtp({ email: target.email, code: "012345" }),
        { statusCode: 400 },
      );
    },
  );
});

test("expired OTP challenges are rejected", async () => {
  const target = targetUser();
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(Date.now() + 86_400_000),
    otpChallengeId: "expired-challenge",
    otpHash: "a".repeat(64),
    otpExpiresAt: new Date(Date.now() - 1),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  await withOverrides(
    [
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve(authorization);
        },
      })],
    ],
    async () => {
      await assert.rejects(
        verifyPasswordResetOtp({ email: target.email, code: "012345" }),
        { statusCode: 400 },
      );
    },
  );
});

test("revoked password reset authorizations cannot verify their OTP", async () => {
  const target = targetUser();
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "revoked",
    expiresAt: new Date(Date.now() + 86_400_000),
    otpChallengeId: "revoked-challenge",
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email: target.email,
      challengeId: "revoked-challenge",
      code: "012345",
      key: otpKey,
    }),
    otpExpiresAt: new Date(Date.now() + 300_000),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  let updateCalls = 0;
  await withOverrides(
    [
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", (filter) =>
        authorizationQuery(() =>
          filter.status.$in.includes(authorization.status)
            ? authorization
            : null,
        )],
      [PasswordResetAuthorization, "findOneAndUpdate", async () => {
        updateCalls += 1;
        return null;
      }],
    ],
    async () => {
      await assert.rejects(
        verifyPasswordResetOtp({ email: target.email, code: "012345" }),
        { statusCode: 400 },
      );
    },
  );
  assert.equal(updateCalls, 0);
});

test("parallel successful OTP verifications cannot both consume a challenge", async () => {
  const target = targetUser();
  const challengeId = "one-time-reset-challenge";
  const code = "012345";
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(Date.now() + 86_400_000),
    otpChallengeId: challengeId,
    otpHash: createPasswordResetOtpDigest({
      authorizationId,
      email: target.email,
      challengeId,
      code,
      key: otpKey,
    }),
    otpExpiresAt: new Date(Date.now() + 300_000),
    otpFailedAttempts: 0,
    cumulativeOtpFailedAttempts: 0,
  };
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(target)],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve(authorization);
        },
      })],
      [PasswordResetAuthorization, "findOneAndUpdate", async () => null],
    ],
    async () => {
      await assert.rejects(
        verifyPasswordResetOtp({ email: target.email, code }),
        { statusCode: 400 },
      );
    },
  );
});

test("password completion updates credentials, clears refresh token, increments auth version, and tolerates mail failure", async () => {
  const target = targetUser();
  const authorization = {
    _id: authorizationId,
    targetUserId: targetId,
    targetEmail: target.email,
    targetRole: target.userType,
    status: "authorized",
    expiresAt: new Date(Date.now() + 86_400_000),
    completionAuthorizationHash: createHashToken(completionToken),
    completionAuthorizationExpiresAt: new Date(Date.now() + 600_000),
    completionAuthorizationConsumedAt: null,
  };
  let userUpdate;
  let authorizationUpdate;
  const events = [];
  await withOverrides(
    [
      ...transactionOverrides(),
      [User, "findOne", () => query(target)],
      [User, "findOneAndUpdate", async (_filter, update) => {
        userUpdate = update;
        return { ...target, authVersion: 1, refreshToken: null };
      }],
      [PasswordResetAuthorization, "findOne", () => ({
        select() {
          return Promise.resolve(authorization);
        },
      })],
      [PasswordResetAuthorization, "findOneAndUpdate", async (_filter, update) => {
        authorizationUpdate = update;
        return { ...authorization, status: "consumed" };
      }],
      auditCreateOverride(events),
    ],
    async () => {
      const result = await completePasswordReset({
        completionAuthorization: completionToken,
        password: "new-strong-password",
        emailSender: async () => {
          throw new Error("mocked smtp rejection");
        },
      });
      assert.deepEqual(result, { passwordChanged: true });
    },
  );
  assert.equal(userUpdate.$set.refreshToken, null);
  assert.equal(userUpdate.$inc.authVersion, 1);
  assert.notEqual(userUpdate.$set.password, target.password);
  assert.equal(await comparePassword("new-strong-password", userUpdate.$set.password), true);
  assert.equal(await comparePassword("old-password", userUpdate.$set.password), false);
  assert.equal(authorizationUpdate.$set.status, "consumed");
  assert.ok(events.some((event) => event.eventType === "password_reset_completed"));
  assert.ok(events.some((event) => event.eventType === "password_reset_sessions_invalidated"));
  assert.ok(events.some((event) => event.eventType === "password_changed_notification_failed"));
});

test("legacy version-zero access tokens remain valid until a reset increments the user version", async () => {
  const originalFindById = User.findById;
  const tokenWithoutVersion = jwt.sign(
    { id: targetId, userType: "employee" },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "1m" },
  );
  const tokenVersionZero = jwt.sign(
    { id: targetId, authVersion: 0 },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: "1m" },
  );
  const legacyUser = targetUser({ authVersion: 0 });
  User.findById = () => query(legacyUser);
  try {
    for (const token of [tokenWithoutVersion, tokenVersionZero]) {
      const req = { headers: { authorization: `Bearer ${token}` } };
      await new Promise((resolve, reject) =>
        verifyAccessToken(req, {}, (error) =>
          error ? reject(error) : resolve(),
        ),
      );
    }

    User.findById = () => query(targetUser({ authVersion: 1 }));
    await assert.rejects(
      new Promise((resolve, reject) =>
        verifyAccessToken(
          { headers: { authorization: `Bearer ${tokenVersionZero}` } },
          {},
          (error) => (error ? reject(error) : resolve()),
        ),
      ),
      { statusCode: 401 },
    );
  } finally {
    User.findById = originalFindById;
  }
});

function createHashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}
