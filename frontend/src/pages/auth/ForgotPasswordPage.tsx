import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import OtpInput from "@/features/public-auth/OtpInput";
import LanguageSwitch from "@/features/public-auth/LanguageSwitch";
import { usePublicAuthLanguage } from "@/features/public-auth/public-auth-i18n";
import {
  completePasswordReset,
  isValidSetupAuthorization,
  requestPasswordReset,
  verifyPasswordResetOtp,
} from "@/features/public-auth/public-auth.service";

type ResetStep = "request" | "approval" | "verify" | "password" | "complete";

const secondaryButtonClassName =
  "min-h-11 w-full border-slate-300 bg-slate-100 text-slate-900 hover:bg-white hover:text-slate-950 focus-visible:border-blue-400 focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#10243a] disabled:border-slate-500 disabled:bg-slate-200 disabled:text-slate-600 disabled:opacity-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white dark:disabled:border-slate-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-300";

export default function ForgotPasswordPage() {
  const { t, language } = usePublicAuthLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [step, setStep] = useState<ResetStep>(() =>
    searchParams.get("step") === "verify" ? "verify" : "request",
  );
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [completionAuthorization, setCompletionAuthorization] = useState("");
  const [requestSubmitted, setRequestSubmitted] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const previousReferrer = document
      .querySelector('meta[name="referrer"]')
      ?.getAttribute("content");
    let referrerMeta =
      document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!referrerMeta) {
      referrerMeta = document.createElement("meta");
      document.head.appendChild(referrerMeta);
    }
    referrerMeta.content = "no-referrer";
    return () => {
      if (previousReferrer) referrerMeta!.content = previousReferrer;
    };
  }, []);

  const requestReset = async () => {
    if (busy) return;
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError(t("invalidEmail"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await requestPasswordReset(normalizedEmail);
      setRequestSubmitted(true);
      setStep("approval");
    } catch {
      setError(t("resetRequestFailed"));
    } finally {
      setBusy(false);
    }
  };

  const enterVerification = () => {
    setCode("");
    setError("");
    setStep("verify");
    setSearchParams({ step: "verify" });
  };

  const returnFromVerification = () => {
    setCode("");
    setError("");
    setStep(requestSubmitted ? "approval" : "request");
    setSearchParams({}, { replace: true });
  };

  const verifyResetOtp = async () => {
    if (busy || code.length !== 6 || !email.trim()) return;
    setBusy(true);
    setError("");
    try {
      const result = await verifyPasswordResetOtp(
        email.trim().toLowerCase(),
        code,
      );
      if (!isValidSetupAuthorization(result.completionAuthorization)) {
        throw new Error("Invalid password reset verification response");
      }
      setCompletionAuthorization(result.completionAuthorization);
      setCode("");
      setStep("password");
    } catch {
      setError(t("codeVerificationFailed"));
    } finally {
      setBusy(false);
    }
  };

  const completeReset = async () => {
    if (busy) return;
    if (password.length < 8) {
      setError(t("passwordRequirement"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("passwordMismatch"));
      return;
    }
    if (!isValidSetupAuthorization(completionAuthorization)) {
      setError(t("tryAgain"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await completePasswordReset({
        completionAuthorization,
        password,
        confirmPassword,
      });
      setPassword("");
      setConfirmPassword("");
      setCompletionAuthorization("");
      setStep("complete");
    } catch {
      setError(t("tryAgain"));
    } finally {
      setBusy(false);
    }
  };

  const inputEmail = (
    <label className="block text-sm font-medium text-slate-200">
      {t("registeredEmail")}
      <input
        type="email"
        autoComplete="email"
        inputMode="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className="mt-1 h-11 w-full rounded-md border border-white/20 bg-white/10 px-3 text-white"
      />
    </label>
  );

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#071426] px-4 py-6 text-white">
      <div className="w-full max-w-md">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">SENTHUR ENGINEERING</p>
            <p className="mt-1 text-xs tracking-[0.14em] text-slate-400">
              {t("brandSubtitle")}
            </p>
          </div>
          <LanguageSwitch />
        </header>

        <section className="rounded-lg border border-white/15 bg-[#10243a]/80 p-5 sm:p-7">
          <h1 className="text-2xl font-semibold">
            {step === "request"
              ? t("forgotPasswordTitle")
              : step === "approval"
                ? t("requestSubmitted")
                : step === "verify"
                  ? t("verifyCode")
                  : step === "password"
                    ? t("passwordStepTitle")
                    : t("passwordResetCompleted")}
          </h1>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-md border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-200"
            >
              {error}
            </p>
          )}

          {step === "request" && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">
                {t("resetPasswordSubtitle")}
              </p>
              {inputEmail}
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={busy}
                onClick={() => void requestReset()}
              >
                {busy ? t("requestResetting") : t("requestReset")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className={secondaryButtonClassName}
                disabled={busy}
                onClick={enterVerification}
              >
                {t("haveCode")}
              </Button>
              <Link
                className="block text-center text-sm text-slate-300 underline"
                to="/login"
              >
                {t("backToLogin")}
              </Link>
            </div>
          )}

          {step === "approval" && (
            <div className="mt-5 space-y-4">
              <p role="status" className="text-sm leading-6 text-slate-200">
                {t("awaitingApproval")}
              </p>
              <p className="text-sm text-slate-400">
                {t("awaitingApprovalInstructions")}
              </p>
              <Button
                type="button"
                className="min-h-11 w-full"
                onClick={enterVerification}
              >
                {t("haveCode")}
              </Button>
              <Link
                className="block text-center text-sm text-slate-300 underline"
                to="/login"
              >
                {t("backToLogin")}
              </Link>
            </div>
          )}

          {step === "verify" && (
            <div className="mt-5 space-y-4">
              {email ? (
                <p className="break-all text-sm text-slate-300">
                  {t("registeredEmail")}:{" "}
                  <strong className="text-white">{email}</strong>
                </p>
              ) : (
                <>
                  <p className="text-sm text-slate-300">
                    {t("emailRequiredForCode")}
                  </p>
                  {inputEmail}
                </>
              )}
              <p className="text-sm text-slate-300">
                {t("verifyCodeInstruction")}
              </p>
              <OtpInput
                value={code}
                onChange={setCode}
                disabled={busy}
                label={t("enterOtp")}
                digitLabel={language === "ta" ? "OTP இலக்கம்" : "OTP digit"}
                inputClassName="forgot-password-otp-slot"
              />
              <p className="text-sm text-slate-400">{t("codeValidity")}</p>
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={busy || code.length !== 6 || !email.trim()}
                onClick={() => void verifyResetOtp()}
              >
                {busy ? t("verifying") : t("verifyCode")}
              </Button>
              <p className="text-sm text-slate-400">
                {t("replacementCodeInstruction")}
              </p>
              <Button
                type="button"
                variant="outline"
                className={secondaryButtonClassName}
                disabled={busy}
                onClick={returnFromVerification}
              >
                {t("backToPreviousStep")}
              </Button>
              <Link
                className="block text-center text-sm text-slate-300 underline"
                to="/login"
              >
                {t("backToLogin")}
              </Link>
            </div>
          )}

          {step === "password" && (
            <div className="mt-5 space-y-4">
              <ResetPasswordField
                label={t("newPassword")}
                value={password}
                onChange={setPassword}
              />
              <ResetPasswordField
                label={t("confirmPassword")}
                value={confirmPassword}
                onChange={setConfirmPassword}
              />
              <p className="text-xs text-slate-300">
                {t("passwordRequirement")}
              </p>
              <Button
                type="button"
                className="min-h-11 w-full"
                disabled={busy}
                onClick={() => void completeReset()}
              >
                {busy ? t("changingPassword") : t("changePassword")}
              </Button>
            </div>
          )}

          {step === "complete" && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">
                {t("passwordResetCompletedInstruction")}
              </p>
              <Link to="/login" className="block">
                <Button type="button" className="min-h-11 w-full">
                  {t("goToLogin")}
                </Button>
              </Link>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function ResetPasswordField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-medium text-slate-200">
      {label}
      <PasswordInput
        autoComplete="new-password"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        showPasswordLabel={label}
        hidePasswordLabel={label}
        className="mt-1 h-11 w-full rounded-md border border-white/20 bg-white/10 px-3 text-white"
      />
    </label>
  );
}
