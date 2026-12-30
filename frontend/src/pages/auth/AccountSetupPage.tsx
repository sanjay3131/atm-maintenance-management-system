import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { isAxiosError } from "axios";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { useAuth } from "@/features/auth/auth-context";
import OtpInput from "@/features/public-auth/OtpInput";
import LanguageSwitch from "@/features/public-auth/LanguageSwitch";
import { usePublicAuthLanguage } from "@/features/public-auth/public-auth-i18n";
import {
  completeInvitationSetup,
  isValidSetupAuthorization,
  requestInvitationOtp,
  validateInvitation,
  verifyInvitationOtp,
  type InvitationValidation,
} from "@/features/public-auth/public-auth.service";

type SetupStep = "validating" | "otp-request" | "otp" | "password" | "complete" | "pending" | "error";

export default function AccountSetupPage() {
  let referrerMeta = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
  if (!referrerMeta) {
    referrerMeta = document.createElement("meta");
    referrerMeta.name = "referrer";
    document.head.appendChild(referrerMeta);
  }
  referrerMeta.content = "no-referrer";
  const { user } = useAuth();
  const { t, language } = usePublicAuthLanguage();
  const [token] = useState(() => window.location.hash.slice(1));
  const [invitation, setInvitation] = useState<InvitationValidation | null>(null);
  const [step, setStep] = useState<SetupStep>(token ? "validating" : "error");
  const [error, setError] = useState(token ? "" : t("invitationMissing"));
  const [code, setCode] = useState("");
  const [setupAuthorization, setSetupAuthorization] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const tokenUrlCleaned = useRef(false);
  const invitationValidationStarted = useRef(false);

  useEffect(() => {
    const previousReferrer = document.querySelector('meta[name="referrer"]')?.getAttribute("content");
    let referrerMeta = document.querySelector<HTMLMetaElement>('meta[name="referrer"]');
    if (!referrerMeta) {
      referrerMeta = document.createElement("meta");
      document.head.appendChild(referrerMeta);
    }
    referrerMeta.content = "no-referrer";
    return () => {
      if (previousReferrer) referrerMeta!.content = previousReferrer;
    };
  }, []);

  useEffect(() => {
    if (!tokenUrlCleaned.current) {
      tokenUrlCleaned.current = true;
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    if (!token || invitationValidationStarted.current) return;
    invitationValidationStarted.current = true;
    void validateInvitation(token)
      .then((result) => {
        setInvitation(result);
        setStep("otp-request");
      })
      .catch((caught) => {
        if (isAxiosError(caught)) {
          const status = caught.response?.status;
          const message =
            typeof caught.response?.data?.message === "string"
              ? caught.response.data.message
              : "";
          if (/revok/i.test(message)) setError(t("invitationRevoked"));
          else if (/consum|used|completed/i.test(message)) setError(t("invitationConsumed"));
          else if (/expir/i.test(message)) setError(t("otpExpired"));
          else if (status === 404) setError(t("invitationInvalid"));
          else setError(t("invitationNetworkError"));
        } else {
          setError(t("invitationInvalid"));
        }
        setStep("error");
      });
  }, [token, t]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const requestOtp = async () => {
    if (!token || cooldown > 0 || busy) return;
    setBusy(true);
    setError("");
    try {
      await requestInvitationOtp(token);
      setCooldown(60);
      setStep("otp");
    } catch {
      setError(t("invitationNetworkError"));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!token || code.length !== 6 || busy) return;
    setBusy(true);
    setError("");
    try {
      const authorization = await verifyInvitationOtp(token, code);
      setSetupAuthorization(authorization);
      setCode("");
      setStep("password");
    } catch (caught) {
      if (caught instanceof Error && caught.message === "Invalid account setup authorization response") {
        setError(t("tryAgain"));
      } else {
        setError(isAxiosError(caught) ? t("otpExpired") : t("invalidOtp"));
      }
    } finally {
      setBusy(false);
    }
  };

  const completeSetup = async () => {
    if (busy) return;
    if (!isValidSetupAuthorization(setupAuthorization)) {
      setError(t("tryAgain"));
      return;
    }
    if (password.length < 8) {
      setError(t("passwordRequirement"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("passwordMismatch"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      const account = await completeInvitationSetup({ authorization: setupAuthorization, password, confirmPassword });
      setPassword("");
      setConfirmPassword("");
      setSetupAuthorization("");
      setStep(account.status === "active" ? "complete" : "pending");
    } catch (caught) {
      if (isAxiosError(caught) && caught.response?.status === 503) {
        setPassword("");
        setConfirmPassword("");
        setSetupAuthorization("");
        setStep("pending");
        return;
      }
      setError(t("tryAgain"));
    } finally {
      setBusy(false);
    }
  };

  const activeStep = step === "validating" || step === "otp-request" ? 1 : step === "otp" ? 2 : step === "password" ? 3 : 4;
  const stepLabels = language === "ta"
    ? ["அழைப்பு", "மின்னஞ்சல்", "OTP", "கடவுச்சொல்"]
    : ["Invitation", "Email", "OTP", "Password"];

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#071426] px-4 py-6 text-white">
      <div className="w-full max-w-md">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">SENTHUR ENGINEERING</p>
            <p className="mt-1 text-xs tracking-[0.14em] text-slate-400">{t("brandSubtitle")}</p>
          </div>
          <LanguageSwitch />
        </header>

        <section className="rounded-lg border border-white/15 bg-[#10243a]/80 p-5 sm:p-7">
          <h1 className="text-2xl font-semibold">{step === "complete" ? t("accountReady") : step === "pending" ? t("accountRecoveryNeeded") : t("accountSetup")}</h1>

          {step !== "complete" && step !== "pending" && step !== "error" && (
            <ol className="mt-4 grid grid-cols-4 gap-2" aria-label={t("accountSetup")}>
              {stepLabels.map((label, index) => (
                <li key={label} className={index + 1 <= activeStep ? "text-orange-300" : "text-slate-500"}>
                  <span className={`block h-1 rounded-full ${index + 1 <= activeStep ? "bg-orange-400" : "bg-slate-700"}`} />
                  <span className="mt-2 block text-xs">{label}</span>
                </li>
              ))}
            </ol>
          )}

          {user && <p className="mt-4 rounded-md border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100">{t("existingSession")}</p>}
          {error && <p role="alert" className="mt-4 rounded-md border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}

          {step === "validating" && <p role="status" className="mt-5 text-sm text-slate-300">{t("validatingInvitation")}</p>}

          {step === "otp-request" && invitation && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">
                {language === "ta"
                  ? "உறுதிப்படுத்தும் குறியீடு கோர இந்த அழைப்பைத் தொடரவும்."
                  : "Request a verification code to continue."}
              </p>
              <p className="text-sm text-slate-300"><strong className="break-all text-white">{invitation.email}</strong></p>
              <Button type="button" className="min-h-11 w-full" disabled={busy} onClick={() => void requestOtp()}>
                {busy ? t("sendingOtp") : t("sendOtp")}
              </Button>
              <Link className="block text-center text-sm text-slate-300 underline" to="/login">{t("backToLogin")}</Link>
            </div>
          )}

          {step === "otp" && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">{t("otpInstruction")} <strong className="break-all text-white">{invitation?.email}</strong>. {t("otpExpiresIn")}</p>
              <OtpInput value={code} onChange={setCode} disabled={busy} label={t("enterOtp")} digitLabel={language === "ta" ? "OTP இலக்கம்" : "OTP digit"} />
              <Button type="button" className="min-h-11 w-full" disabled={busy || code.length !== 6} onClick={() => void verifyOtp()}>
                {busy ? t("verifying") : t("verifyOtp")}
              </Button>
              <Button type="button" variant="outline" className="min-h-11 w-full" disabled={busy || cooldown > 0} onClick={() => void requestOtp()}>
                {cooldown > 0 ? `${t("resendIn")} ${cooldown}s` : t("resendOtp")}
              </Button>
            </div>
          )}

          {step === "password" && (
            <div className="mt-5 space-y-4">
              <PasswordField label={t("newPassword")} value={password} onChange={setPassword} />
              <PasswordField label={t("confirmPassword")} value={confirmPassword} onChange={setConfirmPassword} />
              <p className="text-xs text-slate-300">{t("passwordRequirement")}</p>
              <Button type="button" className="min-h-11 w-full" disabled={busy} onClick={() => void completeSetup()}>
                {busy ? t("creatingAccount") : t("createPassword")}
              </Button>
            </div>
          )}

          {step === "complete" && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">{t("accountReadyInstruction")}</p>
              <Link to="/login" className="block"><Button type="button" className="min-h-11 w-full">{t("goToLogin")}</Button></Link>
            </div>
          )}

          {step === "pending" && (
            <div className="mt-5 space-y-4">
              <p className="text-sm text-slate-300">{t("accountRecoveryInstruction")}</p>
              <Link to="/login" className="block"><Button type="button" variant="outline" className="min-h-11 w-full">{t("goToLogin")}</Button></Link>
            </div>
          )}

          {step === "error" && (
            <div className="mt-5 space-y-4">
              <Link to="/login" className="block"><Button type="button" variant="outline" className="min-h-11 w-full">{t("backToLogin")}</Button></Link>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function PasswordField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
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
