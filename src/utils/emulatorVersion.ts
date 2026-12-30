import { t, type LanguageCode } from "../locales";

const NIGHTLY = /^v?(\d{10})\.[0-9a-f]{7,40}$/;

export function emulatorVersion(language: LanguageCode, version: string): string {
    const nightly = NIGHTLY.exec(version);
    if (nightly === null) {
        return version;
    }
    const when = new Date(Number(nightly[1]) * 1000);
    const date = when.toLocaleDateString(language === "en" ? undefined : language, {
        month: "short",
        day: "numeric",
        year: when.getUTCFullYear() === new Date().getUTCFullYear() ? undefined : "numeric",
        timeZone: "UTC"
    });
    return t(language, "Nightly, {{date}}", { date });
}

export function buildVersion(language: LanguageCode, build: string, version: string): string {
    return build === "stable" && version
        ? t(language, "Stable, {{version}}", { version: version.replace(/^v/, "") })
        : emulatorVersion(language, version);
}
