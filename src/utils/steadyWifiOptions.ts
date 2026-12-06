import { useSyncExternalStore } from "react";
import { saveMpSteadyWifi, saveSteadyWifiOption } from "../api";
import type { SettingsResponse } from "../types";
import { logError } from "./errors";

const STEADY_WIFI_LEVERS = [
    "steadyWifiScans",
    "steadyWifiPower",
    "steadyWifiPcie",
    "steadyWifiDriver",
    "steadyWifiBuffers",
    "steadyWifiLock",
    "steadyWifiBand",
    "steadyWifiWatchdog",
    "steadyWifiWake",
    "steadyWifiStreamTimeout",
] as const;

export type SteadyWifiLever = (typeof STEADY_WIFI_LEVERS)[number];

type SteadyWifiKey = "mpSteadyWifi" | SteadyWifiLever;

export const LCD_WIFI_DRIVER = "rtw88_8822ce";

const values: Record<SteadyWifiKey, boolean> = {
    mpSteadyWifi: true,
    steadyWifiScans: true,
    steadyWifiPower: true,
    steadyWifiPcie: true,
    steadyWifiDriver: true,
    steadyWifiBuffers: true,
    steadyWifiLock: true,
    steadyWifiBand: true,
    steadyWifiWatchdog: true,
    steadyWifiWake: true,
    steadyWifiStreamTimeout: true,
};
const listeners = new Set<() => void>();
let wifiDriver = "";

function publish(key: SteadyWifiKey, on: boolean) {
    if (values[key] === on) {
        return;
    }
    values[key] = on;
    for (const listener of listeners) {
        listener();
    }
}

export function setSteadyWifiOptions(settings: SettingsResponse) {
    if (settings.wifiDriver !== undefined) {
        wifiDriver = settings.wifiDriver;
    }
    publish("mpSteadyWifi", settings.mpSteadyWifi ?? values.mpSteadyWifi);
    for (const key of STEADY_WIFI_LEVERS) {
        publish(key, settings[key] ?? values[key]);
    }
}

export function getWifiDriver(): string {
    return wifiDriver;
}

export function useSteadyWifiOption(key: SteadyWifiKey): boolean {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, () => values[key]);
}

export async function changeSteadyWifiOption(key: SteadyWifiKey, on: boolean) {
    const was = values[key];
    publish(key, on);
    try {
        if (key === "mpSteadyWifi") {
            publish(key, (await saveMpSteadyWifi(on)).mpSteadyWifi);
        }
        else {
            const result = await saveSteadyWifiOption(key, on);
            publish(key, result.ok ? Boolean(result[key]) : was);
        }
    }
    catch (e) {
        logError(`steady wifi: saving ${key}`, e);
        publish(key, was);
    }
}
