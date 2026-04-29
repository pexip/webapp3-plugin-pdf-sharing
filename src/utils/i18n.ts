import i18next from "i18next";
import Backend from "i18next-http-backend";
import { useState, useEffect, useCallback } from "react";

const LANGUAGE_CHANNEL = "pexip-pdf-sharing-language";

export const initI18n = async (): Promise<void> => {
  const urlLng = new URLSearchParams(window.location.search).get("lng");
  await i18next.use(Backend).init({
    lng: urlLng || "en",
    fallbackLng: "en",
    backend: {
      loadPath: "locales/{{lng}}/{{ns}}.json",
    },
  });
};

await initI18n().catch((error) => {
  console.error("Failed to initialize i18n:", error);
});

// Listen for language changes broadcast from other pages (plugin/widget → popout)
const languageChannel = new BroadcastChannel(LANGUAGE_CHANNEL);
languageChannel.onmessage = (event) => {
  if (event.data?.language && event.data.language !== i18next.language) {
    i18next.changeLanguage(event.data.language);
  }
};

/**
 * Broadcast a language change to all pages (widget, popout).
 */
export const broadcastLanguageChange = (language: string): void => {
  const channel = new BroadcastChannel(LANGUAGE_CHANNEL);
  channel.postMessage({ language });
  channel.close();
};

/**
 * React hook that returns a `t` function and re-renders when the language changes.
 */
export const useTranslation = () => {
  const [, setLangCounter] = useState(0);

  useEffect(() => {
    const handler = () => setLangCounter((c) => c + 1);
    i18next.on("languageChanged", handler);
    return () => {
      i18next.off("languageChanged", handler);
    };
  }, []);

  const t = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      i18next.t(key, options),
    [],
  );

  return { t };
};

export { i18next };
