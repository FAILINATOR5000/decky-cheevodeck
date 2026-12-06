import type React from "react";
import { t, type LanguageCode } from "../../locales";
import { changeSteadyWifiOption, getWifiDriver, LCD_WIFI_DRIVER, useSteadyWifiOption, type SteadyWifiLever } from "../../utils/steadyWifiOptions";
import { SectionTitle } from "../ui/SectionTitle";
import { OptionToggle } from "./OptionRows";

const LEVER_ROWS: { key: SteadyWifiLever; label: string; help: string }[] = [
    { key: "steadyWifiScans", label: "Stop Network Scans", help: "help_steady_wifi_scans" },
    { key: "steadyWifiPower", label: "Turn Off Power Saving", help: "help_steady_wifi_power" },
    { key: "steadyWifiPcie", label: "Keep Wi-Fi Card Awake", help: "help_steady_wifi_pcie" },
    { key: "steadyWifiDriver", label: "Deck LCD Wi-Fi Fixes", help: "help_steady_wifi_driver" },
    { key: "steadyWifiBuffers", label: "Bigger Network Buffers", help: "help_steady_wifi_buffers" },
    { key: "steadyWifiLock", label: "Stay on One Access Point", help: "help_steady_wifi_lock" },
    { key: "steadyWifiBand", label: "Prefer the Fastest Band", help: "help_steady_wifi_band" },
    { key: "steadyWifiWatchdog", label: "Fix Stalled Streams", help: "help_steady_wifi_watchdog" },
    { key: "steadyWifiWake", label: "Reapply After Sleep", help: "help_steady_wifi_wake" },
    { key: "steadyWifiStreamTimeout", label: "Longer Stream Timeout", help: "help_steady_wifi_stream_timeout" },
];

type SteadyWifiOptionsProps = {
    language: LanguageCode;
    disabled: boolean;
    outerStyle: React.CSSProperties;
    lastSeparator: boolean;
};

function LeverToggle(props: { row: (typeof LEVER_ROWS)[number]; language: LanguageCode; disabled: boolean; outerStyle: React.CSSProperties; separator: boolean }) {
    const { row, language, disabled, outerStyle, separator } = props;
    const on = useSteadyWifiOption(row.key);
    return (
        <OptionToggle
            outerStyle={outerStyle}
            focusKey={`options:toggle:${row.key}`}
            label={t(language, row.label)}
            value={on}
            onChange={(next: boolean) => void changeSteadyWifiOption(row.key, next)}
            disabled={disabled}
            help={t(language, row.help)}
            separator={separator}
            focusFallback={row.key === "steadyWifiDriver" ? ["options:toggle:steadyWifiPcie"] : undefined}
        />
    );
}

export function SteadyWifiOptions(props: SteadyWifiOptionsProps) {
    const { language, disabled, outerStyle, lastSeparator } = props;
    const mainOn = useSteadyWifiOption("mpSteadyWifi");
    const rows = LEVER_ROWS.filter((row) => row.key !== "steadyWifiDriver" || getWifiDriver() === LCD_WIFI_DRIVER);

    return (
        <>
            <SectionTitle label={t(language, "Steady Wi-Fi")} />
            <OptionToggle
                outerStyle={outerStyle}
                focusKey="options:toggle:mpSteadyWifi"
                label={t(language, "Steady Wi-Fi")}
                value={mainOn}
                onChange={(next: boolean) => void changeSteadyWifiOption("mpSteadyWifi", next)}
                disabled={disabled}
                help={t(language, "help_mp_steady_wifi")}
            />
            {rows.map((row, index) => (
                <LeverToggle
                    key={row.key}
                    row={row}
                    language={language}
                    disabled={disabled || !mainOn}
                    outerStyle={outerStyle}
                    separator={index === rows.length - 1 && lastSeparator}
                />
            ))}
        </>
    );
}
