import axios from "axios";
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/auth-context";
import { getRoleHomePath } from "@/features/auth/role-home-path";
import AppLoadingScreen from "@/components/feedback/AppLoadingScreen";
import { PasswordInput } from "@/components/ui/password-input";
import LanguageSwitch from "@/features/public-auth/LanguageSwitch";
import {
  usePublicAuthLanguage,
  type PublicTranslationKey,
} from "@/features/public-auth/public-auth-i18n";

const getLoginErrorMessage = (
  error: unknown,
  t: (key: PublicTranslationKey) => string,
) => {
  if (!axios.isAxiosError(error)) return t("loginFailed");
  if (!error.response) return t("loginNetworkError");

  const { status } = error.response;
  if (status === 401) return t("invalidCredentials");
  if (status === 429) return t("loginRateLimited");
  if (status >= 500) return t("loginServiceUnavailable");

  const responseMessage =
    typeof error.response.data === "object" &&
    error.response.data !== null &&
    "message" in error.response.data &&
    typeof error.response.data.message === "string"
      ? error.response.data.message
      : "";
  if (status === 403 && responseMessage === "Your account has been blocked") {
    return t("accountBlocked");
  }
  if (status === 403 && responseMessage === "Your account has been deactivated") {
    return t("accountDeactivated");
  }
  return t("loginFailed");
};

export default function LoginPage() {
  const navigate = useNavigate();
  const { t } = usePublicAuthLanguage();
  const {
    login,
    user,
    isLoading: isAuthLoading,
    hasCompletedInitialAuthentication,
    initializationError,
    retryAuthentication,
  } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isRetryingSession, setIsRetryingSession] = useState(false);
  const [error, setError] = useState("");

  const showSessionRecovery =
    initializationError === "The authentication service is temporarily unavailable. Please retry." ||
    initializationError === "Unable to verify your session. Check your connection and retry." ||
    isRetryingSession;

  if (isAuthLoading && !hasCompletedInitialAuthentication && !isRetryingSession) {
    return <AppLoadingScreen />;
  }

  const homePath = user ? getRoleHomePath(user.userType) : null;
  if (homePath) return <Navigate to={homePath} replace />;

  const handleRetryAuthentication = async () => {
    if (isRetryingSession) return;
    setIsRetryingSession(true);
    try {
      await retryAuthentication();
    } finally {
      setIsRetryingSession(false);
    }
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLoading) return;
    setError("");
    setIsLoading(true);
    try {
      const loggedInUser = await login({ email, password });
      const loggedInHomePath = getRoleHomePath(loggedInUser.userType);
      if (loggedInHomePath) navigate(loggedInHomePath);
      else setError(t("unknownRole"));
    } catch (caught: unknown) {
      setError(getLoginErrorMessage(caught, t));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#071426] px-4 py-6 text-white">
      <div className="w-full max-w-md">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="text-lg font-semibold tracking-tight text-white">SENTHUR ENGINEERING</p>
            <p className="mt-1 text-xs font-medium tracking-[0.14em] text-slate-400">
              {t("brandSubtitle")}
            </p>
          </div>
          <LanguageSwitch />
        </header>

        <form onSubmit={handleSubmit} className="rounded-lg border border-white/15 bg-[#10243a]/80 p-5 sm:p-7" noValidate>
          <div className="mb-5">
            <h1 className="text-2xl font-semibold">{t("loginTitle")}</h1>
            <p className="mt-1 text-sm text-slate-300">{t("loginSubtitle")}</p>
          </div>

          {showSessionRecovery && (
            <div role="alert" className="mb-4 rounded-md border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100">
              <p>{isRetryingSession ? t("checkingSession") : initializationError}</p>
              <button type="button" onClick={() => void handleRetryAuthentication()} disabled={isRetryingSession || isAuthLoading} className="mt-3 min-h-11 rounded-md border border-amber-300/40 px-3 font-medium disabled:opacity-50">
                {isRetryingSession ? t("retrying") : t("retry")}
              </button>
            </div>
          )}

          {error && <p role="alert" className="mb-4 rounded-md border border-red-400/40 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}

          <div className="space-y-4">
            <label htmlFor="email" className="block text-sm font-medium text-slate-200">
              {t("emailAddress")}
              <input
                id="email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder={t("emailPlaceholder")}
                required
                autoComplete="username"
                className="mt-1 h-11 w-full rounded-md border border-white/20 bg-white/10 px-3 text-white outline-none placeholder:text-slate-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-400/30"
              />
            </label>

            <label htmlFor="password" className="block text-sm font-medium text-slate-200">
              {t("password")}
              <PasswordInput
                id="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t("passwordPlaceholder")}
                toggleClassName="text-slate-300 hover:text-white"
                showPasswordLabel={t("password")}
                hidePasswordLabel={t("password")}
                required
                minLength={8}
                autoComplete="current-password"
                className="mt-1 h-11 w-full rounded-md border border-white/20 bg-white/10 px-3 text-white outline-none placeholder:text-slate-400 focus:border-orange-400 focus:ring-2 focus:ring-orange-400/30"
              />
            </label>
          </div>

          <div className="mt-3 flex justify-end">
            <Link to="/forgot-password" className="min-h-11 content-center text-sm font-medium text-orange-300 underline-offset-4 hover:underline">
              {t("forgotPassword")}
            </Link>
          </div>

          <button type="submit" disabled={isLoading} className="mt-2 min-h-11 w-full rounded-md bg-orange-500 px-4 font-semibold text-white hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 disabled:cursor-not-allowed disabled:opacity-50">
            {isLoading ? t("loggingIn") : t("login")}
          </button>
        </form>
      </div>
    </main>
  );
}
