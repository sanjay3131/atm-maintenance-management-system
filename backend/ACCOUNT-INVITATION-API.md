# Account invitation API

The verified invitation workflow creates new Admin and Employee accounts. It
does not create an authenticated session. Creator endpoints use the existing
Bearer access token; recipient endpoints are public and rate-limited.

## Creator endpoints

All creator endpoints are under `/api/v1/users/invitations`.

- `POST /api/v1/users/invitations` stages an invitation and emails a setup
  link. A Super Admin may invite an Admin or Employee. An Admin may invite an
  Employee only.
- `GET /api/v1/users/invitations?page=1&limit=20` lists invitations the caller
  may manage.
- `GET /api/v1/users/invitations/:id` returns safe status fields.
- `POST /api/v1/users/invitations/:id/resend` resends a pending invitation or
  recovers an eligible historical `activation_pending` account.
- `POST /api/v1/users/invitations/:id/revoke` revokes a pending or verified
  invitation. It cannot revoke an account after password setup has completed.

An Employee invitation uses the current user-wizard employment fields. The
creator must not submit a password:

```json
{
  "role": "employee",
  "user": {
    "firstName": "Asha",
    "lastName": "Kumar",
    "email": "asha@example.test",
    "phoneNumber": "5550101000"
  },
  "employee": {
    "designation": "ATM Technician",
    "department": "Field Service",
    "joiningDate": "2026-01-15",
    "effectiveExitDate": null,
    "employmentType": "full-time",
    "districtIds": [],
    "assignedAtmIds": [],
    "regionIds": [],
    "supervisorId": null,
    "salary": 0
  }
}
```

An Admin invitation uses `"role": "admin"` and the same `user` object, without
`employee`. Creation returns only an invitation id, email, role, status and
timestamps. Invitation and setup tokens, OTP values and password data are not
included in creator responses.

## Recipient endpoints

All recipient endpoints are under `/api/v1/auth/invitations`.

1. The invitation email links to the configured frontend route with the opaque
   invitation token in the URL fragment. The frontend should read that fragment
   and submit the token in a JSON body; it must not move the token into a URL
   query string.
2. `POST /api/v1/auth/invitations/validate` with `{"token":"..."}` returns the
   role, expiration and masked email.
3. `POST /api/v1/auth/invitations/otp/request` with `{"token":"..."}` returns
   the same generic accepted response for valid and invalid invitations.
4. `POST /api/v1/auth/invitations/otp/verify` with
   `{"token":"...","code":"123456"}` returns a short-lived,
   single-use `setupAuthorization`. This does not log the recipient in.
5. `POST /api/v1/auth/invitations/complete` accepts
   `{"authorization":"...","password":"...","confirmPassword":"..."}`. It
   accepts no role or employment fields and creates no session.

The User and, for Employee invitations, profile are created as active in the
same MongoDB transaction that consumes setup authorization, marks the verified
email, completes the invitation, and writes the setup and activation audit
events. A confirmation email is attempted only after that transaction commits.
Its delivery is best-effort: failure is recorded without deactivating the
account, restoring setup authorization, or preventing login. It is not a
prerequisite for activation, and the application does not run unbounded
confirmation-email retries.

Existing `activation_pending` records are not activated automatically. An
authorized Admin may recover an eligible Employee account they invited, and a
Super Admin may recover eligible Admin or Employee accounts regardless of
whether the original inviter still exists. Recovery requires the consumed
setup authorization and completion timestamps, a verified email, the existing
inactive User with a password hash, and the correctly linked inactive Employee
profile where applicable. Recovery is transactional and audited; it does not
create a second User or Employee. Ineligible, revoked, or unverified records
remain inactive. No migration or database record rewrite is required.

Verification codes expire after five minutes, resend is limited to once per 60
seconds, each invitation allows at most six code sends and ten cumulative
failed attempts, and a challenge allows at most five failed attempts. The
password-setup authorization expires after ten minutes.

## Legacy endpoint transition

- `POST /api/v1/users/create-employee` and Employee requests to
  `POST /api/v1/users/wizard` now return `409`; they cannot create unverified
  Employee accounts.
- `PUT /api/v1/users/:id/assign-role` cannot assign Admin, Employee or
  Super Admin. New Admin and Employee accounts must use invitations.
- Supervisor and Customer creation flows remain on their existing endpoints.
- The existing Employee wizard frontend still submits a creator-entered
  password and expects immediate creation. It must be updated in a later
  frontend checkpoint to use the invitation contract above; until then its
  Employee-create action is intentionally unavailable. Existing Employee
  accounts and profiles are not changed.

## Environment and deployment

Configure `ACCOUNT_SETUP_URL` to the trusted frontend origin (HTTPS in
production). The backend never builds links from the request `Host` header.
`ACCOUNT_INVITATION_TTL_HOURS` defaults to 24 and accepts values from 1 through
168. The dedicated `OTP_HMAC_SECRET` must be available through the existing
private local environment loader or the production environment. Local
development loads backend settings from
`~/.config/atm-management/backend.env` (mode `0600`) before dependent modules
initialize; the existing `otp.env` remains a separate fallback. Process
environment values take precedence. Production uses process environment only
and does not read a developer home directory or repository `.env` file.

The pending-invitation and audit schemas declare their required indexes and
are registered with the existing database index initializer. No migration or
production database operation is part of this change. Before rollout, confirm
that the target MongoDB deployment supports transactions and that the
initializer creates the partial unique indexes for open invitation emails,
phone numbers and token hashes.
