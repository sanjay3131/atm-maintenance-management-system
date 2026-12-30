import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  readSavedLanguagePreference,
  translate,
} from "@/features/employee-portal/i18n";
import { useAuth } from "@/features/auth/auth-context";
import { getRoleHomePath } from "@/features/auth/role-home-path";
import { useLastValidAppPath } from "@/routes/app-route-history.context";
import AtmIllustration from "./AtmIllustration";

export default function NotFoundPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const lastValidAppPath = useLastValidAppPath();
  const [language] = useState(readSavedLanguagePreference);
  const t = (key: Parameters<typeof translate>[1]) =>
    translate(language, key);
  const homePath = getRoleHomePath(user?.userType ?? "") ?? "/login";
  const safePreviousPath =
    lastValidAppPath &&
    lastValidAppPath.startsWith("/") &&
    !lastValidAppPath.startsWith("//") &&
    lastValidAppPath !== location.pathname
      ? lastValidAppPath
      : null;

  return (
    <main
      lang={language}
      className="relative flex min-h-dvh w-full flex-col items-center overflow-hidden bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] text-foreground"
    >
      <header className="relative z-10 text-center">
        <p className="text-lg font-bold tracking-[0.12em] sm:text-xl">
          SENTHUR ENGINEERING
        </p>
      </header>

      <section className="flex w-full flex-1 flex-col items-center justify-center py-4 text-center">
        <div className="relative flex h-64 w-full max-w-lg items-center justify-center sm:h-72">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 select-none text-center text-[clamp(8rem,34vw,22rem)] font-bold leading-none tracking-[-0.08em] text-muted-foreground/[0.12] dark:text-muted-foreground/[0.16]"
          >
            404
          </span>
          <div className="feedback-enter relative z-10 w-44 sm:w-52">
            <AtmIllustration
              variant="out-of-service"
              outOfServiceText={t("Out of Service").toUpperCase()}
            />
          </div>
        </div>

        <p className="mt-1 text-xs font-semibold tracking-[0.12em] text-muted-foreground sm:text-sm">
          ERROR CODE: 404
        </p>
        <h1 className="feedback-enter mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">
          {t("Oops! Page out of service.")}
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
          {t(
            "The page you're looking for may have been moved, removed or doesn't exist.",
          )}
        </p>

        <div className="mt-6 flex w-full max-w-sm flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
          <Link
            to={homePath}
            replace
            aria-label={t("Return to Dashboard")}
            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {t("Return to Dashboard")}
          </Link>
          <button
            type="button"
            aria-label={t("Go Back")}
            onClick={() =>
              navigate(safePreviousPath ?? homePath, { replace: true })
            }
            className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-background px-5 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {t("Go Back")}
          </button>
        </div>
      </section>

      <footer className="relative z-10 mt-4 text-center text-xs text-muted-foreground sm:text-sm">
        © {new Date().getFullYear()} Senthur Engineering
      </footer>
    </main>
  );
}
