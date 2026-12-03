import { useSyncExternalStore } from "react";
import { saveMpInputProfile } from "../api";
import type { InputProfileNote } from "../types";
import { logError } from "./errors";
import { logMultiplayer } from "./multiplayerRoomState";
import { readSteamPads, type SteamPad } from "./steamControllers";

const CALL_WAIT_MS = 2000;
const THIS_CONTROLLER = 1;
const CLEAR_TRIES = 30;
const CLEAR_POLL_MS = 100;

type SelectedConfig = { URL?: string; eSelectionType?: number };

type CloudState = { bSyncDone?: boolean; bSyncError?: boolean; bSyncConflict?: boolean };

let inputProfileOn = true;
const inputProfileListeners = new Set<() => void>();

function publishInputProfile(on: boolean) {
    if (on === inputProfileOn) {
        return;
    }
    inputProfileOn = on;
    for (const listener of inputProfileListeners) {
        listener();
    }
}

export function setInputProfileSettings(next: { mpInputProfile?: boolean }) {
    publishInputProfile(next.mpInputProfile ?? inputProfileOn);
}

export function useInputProfile(): boolean {
    return useSyncExternalStore((listener) => {
        inputProfileListeners.add(listener);
        return () => {
            inputProfileListeners.delete(listener);
        };
    }, () => inputProfileOn);
}

export async function changeInputProfile(on: boolean) {
    const was = inputProfileOn;
    publishInputProfile(on);
    try {
        publishInputProfile((await saveMpInputProfile(on)).mpInputProfile);
    }
    catch (e) {
        logError("steam input: saving Emulator's Controller Layout", e);
        publishInputProfile(was);
    }
}

export type PadProfile = { serial: string; type: number; index: number; url: string };

export class TimedOut extends Error { }

export function inTime<T>(call: string, promise: Promise<T>): Promise<T> {
    let timer = 0;
    const timeout = new Promise<never>((_resolve, reject) => {
        timer = window.setTimeout(() => reject(new TimedOut(`${call} timed out`)), CALL_WAIT_MS);
    });
    return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timer));
}

function failed(what: string, e: unknown) {
    logMultiplayer(e instanceof TimedOut ? `steam input: ${e.message}` : `steam input: ${what} failed (${e})`);
}

function releaseCloudSync(upload: boolean) {
    try {
        if (upload) {
            SteamClient.Input.UploadChangesForCloudedControllerConfigs();
        }
        else {
            SteamClient.Input.DecrementCloudedControllerConfigsCounter();
        }
    }
    catch (e) {
        failed(upload ? "uploading the layout changes" : "ending the cloud sync", e);
    }
}

function stopWatching(handle: { unregister(): void }) {
    try {
        handle.unregister();
    }
    catch (e) {
        failed("unwatching Steam's controller cloud sync", e);
    }
}

export async function openCloudSync(waitMs: number): Promise<boolean> {
    const seen: { started: boolean; state: CloudState | null } = { started: false, state: null };
    const settled = () => seen.started && seen.state !== null
        && (seen.state.bSyncDone === true || seen.state.bSyncError === true || seen.state.bSyncConflict === true);
    let wake = () => { };
    let handle: { unregister(): void };
    try {
        handle = SteamClient.Input.RegisterForControllerConfigCloudStateChanges((state: CloudState) => {
            if (!state.bSyncDone && !state.bSyncError && !state.bSyncConflict) {
                seen.started = true;
            }
            seen.state = state;
            wake();
        });
    }
    catch (e) {
        failed("watching Steam's controller cloud sync", e);
        return false;
    }
    try {
        SteamClient.Input.SyncCloudedControllerConfigs();
    }
    catch (e) {
        stopWatching(handle);
        failed("starting Steam's controller cloud sync", e);
        return false;
    }
    if (!settled()) {
        await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, waitMs);
            wake = () => {
                if (settled()) {
                    window.clearTimeout(timer);
                    resolve();
                }
            };
        });
    }
    stopWatching(handle);
    const state = settled() ? seen.state : null;
    if (state?.bSyncConflict) {
        logMultiplayer("steam input: Steam reports a controller cloud conflict, no layout change");
        releaseCloudSync(false);
        return false;
    }
    if (!state) {
        logMultiplayer(`steam input: Steam's controller cloud sync took over ${waitMs} ms, no layout change`);
        releaseCloudSync(false);
        return false;
    }
    if (state.bSyncError) {
        logMultiplayer("steam input: Steam's cloud isn't reachable, the layout change uploads once it is");
    }
    return true;
}

