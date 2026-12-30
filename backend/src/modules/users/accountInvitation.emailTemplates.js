const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const layout = (title, content) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;background:#f2f5f8;color:#182a3a;font-family:Arial,Helvetica,sans-serif">
    <div style="max-width:600px;margin:0 auto;padding:32px 18px">
      <div style="background:#102d4b;padding:22px 24px;color:#fff">
        <strong style="font-size:18px;letter-spacing:.03em">ATM MANAGEMENT SYSTEM</strong>
        <div style="font-size:13px;margin-top:6px;color:#d9e8f4">Senthur Engineering</div>
      </div>
      <main style="background:#fff;padding:28px 24px;line-height:1.55">
        ${content}
      </main>
      <p style="font-size:12px;color:#526477;margin:18px 4px">
        This is an automated account security message from Senthur Engineering.
      </p>
    </div>
  </body>
</html>`;

export const accountSetupInvitationEmail = ({
  firstName,
  role,
  setupUrl,
  expiresAt,
}) => {
  const displayName = escapeHtml(firstName);
  const expiry = new Date(expiresAt).toUTCString();
  const safeUrl = escapeHtml(setupUrl);
  return {
    subject: "Set up your ATM Management System account",
    text: `Hello ${firstName},\n\nYou have been invited to set up an ${role} account for the ATM Management System. Open this trusted link to verify your email and choose your own password:\n${setupUrl}\n\nThis invitation expires at ${expiry}. If you were not expecting this invitation, you can ignore this message.`,
    html: layout(
      "Account setup invitation",
      `<h1 style="font-size:24px;line-height:1.25">Set up your account</h1>
      <p>Hello ${displayName},</p>
      <p>You have been invited to join the ATM Management System as an ${escapeHtml(role)}. Verify your email and choose your own password to finish setup.</p>
      <p style="margin:26px 0"><a href="${safeUrl}" style="display:inline-block;background:#1769aa;color:#fff;padding:13px 20px;text-decoration:none;font-weight:bold">Continue account setup</a></p>
      <p>This invitation expires at ${escapeHtml(expiry)}. Do not share verification codes with anyone. If you were not expecting this invitation, ignore this message.</p>`,
    ),
  };
};

export const accountVerificationOtpEmail = ({ firstName, code }) => ({
  subject: "Your ATM Management System verification code",
  text: `Hello ${firstName},\n\nYour email verification code is ${code}. It expires in 5 minutes. Do not share this code with anyone, including anyone claiming to be from Senthur Engineering. If you did not request it, ignore this message.`,
  html: layout(
    "Email verification code",
    `<h1 style="font-size:24px;line-height:1.25">Verify your email</h1>
    <p>Hello ${escapeHtml(firstName)},</p>
    <p>Enter this code to continue setting up your account:</p>
    <p style="font-size:30px;font-weight:bold;letter-spacing:8px;color:#1769aa">${escapeHtml(code)}</p>
    <p>This code expires in 5 minutes. Do not share it with anyone, including anyone claiming to be from Senthur Engineering.</p>`,
  ),
});

export const accountActivatedEmail = ({ firstName, loginUrl }) => ({
  subject: "Your ATM Management System account is ready",
  text: `Hello ${firstName},\n\nYour account setup is complete and your account is ready to use. Sign in here: ${loginUrl}\n\nIf you did not request this account, contact your organization administrator.`,
  html: layout(
    "Account ready",
    `<h1 style="font-size:24px;line-height:1.25">Your account is ready</h1>
    <p>Hello ${escapeHtml(firstName)},</p>
    <p>Your account setup is complete and your account is ready to use.</p>
    <p style="margin:26px 0"><a href="${escapeHtml(loginUrl)}" style="display:inline-block;background:#1769aa;color:#fff;padding:13px 20px;text-decoration:none;font-weight:bold">Sign in</a></p>
    <p>If you did not request this account, contact your organization administrator.</p>`,
  ),
});

export const passwordResetOtpEmail = ({ firstName, code, verificationUrl }) => {
  const displayName = escapeHtml(firstName);
  const safeCode = escapeHtml(code);
  const safeUrl = escapeHtml(verificationUrl);
  return {
    subject: "Password Reset Approved — ATM Maintenance Management System",
    text: `Hello ${firstName},\n\nA Super Admin approved a password reset for your ATM Maintenance Management System account.\n\nYour six-digit verification code is ${code}. It expires in 5 minutes.\n\nContinue at this trusted password reset page:\n${verificationUrl}\n\nDo not share this code with anyone. If you did not request this reset, contact your Super Admin immediately.`,
    html: layout(
      "Password reset approved",
      `<h1 style="font-size:24px;line-height:1.25">Password reset approved</h1>
      <p>Hello ${displayName},</p>
      <p>A Super Admin approved a password reset for your ATM Maintenance Management System account.</p>
      <p>Enter this six-digit verification code:</p>
      <p style="font-size:30px;font-weight:bold;letter-spacing:8px;color:#1769aa">${safeCode}</p>
      <p>This code expires in 5 minutes. Do not share it with anyone, including anyone claiming to be from Senthur Engineering.</p>
      <p style="margin:26px 0"><a href="${safeUrl}" style="display:inline-block;background:#1769aa;color:#fff;padding:13px 20px;text-decoration:none;font-weight:bold">Continue password reset</a></p>
      <p>If you did not request this reset, contact your Super Admin immediately.</p>`,
    ),
  };
};

export const passwordChangedEmail = ({ firstName }) => ({
  subject: "Your ATM Management System password was changed",
  text: `Hello ${firstName},\n\nThe password for your ATM Management System account was changed. You will need to sign in again with your new password.\n\nIf you did not expect this change, contact your Super Admin immediately.`,
  html: layout(
    "Password changed",
    `<h1 style="font-size:24px;line-height:1.25">Your password was changed</h1>
    <p>Hello ${escapeHtml(firstName)},</p>
    <p>The password for your ATM Management System account was changed. Sign in again using your new password.</p>
    <p>If you did not expect this change, contact your Super Admin immediately.</p>`,
  ),
});
