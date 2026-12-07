import { useSyncExternalStore } from "react";

import { saveDolphinBluetoothPassthrough } from "../api";
import { logError } from "./errors";

let passthrough = false;
const listeners = new Set<() => void>();

export function publishDolphinPassthrough(next: boolean) {
    if (next === passthrough) {
        return;
    }
    passthrough = next;
    for (const listener of listeners) {
        listener();
    }
}

export function setDolphinPassthroughSettings(next: { dolphinBluetoothPassthrough?: boolean }) {
    publishDolphinPassthrough(next.dolphinBluetoothPassthrough ?? passthrough);
}

export function useDolphinPassthrough(): boolean {
    return useSyncExternalStore((listener) => {
        listeners.add(listener);
        return () => {
            listeners.delete(listener);
        };
    }, () => passthrough);
}

export async function changeDolphinPassthrough(next: boolean) {
    const was = passthrough;
    publishDolphinPassthrough(next);
    try {
        const result = await saveDolphinBluetoothPassthrough(next);
        publishDolphinPassthrough(result.dolphinBluetoothPassthrough);
        return result;
    }
    catch (e) {
        logError("dolphin mapper: saving Bluetooth Passthrough", e);
        publishDolphinPassthrough(was);
        return null;
    }
}
