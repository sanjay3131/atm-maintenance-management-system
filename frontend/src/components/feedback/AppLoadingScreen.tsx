import { useState } from "react";
import {
  readSavedLanguagePreference,
  translate,
} from "@/features/employee-portal/i18n";
import AtmIllustration from "./AtmIllustration";

export default function AppLoadingScreen() {
  const [language] = useState(readSavedLanguagePreference);
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  return (
    <main
      lang={language}
      aria-busy="true"
      className="flex min-h-dvh w-full flex-col items-center justify-between overflow-hidden bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] text-foreground"
    >
      <header className="feedback-enter text-center">
        <h1 className="text-xl font-bold tracking-[0.12em] sm:text-2xl">
          SENTHUR ENGINEERING
        </h1>
        <p className="mt-1 text-sm text-muted-foreground sm:text-base">
          {t("Field Service Management")}
        </p>
      </header>

      <section
        aria-label={t("Initializing your workspace…")}
        className="flex w-full flex-1 flex-col items-center justify-center py-5 text-center"
      >
        <div className="feedback-enter w-44 sm:w-52" aria-hidden="true">
          <AtmIllustration variant="loading" />
        </div>
        <h2 className="feedback-enter mt-3 text-lg font-semibold sm:text-xl">
          {t("Initializing your workspace…")}
        </h2>
        <div
          className="mt-5 h-1.5 w-56 max-w-full overflow-hidden rounded-full bg-muted sm:w-64"
          aria-hidden="true"
        >
          <span className="atm-loading-indeterminate block h-full w-[36%] rounded-full bg-blue-600 dark:bg-blue-400" />
        </div>
        <p
          role="status"
          aria-live="polite"
          className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground sm:text-base"
        >
          {t("Please wait while we get everything ready.")}
        </p>
      </section>

      <footer className="text-center text-xs text-muted-foreground sm:text-sm">
        © {new Date().getFullYear()} Senthur Engineering
      </footer>
    </main>
  );
}
