import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { readSavedLanguagePreference, STORAGE_KEY, type EmployeeLanguage } from "@/features/employee-portal/i18n";

export type PublicTranslationKey =
  | "brandSubtitle"
  | "languageSwitchToTamil"
  | "languageSwitchToEnglish"
  | "loginTitle"
  | "loginSubtitle"
  | "emailAddress"
  | "emailPlaceholder"
  | "password"
  | "passwordPlaceholder"
  | "forgotPassword"
  | "login"
  | "loggingIn"
  | "loginFailed"
  | "invalidCredentials"
  | "loginNetworkError"
  | "loginServiceUnavailable"
  | "loginRateLimited"
  | "accountBlocked"
  | "accountDeactivated"
  | "unknownRole"
  | "checkingSession"
  | "retry"
  | "retrying"
  | "accountSetup"
  | "validatingInvitation"
  | "invitationMissing"
  | "invitationInvalid"
  | "invitationRevoked"
  | "invitationConsumed"
  | "invitationNetworkError"
  | "existingSession"
  | "sendOtp"
  | "sendingOtp"
  | "verifyEmail"
  | "otpRequested"
  | "enterOtp"
  | "otpInstruction"
  | "otpExpiresIn"
  | "invalidOtp"
  | "otpExpired"
  | "verifyOtp"
  | "verifying"
  | "resendOtp"
  | "resendIn"
  | "createPassword"
  | "confirmPassword"
  | "newPassword"
  | "passwordRequirement"
  | "passwordMismatch"
  | "creatingAccount"
  | "accountReady"
  | "accountActivated"
  | "accountReadyInstruction"
  | "accountRecoveryNeeded"
  | "accountRecoveryInstruction"
  | "backToLogin"
  | "goToLogin"
  | "tryAgain"
  | "resetPassword"
  | "resetPasswordSubtitle"
  | "registeredEmail"
  | "resetRequestGeneric"
  | "resetRequesting"
  | "resetOtpInstruction"
  | "changePassword"
  | "changingPassword"
  | "passwordChanged"
  | "passwordChangedInstruction"
  | "resetAuthorizationNotice"
  | "forgotPasswordTitle"
  | "requestReset"
  | "requestResetting"
  | "haveCode"
  | "requestSubmitted"
  | "awaitingApproval"
  | "awaitingApprovalInstructions"
  | "verifyCode"
  | "verifyCodeInstruction"
  | "codeValidity"
  | "replacementCodeInstruction"
  | "emailRequiredForCode"
  | "invalidEmail"
  | "passwordStepTitle"
  | "passwordResetCompleted"
  | "passwordResetCompletedInstruction"
  | "resetRequestFailed"
  | "codeVerificationFailed"
  | "backToPreviousStep";