export function closeCloudSync() {
    releaseCloudSync(true);
}

export function steamAccountId(): string {
    const id = (window as any).App?.m_CurrentUser?.strSteamID;
    return typeof id === "string" ? id : "";
}

async function connectedPads(): Promise<SteamPad[] | null> {
    try {
        const pads = await inTime("GetControllerList", readSteamPads());
        if (!pads) {
            logMultiplayer("steam input: Steam's controller list isn't available");
        }
        return pads;
    }
    catch (e) {
        failed("reading the controller list", e);
        return null;
    }
}

function readConfig(appid: number, index: number): Promise<SelectedConfig> {
    return inTime("GetConfigForAppAndController", SteamClient.Input.GetConfigForAppAndController(appid, index));
}

export async function readSource(appid: number): Promise<PadProfile[] | null> {
    const pads = await connectedPads();
    if (!pads) {
        return null;
    }
    const found: PadProfile[] = [];
    for (const pad of pads) {
        if (!pad.serial) {
            logMultiplayer(`steam input: controller ${pad.index} has no serial, it keeps Steam's lookup`);
            continue;
        }
        try {
            const config = await readConfig(appid, pad.index);
            if (typeof config?.URL !== "string" || !config.URL) {
                logMultiplayer(`steam input: no layout read for controller ${pad.index}`);
                continue;
            }
            found.push({ serial: pad.serial, type: pad.type, index: pad.index, url: config.URL });
        }
        catch (e) {
            failed(`reading controller ${pad.index}'s layout`, e);
        }
    }
    return found;
}

export function applyProfiles(appid: number, pads: PadProfile[]): number {
    let applied = 0;
    for (const pad of pads) {
        try {
            if (pad.url.startsWith("default://")) {
                SteamClient.Input.ClearSelectedConfigForApp(appid, pad.index, THIS_CONTROLLER);
            }
            else {
                SteamClient.Input.SetSelectedConfigForApp(appid, pad.index, pad.url, false, THIS_CONTROLLER);
            }
            applied += 1;
        }
        catch (e) {
            failed(`setting controller ${pad.index}'s layout`, e);
        }
    }
    return applied;
}

async function stillSelected(appid: number, index: number): Promise<boolean> {
    try {
        return (await readConfig(appid, index)).eSelectionType === THIS_CONTROLLER;
    }
    catch (e) {
        failed(`checking controller ${index}'s cleared layout`, e);
        return false;
    }
}

export async function clearProfiles(appid: number, note: InputProfileNote, named: () => boolean): Promise<number> {
    if (!named()) {
        logMultiplayer(`steam input: shortcut ${appid} is gone or renamed, its layouts stay`);
        return 0;
    }
    const pads = await connectedPads();
    if (!pads) {
        logMultiplayer(`steam input: ${note.pads.length} controller layout(s) left under ${appid}, no controller list`);
        return 0;
    }
    if (!named()) {
        logMultiplayer(`steam input: shortcut ${appid} is gone or renamed, its layouts stay`);
        return 0;
    }
    let cleared: number[] = [];
    for (const noted of note.pads) {
        const pad = pads.find((connected) => connected.serial === noted.serial && !cleared.includes(connected.index));
        if (!pad) {
            logMultiplayer(`steam input: controller ${noted.serial} is gone, its layout stays under ${appid}`);
            continue;
        }
        try {
            SteamClient.Input.ClearSelectedConfigForApp(appid, pad.index, THIS_CONTROLLER);
            cleared.push(pad.index);
        }
        catch (e) {
            failed(`clearing controller ${pad.index}'s layout`, e);
        }
    }
    const count = cleared.length;
    for (let tries = 0; cleared.length > 0 && tries < CLEAR_TRIES; tries++) {
        await new Promise((resolve) => window.setTimeout(resolve, CLEAR_POLL_MS));
        const left: number[] = [];
        for (const index of cleared) {
            if (await stillSelected(appid, index)) {
                left.push(index);
            }
        }
        cleared = left;
    }
    if (cleared.length > 0) {
        logMultiplayer(`steam input: Steam still reports a layout for controller(s) ${cleared.join(", ")} under ${appid}`);
    }
    return count;
}
