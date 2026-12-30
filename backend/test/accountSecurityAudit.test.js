import assert from "node:assert/strict";
import test from "node:test";
import ApiError from "../src/utils/ApiError.js";
import AccountSecurityAudit from "../src/modules/users/accountSecurityAudit.model.js";
import { appendAccountSecurityAuditEvent } from "../src/modules/users/accountSecurityAudit.service.js";

test("account security audit rejects secret-bearing metadata", async () => {
  for (const metadata of [
    { otp: "123456" },
    { invitationToken: "token-value" },
    { setupAuthorization: "authorization-value" },
  ]) {
    await assert.rejects(
      appendAccountSecurityAuditEvent({
        eventType: "invitation_created",
        metadata,
      }),
      (error) => error instanceof ApiError && error.statusCode === 400,
    );
  }
});

test("account security audit appends validated safe metadata", async () => {
  const originalCreate = AccountSecurityAudit.create;
  let inserted;
  AccountSecurityAudit.create = async (events) => {
    inserted = events[0];
    return [inserted];
  };

  try {
    const result = await appendAccountSecurityAuditEvent({
      actorId: "actor-id",
      eventType: "invitation_created",
      metadata: { role: "employee", sendCount: 1 },
    });

    assert.deepEqual(result, inserted);
    assert.equal(inserted.actorId, "actor-id");
    assert.deepEqual(inserted.metadata, { role: "employee", sendCount: 1 });
  } finally {
    AccountSecurityAudit.create = originalCreate;
  }
});
