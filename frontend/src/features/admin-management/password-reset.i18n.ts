import {
  readSavedLanguagePreference,
  type EmployeeLanguage,
} from "@/features/employee-portal/i18n";

interface PasswordResetCopy {
  accountSecurity: string;
  inactive: string;
  checking: string;
  loadFailed: string;
  retry: string;
  pendingTitle: string;
  requestedBy: (name: string) => string;
  requestedAt: string;
  employeeCode: string;
  pendingApproval: string;
  approve: string;
  reject: string;
  noPending: string;
  directDescription: string;
  directAction: string;
  directTitle: string;
  directConfirmation: string;
  approveTitle: string;
  approveConfirmation: string;
  rejectTitle: string;
  rejectConfirmation: string;
  approved: string;
  dispatching: string;
  accepted: string;
  acceptedNotice: string;
  failed: string;
  uncertain: string;
  dispatchUnknown: string;
  retryExplanation: string;
  retrySend: string;
  retrying: string;
  resend: string;
  resending: string;
  cooldown: (time: string) => string;
  authorizationExpires: string;
  otpExpires: string;
  otpExpired: string;
  sendsRemaining: (count: number) => string;
  verificationAttemptsRemaining: (count: number) => string;
  otpVerified: string;
  completed: string;
  rejected: string;
  revoked: string;
  expired: string;
  notAuthorized: string;
  authorizationDescription: string;
  authorize: string;
  authorizeTitle: string;
  authorizeConfirmation: string;
  renew: string;
  renewTitle: string;
  renewConfirmation: string;
  revoke: string;
  revokeTitle: string;
  revokeConfirmation: string;
  authorizedAt: string;
  cancel: string;
  updating: string;
  authorizeDone: string;
  renewDone: string;
  revokeDone: string;
  approveDone: string;
  rejectDone: string;
  actionFailed: string;
  roleAdmin: string;
  roleEmployee: string;
}