const english: Record<PublicTranslationKey, string> = {
  brandSubtitle: "ATM MAINTENANCE MANAGEMENT",
  languageSwitchToTamil: "தமிழில்",
  languageSwitchToEnglish: "English",
  loginTitle: "Welcome back",
  loginSubtitle: "Sign in to your workspace",
  emailAddress: "Email address",
  emailPlaceholder: "Enter your email",
  password: "Password",
  passwordPlaceholder: "Enter your password",
  forgotPassword: "Forgot password?",
  login: "Login",
  loggingIn: "Logging in...",
  loginFailed: "Unable to sign in. Please try again.",
  invalidCredentials: "Invalid email or password.",
  loginNetworkError: "Unable to connect. Check your connection and try again.",
  loginServiceUnavailable: "Sign-in is temporarily unavailable. Please try again later.",
  loginRateLimited: "Too many login attempts. Please wait before trying again.",
  accountBlocked: "Your account has been blocked.",
  accountDeactivated: "Your account has been deactivated.",
  unknownRole: "Unknown user role.",
  checkingSession: "Checking your saved session...",
  retry: "Retry",
  retrying: "Retrying...",
  accountSetup: "Account setup",
  validatingInvitation: "Validating invitation...",
  invitationMissing: "This account setup link is missing its invitation token.",
  invitationInvalid: "This invitation is invalid.",
  invitationRevoked: "This invitation has been revoked.",
  invitationConsumed: "This invitation has already been used.",
  invitationNetworkError: "The invitation could not be validated. Check your connection and try again.",
  existingSession: "An account is already signed in. Continue only if this setup belongs to you.",
  sendOtp: "Send OTP",
  sendingOtp: "Sending OTP...",
  verifyEmail: "Verify email",
  otpRequested: "Enter the verification code sent to your email.",
  enterOtp: "Enter OTP",
  otpInstruction: "Enter the six-digit code sent to",
  otpExpiresIn: "The code expires in five minutes.",
  invalidOtp: "Invalid OTP",
  otpExpired: "OTP expired",
  verifyOtp: "Verify OTP",
  verifying: "Verifying...",
  resendOtp: "Resend OTP",
  resendIn: "Resend in",
  createPassword: "Create password",
  confirmPassword: "Confirm password",
  newPassword: "New password",
  passwordRequirement: "Use at least 8 characters.",
  passwordMismatch: "Passwords do not match.",
  creatingAccount: "Creating account...",
  accountReady: "Account ready",
  accountActivated: "Account activated",
  accountReadyInstruction: "Your account is active and ready for login.",
  accountRecoveryNeeded: "Account recovery needed",
  accountRecoveryInstruction: "Verified setup was recorded, but this older account is still inactive. Contact an administrator.",
  backToLogin: "Back to login",
  goToLogin: "Go to login",
  tryAgain: "Try again",
  resetPassword: "Reset password",
  resetPasswordSubtitle: "Enter your registered email to submit a password reset request.",
  registeredEmail: "Registered email",
  resetRequestGeneric: "If your account is eligible, a verification code will be sent after Super Admin approval.",
  resetRequesting: "Requesting...",
  resetOtpInstruction: "Enter the six-digit code sent to",
  changePassword: "Change password",
  changingPassword: "Changing password...",
  passwordChanged: "Password changed",
  passwordChangedInstruction: "Previous sessions are invalidated. Sign in with your new password.",
  resetAuthorizationNotice: "Password reset is available only after a Super Admin authorizes it.",
  forgotPasswordTitle: "Forgot Password",
  requestReset: "Submit",
  requestResetting: "Submitting...",
  haveCode: "I Have a Code",
  requestSubmitted: "Request submitted",
  awaitingApproval: "Your request has been submitted. If your account is eligible, a verification code will be sent to your registered email after Super Admin approval.",
  awaitingApprovalInstructions: "A verification code is not sent until the request is approved.",
  verifyCode: "Verify Code",
  verifyCodeInstruction: "Enter the six-digit verification code sent to your registered email.",
  codeValidity: "The verification code is valid for five minutes.",
  replacementCodeInstruction: "To request a replacement code, contact your Super Admin. Only a Super Admin can authorize another code.",
  emailRequiredForCode: "Enter the email address registered to your account.",
  invalidEmail: "Enter a valid email address.",
  passwordStepTitle: "Create a new password",
  passwordResetCompleted: "Password reset successful",
  passwordResetCompletedInstruction: "Your password has been changed. Sign in using your new password.",
  resetRequestFailed: "The request could not be submitted. Check your connection and try again.",
  codeVerificationFailed: "The code could not be verified. Check it and try again.",
  backToPreviousStep: "Back",
};

