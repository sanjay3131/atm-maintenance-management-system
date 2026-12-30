# Password reset API

## Public workflow

All endpoints are under `/api/v1/auth/password-reset`.

1. `POST /request` accepts `{"email":"employee@example.test"}` and returns
   the same generic `202 {"accepted":true}` response for unknown, inactive,
   ineligible, duplicate, and eligible accounts. Eligible active Admin and
   Employee accounts create a pending workflow and persistent notifications
   for active Super Admins. This step never creates or sends an OTP.
2. A Super Admin approves or rejects the pending request through the protected
   management endpoints below. Approval starts the 24-hour authorization and
   automatically sends the initial OTP.
3. `POST /verify` accepts
   `{"email":"employee@example.test","code":"012345"}`. Success returns a
   short-lived `completionAuthorization`; verification does not create a
   session.
4. `POST /complete` accepts
   `{"completionAuthorization":"<opaque-token>","password":"...","confirmPassword":"..."}`.
   Success changes the password and returns `{"passwordChanged":true}`. The
   recipient must log in normally afterward.

Unknown, inactive, ineligible, and unapproved accounts do not receive OTP
messages. Invalid, expired, revoked, and consumed verification challenges use
the same verification error. An invitation OTP or setup token is not accepted
in this purpose-bound workflow.

The existing IP and normalized-identity rate limits remain active. An eligible
request transaction includes its pending authorization, Super Admin
notifications, and security audit entries. Notification events are emitted
only after that transaction commits.

## Protected Super Admin operations

All paths are under `/api/v1/users` and require an authenticated, active Super
Admin account. The `:id` path value is the target User MongoDB ID.

- `GET /:id/password-reset/status` reads the latest reset workflow.
- `GET /:id/password-reset/requests/:requestId` reads the matching pending
  request.
- `POST /:id/password-reset/requests/:requestId/approve` approves the matching
  pending request and dispatches the first OTP.
- `POST /:id/password-reset/requests/:requestId/reject` rejects the matching
  pending request.
- `POST /:id/password-reset/authorize` creates the separate direct
  authorization option and dispatches its first OTP. It creates no request
  notification.
- `POST /:id/password-reset/resend` sends a controlled fresh OTP after the
  cooldown for an active authorization.
- `POST /:id/password-reset/retry` retries a failed, uncertain, or interrupted
  dispatch with a fresh challenge. A still-active dispatch lease or cooldown
  returns its current state without sending.
- `POST /:id/password-reset/renew` renews the authorization for 24 hours and
  invalidates any prior OTP/completion challenge. It does not reset cumulative
  failed attempts or OTP-send count.
- `POST /:id/password-reset/revoke` revokes the active workflow.

Approval, rejection, and all state-changing operations use conditional
transitions so duplicate and concurrent actions cannot silently succeed.
Management responses never include OTPs, OTP HMACs, completion credentials,
or raw SMTP errors. `accepted` means the SMTP server accepted the message; it
does not confirm inbox delivery.

## Security limits and session handling

- Six-digit OTP, valid for five minutes.
- Authorization valid for 24 hours from approval.
- 60-second resend cooldown; at most six OTP sends per authorization.
- At most five failed attempts per challenge and ten cumulative failures.
- Completion authorization valid for ten minutes and single-use.
- OTPs use cryptographically secure randomness and a purpose-bound HMAC; only
  the HMAC is persisted. Comparisons use constant-time equality.
- Password update, refresh-token clearing, auth-version increment, workflow
  consumption, and completion audit entries share one MongoDB transaction.
  Password-change confirmation email remains best-effort after commit.
- Existing unexpired direct authorizations remain verifiable. The new workflow
  does not log the recipient in automatically.

Access tokens without an `authVersion` claim are treated as version zero for
backward compatibility. Successful reset increments the user's version and
clears the stored refresh token. The current process disconnects sockets in
the target user's room; with the in-memory Socket.IO adapter, sockets on other
backend instances may remain connected until their credentials are rejected.

## Index migration prerequisite

New request creation, approval, and direct authorization fail closed until the
reviewed active-workflow index exists. Model auto-index and auto-create are
disabled for the reset authorization collection; starting the app will not
create this index.

The required MongoDB 8.0 index is:

```js
{
  key: { activeResetTargetUserId: 1 },
  unique: true,
  partialFilterExpression: {
    activeResetTargetUserId: { $type: "objectId" }
  },
  name: "password_reset_one_active_workflow_per_user"
}
```

Run `scripts/migratePasswordResetWorkflowIndex.js --help` for the guarded
dry-run, apply, and rollback invocations. Before apply: verify the explicit
target database, take a backup, pause password-reset writes, inspect stale and
malformed records, review the existing authorization index definitions, and
resolve duplicate targets. The read-only dry run inventories collection
indexes, checks the legacy authorized-only index definition, and reports
stale, duplicate, malformed, and marker-backfill records. Apply expires stale active
authorizations with audit entries, backfills active markers, then creates and
verifies the unique index. The old authorized-only index and terminal history
are retained. Rollback requires paused writes and a backup, refuses while
pending or OTP-verified workflows exist, and drops only the new index; retained
markers and audit/history records are not removed. Do not enable request
creation until the index has been verified.

No migration or database connection is performed by the application tests.
