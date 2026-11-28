"use client";

import { Check, Monitor, Moon, Sparkles, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { languageNames } from "@/lib/settings/messages";
import { languages, type Theme } from "@/lib/settings/preferences";
import { useSettings } from "./settings-provider";

type SettingsViewProps = {
  onShowWelcome: () => void;
};

const themeOptions = [
  { value: "light", label: "settings.light", icon: Sun },
  { value: "dark", label: "settings.dark", icon: Moon },
  { value: "system", label: "settings.system", icon: Monitor },
] as const;

/** A tiny drawing of the app in a theme, so the choice is visible. */
function ThemePreview({ theme }: { theme: Theme }) {
  const mock = (variant: "light" | "dark") => (
    <span className="theme-mock" data-variant={variant}>
      <span className="theme-mock-sidebar">
        <span />
        <span />
        <span />
      </span>
      <span className="theme-mock-main">
        <span />
        <span />
        <span />
      </span>
    </span>
  );

  return (
    <span aria-hidden="true" className="theme-preview">
      {theme === "system" ? (
        <>
          {mock("light")}
          <span className="theme-preview-dark-half">{mock("dark")}</span>
        </>
      ) : (
        mock(theme)
      )}
    </span>
  );
}

export function SettingsView({ onShowWelcome }: SettingsViewProps) {
  const { language, theme, setLanguage, setTheme, t } = useSettings();

  return (
    <section className="settings-view">
      <header className="settings-header">
        <h1>{t("nav.settings")}</h1>
        <p>{t("settings.lead")}</p>
      </header>

      <section aria-labelledby="settings-appearance" className="settings-card">
        <div className="settings-card-heading">
          <h2 id="settings-appearance">{t("settings.appearance")}</h2>
          <p>{t("settings.themeHint")}</p>
        </div>
        <div
          aria-label={t("settings.theme")}
          className="theme-options"
          role="radiogroup"
        >
          {themeOptions.map(({ value, label, icon: Icon }) => (
            <button
              aria-checked={theme === value}
              className="theme-option"
              key={value}
              onClick={() => setTheme(value)}
              role="radio"
              type="button"
            >
              <ThemePreview theme={value} />
              <span className="theme-option-label">
                <Icon aria-hidden="true" size={14} />
                {t(label)}
                {theme === value ? (
                  <Check
                    aria-hidden="true"
                    className="theme-option-check"
                    size={14}
                  />
                ) : null}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="settings-language" className="settings-card">
        <div className="settings-row">
          <div className="settings-card-heading">
            <h2 id="settings-language">{t("settings.language")}</h2>
            <p>{t("settings.languageHint")}</p>
          </div>
          <div
            aria-labelledby="settings-language"
            className="segmented-control settings-language"
            role="radiogroup"
          >
            {languages.map((option) => (
              <button
                aria-checked={language === option}
                key={option}
                lang={option}
                onClick={() => setLanguage(option)}
                role="radio"
                type="button"
              >
                {languageNames[option]}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="settings-welcome" className="settings-card">
        <div className="settings-row">
          <div className="settings-card-heading">
            <h2 id="settings-welcome">{t("settings.welcome")}</h2>
            <p>{t("settings.welcomeHint")}</p>
          </div>
          <Button onClick={onShowWelcome} variant="outline">
            <Sparkles aria-hidden="true" data-icon="inline-start" />
            {t("settings.showWelcome")}
          </Button>
        </div>
      </section>
    </section>
  );
}