const copy = {
  en: {
    accountSecurity: "Account security",
    inactive: "Password reset is available only for active Admin and Employee accounts.",
    checking: "Checking password reset status…",
    loadFailed: "Password reset status could not be loaded.",
    retry: "Retry",
    pendingTitle: "Password Reset Requested",
    requestedBy: (name: string) => `Requested by ${name}`,
    requestedAt: "Requested at",
    employeeCode: "Employee code",
    pendingApproval: "Pending Super Admin approval",
    approve: "Authorize & Send OTP",
    reject: "Reject Request",
    noPending: "No pending password reset request.",
    directDescription:
      "You can initiate a separate reset as Super Admin. The backend will automatically dispatch an OTP email; this does not create a pending-request notification.",
    directAction: "Initiate password reset",
    directTitle: "Initiate a password reset?",
    directConfirmation:
      "This directly authorizes the reset and automatically sends a new OTP to the account’s registered email. No pending request will be created. You cannot view or choose the recipient’s password.",
    approveTitle: "Authorize this reset request?",
    approveConfirmation:
      "Approval authorizes the reset and immediately asks the email service to send an OTP. SMTP acceptance does not confirm inbox delivery.",
    rejectTitle: "Reject this reset request?",
    rejectConfirmation:
      "The pending request will be rejected. The recipient will need to submit a new request if they still need a reset.",
    approved: "Password reset authorized",
    dispatching: "Email dispatch in progress",
    accepted: "OTP email accepted for sending",
    acceptedNotice:
      "The email service accepted the message. This does not confirm delivery to the recipient’s inbox.",
    failed: "Email dispatch failed",
    uncertain: "Email dispatch outcome is uncertain",
    dispatchUnknown: "Email dispatch status is not available.",
    retryExplanation:
      "Retrying issues a new OTP and invalidates the previous code.",
    retrySend: "Retry Send OTP",
    retrying: "Retrying…",
    resend: "Resend OTP",
    resending: "Sending…",
    cooldown: (time: string) => `Available in ${time}`,
    authorizationExpires: "Authorization expires",
    otpExpires: "OTP expires",
    otpExpired: "The OTP has expired.",
    sendsRemaining: (count: number) => `${count} OTP sends remaining`,
    verificationAttemptsRemaining: (count: number) =>
      `${count} verification attempts remaining`,
    otpVerified:
      "OTP verified. Password completion is in progress; reset actions are disabled.",
    completed: "Password reset completed",
    rejected: "Password reset request rejected",
    revoked: "Password reset authorization revoked",
    expired: "Password reset authorization expired",
    notAuthorized: "Password reset not authorized",
    authorizationDescription:
      "Direct authorization is separate from a recipient-submitted request. The backend sends the OTP automatically; it does not change the password.",
    authorize: "Authorize password reset",
    authorizeTitle: "Authorize password reset?",
    authorizeConfirmation:
      "This starts a direct password reset and automatically dispatches an OTP email. It does not create a pending-request notification or change the password.",
    renew: "Renew authorization",
    renewTitle: "Renew password reset authorization?",
    renewConfirmation:
      "Renewal extends the authorization and invalidates the current OTP and completion challenge.",
    revoke: "Revoke authorization",
    revokeTitle: "Revoke password reset authorization?",
    revokeConfirmation:
      "Revocation prevents the recipient from completing this password reset.",
    authorizedAt: "Authorized at",
    cancel: "Cancel",
    updating: "Updating…",
    authorizeDone: "Password reset authorized; OTP dispatch started.",
    renewDone: "Password reset authorization renewed.",
    revokeDone: "Password reset authorization revoked.",
    approveDone: "Request approved; OTP dispatch started.",
    rejectDone: "Password reset request rejected.",
    actionFailed: "The password reset action could not be completed.",
    roleAdmin: "Admin",
    roleEmployee: "Employee",
  },
  ta: {
    accountSecurity: "கணக்கு பாதுகாப்பு",
    inactive: "செயலில் உள்ள நிர்வாகி மற்றும் பணியாளர் கணக்குகளுக்கு மட்டுமே கடவுச்சொல் மீட்டமைப்பு கிடைக்கும்.",
    checking: "கடவுச்சொல் மீட்டமைப்பு நிலை சரிபார்க்கப்படுகிறது…",
    loadFailed: "கடவுச்சொல் மீட்டமைப்பு நிலையைப் பெற முடியவில்லை.",
    retry: "மீண்டும் முயலவும்",
    pendingTitle: "கடவுச்சொல் மீட்டமைப்பு கோரிக்கை",
    requestedBy: (name: string) => `${name} கோரிக்கை சமர்ப்பித்துள்ளார்`,
    requestedAt: "கோரிக்கை நேரம்",
    employeeCode: "பணியாளர் குறியீடு",
    pendingApproval: "சூப்பர் அட்மின் அனுமதிக்காக காத்திருக்கிறது",
    approve: "அனுமதித்து OTP அனுப்பவும்",
    reject: "கோரிக்கையை நிராகரிக்கவும்",
    noPending: "நிலுவையில் கடவுச்சொல் மீட்டமைப்பு கோரிக்கை இல்லை.",
    directDescription:
      "சூப்பர் அட்மினாக தனியாக மீட்டமைப்பைத் தொடங்கலாம். பின்தள அமைப்பு தானாக OTP மின்னஞ்சலை அனுப்பும்; இது நிலுவை கோரிக்கை அறிவிப்பை உருவாக்காது.",
    directAction: "கடவுச்சொல் மீட்டமைப்பைத் தொடங்கவும்",
    directTitle: "கடவுச்சொல் மீட்டமைப்பைத் தொடங்கவா?",
    directConfirmation:
      "இது நேரடியாக மீட்டமைப்பை அனுமதித்து, கணக்கின் பதிவு செய்யப்பட்ட மின்னஞ்சலுக்கு புதிய OTP-ஐ தானாக அனுப்பும். நிலுவை கோரிக்கை உருவாகாது. பெறுநரின் கடவுச்சொல்லை நீங்கள் பார்க்கவோ தேர்வு செய்யவோ முடியாது.",
    approveTitle: "இந்த மீட்டமைப்பு கோரிக்கையை அனுமதிக்கவா?",
    approveConfirmation:
      "அனுமதித்ததும் மீட்டமைப்பு செயல்படுத்தப்பட்டு, OTP அனுப்ப மின்னஞ்சல் சேவைக்கு கோரப்படும். SMTP ஏற்றுக்கொண்டது என்பது இன்பாக்ஸில் சேர்ந்ததற்கான உறுதி அல்ல.",
    rejectTitle: "இந்த மீட்டமைப்பு கோரிக்கையை நிராகரிக்கவா?",
    rejectConfirmation:
      "நிலுவை கோரிக்கை நிராகரிக்கப்படும். மீட்டமைப்பு தேவைப்பட்டால் பெறுநர் புதிய கோரிக்கையைச் சமர்ப்பிக்க வேண்டும்.",
    approved: "கடவுச்சொல் மீட்டமைப்பு அனுமதிக்கப்பட்டது",
    dispatching: "மின்னஞ்சல் அனுப்பப்படுகிறது",
    accepted: "OTP மின்னஞ்சல் அனுப்புவதற்காக ஏற்றுக்கொள்ளப்பட்டது",
    acceptedNotice:
      "மின்னஞ்சல் சேவை செய்தியை ஏற்றுக்கொண்டது. பெறுநரின் இன்பாக்ஸில் சேர்ந்தது என இது உறுதிப்படுத்தாது.",
    failed: "மின்னஞ்சல் அனுப்புதல் தோல்வியடைந்தது",
    uncertain: "மின்னஞ்சல் அனுப்பிய நிலை உறுதியற்றது",
    dispatchUnknown: "மின்னஞ்சல் அனுப்பும் நிலை கிடைக்கவில்லை.",
    retryExplanation:
      "மீண்டும் முயற்சித்தால் புதிய OTP உருவாகி முந்தைய குறியீடு செல்லாது.",
    retrySend: "OTP அனுப்ப மீண்டும் முயற்சிக்கவும்",
    retrying: "மீண்டும் முயற்சிக்கிறது…",
    resend: "OTP மீண்டும் அனுப்பவும்",
    resending: "அனுப்புகிறது…",
    cooldown: (time: string) => `${time} கழித்து கிடைக்கும்`,
    authorizationExpires: "அனுமதி காலாவதி",
    otpExpires: "OTP காலாவதி",
    otpExpired: "OTP காலாவதியானது.",
    sendsRemaining: (count: number) => `${count} OTP அனுப்பும் முயற்சிகள் மீதம்`,
    verificationAttemptsRemaining: (count: number) =>
      `${count} குறியீடு உறுதிப்படுத்தும் முயற்சிகள் மீதம்`,
    otpVerified:
      "OTP உறுதிப்படுத்தப்பட்டது. கடவுச்சொல் நிறைவு நடைபெறுகிறது; மீட்டமைப்பு செயல்கள் முடக்கப்பட்டுள்ளன.",
    completed: "கடவுச்சொல் மீட்டமைக்கப்பட்டது",
    rejected: "கடவுச்சொல் மீட்டமைப்பு கோரிக்கை நிராகரிக்கப்பட்டது",
    revoked: "கடவுச்சொல் மீட்டமைப்பு அனுமதி ரத்து செய்யப்பட்டது",
    expired: "கடவுச்சொல் மீட்டமைப்பு அனுமதி காலாவதியானது",
    notAuthorized: "கடவுச்சொல் மீட்டமைப்பு அனுமதிக்கப்படவில்லை",
    authorizationDescription:
      "நேரடி அனுமதி என்பது பயனர் சமர்ப்பித்த கோரிக்கையிலிருந்து தனியானது. பின்தள அமைப்பு OTP-ஐ தானாக அனுப்பும்; கடவுச்சொல்லை மாற்றாது.",
    authorize: "கடவுச்சொல் மீட்டமைப்பை அனுமதிக்கவும்",
    authorizeTitle: "கடவுச்சொல் மீட்டமைப்பை அனுமதிக்கவா?",
    authorizeConfirmation:
      "இது நேரடி மீட்டமைப்பைத் தொடங்கி OTP மின்னஞ்சலை தானாக அனுப்பும். நிலுவை கோரிக்கை அறிவிப்பை உருவாக்காது; கடவுச்சொல்லையும் மாற்றாது.",
    renew: "அனுமதியைப் புதுப்பிக்கவும்",
    renewTitle: "கடவுச்சொல் மீட்டமைப்பு அனுமதியைப் புதுப்பிக்கவா?",
    renewConfirmation:
      "புதுப்பித்தால் அனுமதி நீட்டிக்கப்பட்டு தற்போதைய OTP மற்றும் நிறைவு குறியீடு செல்லாது.",
    revoke: "அனுமதியை ரத்து செய்யவும்",
    revokeTitle: "கடவுச்சொல் மீட்டமைப்பு அனுமதியை ரத்து செய்யவா?",
    revokeConfirmation:
      "ரத்து செய்தால் பெறுநர் இந்த மீட்டமைப்பை நிறைவு செய்ய முடியாது.",
    authorizedAt: "அனுமதிக்கப்பட்ட நேரம்",
    cancel: "ரத்துசெய்",
    updating: "புதுப்பிக்கிறது…",
    authorizeDone: "கடவுச்சொல் மீட்டமைப்பு அனுமதிக்கப்பட்டது; OTP அனுப்புதல் தொடங்கியது.",
    renewDone: "கடவுச்சொல் மீட்டமைப்பு அனுமதி புதுப்பிக்கப்பட்டது.",
    revokeDone: "கடவுச்சொல் மீட்டமைப்பு அனுமதி ரத்து செய்யப்பட்டது.",
    approveDone: "கோரிக்கை அனுமதிக்கப்பட்டது; OTP அனுப்புதல் தொடங்கியது.",
    rejectDone: "கடவுச்சொல் மீட்டமைப்பு கோரிக்கை நிராகரிக்கப்பட்டது.",
    actionFailed: "கடவுச்சொல் மீட்டமைப்பு செயலை நிறைவு செய்ய முடியவில்லை.",
    roleAdmin: "நிர்வாகி",
    roleEmployee: "பணியாளர்",
  },
} satisfies Record<EmployeeLanguage, PasswordResetCopy>;

export const getPasswordResetCopy = (
  language: EmployeeLanguage = readSavedLanguagePreference(),
) => copy[language];
