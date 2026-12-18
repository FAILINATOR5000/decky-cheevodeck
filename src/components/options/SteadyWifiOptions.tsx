import type React from "react";
import { t, type LanguageCode } from "../../locales";
import { changeSteadyWifiOption, useSteadyWifiOption, type SteadyWifiLever } from "../../utils/steadyWifiOptions";
import { OptionToggle, type WindowRowProps } from "./OptionRows";

export const LEVER_ROWS: { key: SteadyWifiLever; label: string; help: string }[] = [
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

type LeverToggleProps = {
    row: (typeof LEVER_ROWS)[number];
    windowRow: WindowRowProps;
    language: LanguageCode;
    disabled: boolean;
    outerStyle: React.CSSProperties;
    separator: boolean;
};

export function LeverToggle(props: LeverToggleProps) {
    const { row, windowRow, language, disabled, outerStyle, separator } = props;
    const on = useSteadyWifiOption(row.key);
    return (
        <OptionToggle
            {...windowRow}
            outerStyle={outerStyle}
            label={t(language, row.label)}
            value={on}
            onChange={(next: boolean) => void changeSteadyWifiOption(row.key, next)}
            disabled={disabled}
            help={t(language, row.help)}
            separator={separator}
        />
    );
}
