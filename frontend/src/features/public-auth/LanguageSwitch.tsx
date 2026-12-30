import { usePublicAuthLanguage } from "./public-auth-i18n";

export default function LanguageSwitch() {
  const { language, setLanguage, t } = usePublicAuthLanguage();
  return (
    <button
      type="button"
      onClick={() => setLanguage(language === "ta" ? "en" : "ta")}
      className="min-h-11 rounded-md border border-white/20 px-3 text-sm font-semibold text-slate-100 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
      aria-label={language === "ta" ? t("languageSwitchToEnglish") : t("languageSwitchToTamil")}
    >
      {language === "ta" ? t("languageSwitchToEnglish") : t("languageSwitchToTamil")}
    </button>
  );
}