const tamil: Record<PublicTranslationKey, string> = {
  brandSubtitle: "ATM பராமரிப்பு மேலாண்மை",
  languageSwitchToTamil: "தமிழ்",
  languageSwitchToEnglish: "English",
  loginTitle: "மீண்டும் வருக",
  loginSubtitle: "உங்கள் பணியிடத்திற்குள் உள்நுழையவும்",
  emailAddress: "மின்னஞ்சல் முகவரி",
  emailPlaceholder: "மின்னஞ்சலை உள்ளிடவும்",
  password: "கடவுச்சொல்",
  passwordPlaceholder: "கடவுச்சொல்லை உள்ளிடவும்",
  forgotPassword: "கடவுச்சொல் மறந்துவிட்டதா?",
  login: "உள்நுழையவும்",
  loggingIn: "உள்நுழைகிறது...",
  loginFailed: "உள்நுழைய முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
  invalidCredentials: "மின்னஞ்சல் முகவரி அல்லது கடவுச்சொல் தவறானது.",
  loginNetworkError: "இணைக்க முடியவில்லை. உங்கள் இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
  loginServiceUnavailable: "உள்நுழைவு சேவை தற்காலிகமாக கிடைக்கவில்லை. பின்னர் மீண்டும் முயற்சிக்கவும்.",
  loginRateLimited: "பல உள்நுழைவு முயற்சிகள் செய்யப்பட்டுள்ளன. சிறிது நேரம் கழித்து முயற்சிக்கவும்.",
  accountBlocked: "உங்கள் கணக்கு தடுக்கப்பட்டுள்ளது.",
  accountDeactivated: "உங்கள் கணக்கு செயலிழக்கச் செய்யப்பட்டுள்ளது.",
  unknownRole: "அறியப்படாத பயனர் வகை.",
  checkingSession: "உங்கள் தற்போதைய அமர்வைச் சரிபார்க்கிறது...",
  retry: "மீண்டும் முயற்சிக்கவும்",
  retrying: "மீண்டும் முயற்சிக்கிறது...",
  accountSetup: "கணக்கை அமைக்கவும்",
  validatingInvitation: "அழைப்பைச் சரிபார்க்கிறது...",
  invitationMissing: "இந்தக் கணக்கு அமைப்பு இணைப்பில் அழைப்பு குறியீடு இல்லை.",
  invitationInvalid: "இந்த அழைப்பு தவறானது.",
  invitationRevoked: "இந்த அழைப்பு ரத்துசெய்யப்பட்டது.",
  invitationConsumed: "இந்த அழைப்பின் பயன்பாடு முடிந்துவிட்டது.",
  invitationNetworkError: "அழைப்பைச் சரிபார்க்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  existingSession: "மற்றொரு கணக்கு உள்நுழைந்துள்ளது. இந்த அமைப்பு உங்களுடையதெனில் மட்டும் தொடரவும்.",
  sendOtp: "OTP அனுப்பவும்",
  sendingOtp: "OTP அனுப்புகிறது...",
  verifyEmail: "மின்னஞ்சலை உறுதிப்படுத்தவும்",
  otpRequested: "மின்னஞ்சலுக்கு அனுப்பிய உறுதிப்படுத்தும் குறியீட்டை உள்ளிடவும்.",
  enterOtp: "OTP குறியீட்டை உள்ளிடவும்",
  otpInstruction: "அனுப்பப்பட்ட ஆறு இலக்க குறியீட்டை உள்ளிடவும்",
  otpExpiresIn: "குறியீட்டின் காலாவதி ஐந்து நிமிடங்களில் முடியும்.",
  invalidOtp: "தவறான OTP குறியீடு",
  otpExpired: "OTP குறியீட்டின் காலாவதி முடிந்துவிட்டது",
  verifyOtp: "OTP உறுதிப்படுத்தவும்",
  verifying: "உறுதிப்படுத்துகிறது...",
  resendOtp: "OTP மீண்டும் அனுப்பவும்",
  resendIn: "மீண்டும் அனுப்ப",
  createPassword: "கடவுச்சொல்லை உருவாக்கவும்",
  confirmPassword: "கடவுச்சொல்லை உறுதிப்படுத்தவும்",
  newPassword: "புதிய கடவுச்சொல்",
  passwordRequirement: "குறைந்தது 8 எழுத்துகள் பயன்படுத்தவும்.",
  passwordMismatch: "கடவுச்சொற்கள் பொருந்தவில்லை.",
  creatingAccount: "கணக்கை உருவாக்குகிறது...",
  accountReady: "கணக்கு தயாராக உள்ளது",
  accountActivated: "கணக்கு செயல்படுத்தப்பட்டது",
  accountReadyInstruction: "உங்கள் கணக்கு செயல்பட்டுள்ளது; புதிய கடவுச்சொல்லால் உள்நுழையலாம்.",
  accountRecoveryNeeded: "கணக்கை மீட்டமைக்க வேண்டும்",
  accountRecoveryInstruction: "உறுதிப்படுத்தப்பட்ட அமைப்பு பதிவு செய்யப்பட்டுள்ளது, ஆனால் பழைய கணக்கு இன்னும் செயலற்ற நிலையில் உள்ளது. நிர்வாகியைத் தொடர்பு கொள்ளவும்.",
  backToLogin: "உள்நுழைவு பக்கத்திற்குச் செல்லவும்",
  goToLogin: "உள்நுழைவு பக்கம்",
  tryAgain: "மீண்டும் முயலவும்",
  resetPassword: "கடவுச்சொல்லை மாற்றவும்",
  resetPasswordSubtitle: "கடவுச்சொல் மீட்டமைப்பு கோரிக்கையைச் சமர்ப்பிக்க உங்கள் பதிவு செய்யப்பட்ட மின்னஞ்சலை உள்ளிடவும்.",
  registeredEmail: "பதிவு செய்யப்பட்ட மின்னஞ்சல்",
  resetRequestGeneric: "உங்கள் கணக்கு தகுதியுடையதாக இருந்தால், சூப்பர் அட்மின் அனுமதிக்குப் பிறகு சரிபார்ப்புக் குறியீடு அனுப்பப்படும்.",
  resetRequesting: "கோரிக்கை அனுப்புகிறது...",
  resetOtpInstruction: "அனுப்பப்பட்ட ஆறு இலக்க குறியீட்டை உள்ளிடவும்",
  changePassword: "கடவுச்சொல்லை மாற்றவும்",
  changingPassword: "கடவுச்சொல் மாற்றப்படுகிறது...",
  passwordChanged: "கடவுச்சொல் மாற்றப்பட்டது",
  passwordChangedInstruction: "முந்தைய அமர்வுகள் முடக்கப்பட்டுள்ளன. புதிய கடவுச்சொல்லால் உள்நுழையவும்.",
  resetAuthorizationNotice: "சூப்பர் நிர்வாகி அனுமதி அளித்த பின்னரே கடவுச்சொல் மீட்டமைப்பு கிடைக்கும்.",
  forgotPasswordTitle: "கடவுச்சொல்லை மறந்துவிட்டீர்களா?",
  requestReset: "சமர்ப்பிக்கவும்",
  requestResetting: "சமர்ப்பிக்கிறது...",
  haveCode: "என்னிடம் குறியீடு உள்ளது",
  requestSubmitted: "கோரிக்கை சமர்ப்பிக்கப்பட்டது",
  awaitingApproval: "உங்கள் கோரிக்கை சமர்ப்பிக்கப்பட்டது. உங்கள் கணக்கு தகுதியுடையதாக இருந்தால், சூப்பர் அட்மின் அனுமதி அளித்த பிறகு உங்கள் பதிவு செய்யப்பட்ட மின்னஞ்சலுக்கு சரிபார்ப்புக் குறியீடு அனுப்பப்படும்.",
  awaitingApprovalInstructions: "கோரிக்கை அனுமதிக்கப்படும் வரை சரிபார்ப்புக் குறியீடு அனுப்பப்படாது.",
  verifyCode: "குறியீட்டை உறுதிப்படுத்தவும்",
  verifyCodeInstruction: "உங்கள் பதிவு செய்யப்பட்ட மின்னஞ்சலுக்கு அனுப்பப்பட்ட ஆறு இலக்க சரிபார்ப்புக் குறியீட்டை உள்ளிடவும்.",
  codeValidity: "சரிபார்ப்புக் குறியீடு ஐந்து நிமிடங்களுக்கு செல்லுபடியாகும்.",
  replacementCodeInstruction: "மாற்றுக் குறியீடு தேவைப்பட்டால், உங்கள் சூப்பர் அட்மினைத் தொடர்புகொள்ளவும். புதிய குறியீட்டை சூப்பர் அட்மின் மட்டுமே அனுமதிக்க முடியும்.",
  emailRequiredForCode: "உங்கள் கணக்கில் பதிவு செய்யப்பட்ட மின்னஞ்சல் முகவரியை உள்ளிடவும்.",
  invalidEmail: "சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும்.",
  passwordStepTitle: "புதிய கடவுச்சொல்லை உருவாக்கவும்",
  passwordResetCompleted: "கடவுச்சொல் வெற்றிகரமாக மீட்டமைக்கப்பட்டது",
  passwordResetCompletedInstruction: "உங்கள் கடவுச்சொல் மாற்றப்பட்டது. புதிய கடவுச்சொல்லைப் பயன்படுத்தி உள்நுழையவும்.",
  resetRequestFailed: "கோரிக்கையைச் சமர்ப்பிக்க முடியவில்லை. இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.",
  codeVerificationFailed: "குறியீட்டை உறுதிப்படுத்த முடியவில்லை. சரிபார்த்து மீண்டும் முயலவும்.",
  backToPreviousStep: "பின்செல்",
};

export const publicTranslations = { en: english, ta: tamil };

type PublicAuthLanguageContextValue = {
  language: EmployeeLanguage;
  setLanguage: (language: EmployeeLanguage) => void;
  t: (key: PublicTranslationKey) => string;
};

const Context = createContext<PublicAuthLanguageContextValue | null>(null);

export function PublicAuthLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState(readSavedLanguagePreference);

  useEffect(() => {
    document.documentElement.lang = language === "ta" ? "ta" : "en";
  }, [language]);

  const setLanguage = (nextLanguage: EmployeeLanguage) => {
    setLanguageState(nextLanguage);
    try {
      window.localStorage.setItem(STORAGE_KEY, nextLanguage);
    } catch {
      // Keep the selection active for this visit if storage is unavailable.
    }
  };

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      t: (key: PublicTranslationKey) => publicTranslations[language][key],
    }),
    [language],
  );

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePublicAuthLanguage() {
  const context = useContext(Context);
  if (context) return context;
  return {
    language: "en" as EmployeeLanguage,
    setLanguage: () => {},
    t: (key: PublicTranslationKey) => english[key],
  };
}
