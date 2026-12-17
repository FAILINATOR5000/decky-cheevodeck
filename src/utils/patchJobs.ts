import { addEventListener, removeEventListener } from "@decky/api";
import { useSyncExternalStore } from "react";

import { patchStatus, type PatchFetchState, type PatchJobState, type PatchOutcome } from "../api";
import { patchErrorKey } from "../hooks/useGameHashesController";
import { t, type LanguageCode } from "../locales";
import { logError } from "./errors";

const PATCH_EVENT = "cheevodeck_patch";
const STATUS_POLL_MS = 1000;

export type PatchJobs = {
    fetches: Record<string, PatchFetchState>;
    job: PatchJobState | null;
};

type PatchEvent = Partial<PatchFetchState> & Partial<PatchJobState> & { outcome?: PatchOutcome | null };

const FAILURES: Record<string, string> = {
    mismatch: "Game doesn't match RA Hash",
    check_failed: "Couldn't check the copy against RA's hash.",
    no_patch: "There's no patch in this download that CheevoDeck can use. Download (A) still saves it.",
    unopenable: "This patch can't be opened here.",
    several_roms: "This archive holds more than one game file. Extract the one you want and choose it.",
    wbfs: "WBFS files are not supported for this operation.",
    cant_patch: "This file can't be patched.",
    save_failed: "Couldn't save the copy to that folder.",
    crashed: "Something went wrong making the copy.",
    bad_dest: "Can't save to that folder.",
    read_only: "That folder is read-only.",
    share: "That share isn't connected.",
    fat32: "This drive can't hold files over 4 GB (FAT32).",
    changed: "The game file changed while the copy was being made.",
    busy: "Another patch is still running."
};

export function patchFailureText(language: LanguageCode, code: string, n?: number): string {
    if (code === "space") {
        return t(language, "Not enough space: needs {{n}} GB free.", { n: n ?? 0 });
    }
    return FAILURES[code] ? t(language, FAILURES[code]) : t(language, patchErrorKey(code));
}

let jobs: PatchJobs = { fetches: {}, job: null };
let poll = 0;
const listeners = new Set<() => void>();

function busy(next: PatchJobs): boolean {
    return next.job !== null || Object.values(next.fetches).some((fetch) => fetch.state === "downloading");
}

function publish(next: PatchJobs) {
    jobs = next;
    for (const listener of [...listeners]) {
        listener();
    }
    if (busy(next) && poll === 0) {
        poll = window.setInterval(() => void refreshPatchJobs(), STATUS_POLL_MS);
    }
    else if (!busy(next) && poll !== 0) {
        window.clearInterval(poll);
        poll = 0;
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function onPatchEvent(payload: PatchEvent) {
    if (!payload || typeof payload !== "object" || typeof payload.key !== "string") {
        return;
    }
    events += 1;
    const key = payload.key;
    if (payload.step === "done" && typeof payload.job === "string") {
        const fetch = jobs.fetches[key];
        publish({
            fetches: fetch
                ? { ...jobs.fetches, [key]: { ...fetch, committed: false, outcome: payload.outcome ?? null, outcomeJob: payload.job } }
                : jobs.fetches,
            job: jobs.job?.job === payload.job ? null : jobs.job
        });
        void refreshPatchJobs();
        return;
    }
    if (typeof payload.job === "string") {
        publish({ ...jobs, job: payload as PatchJobState });
        return;
    }
    if (typeof payload.state === "string") {
        publish({ ...jobs, fetches: { ...jobs.fetches, [key]: payload as PatchFetchState } });
    }
}

let events = 0;
let requests = 0;
let applied = 0;

export async function refreshPatchJobs() {
    const seen = events;
    const asked = ++requests;
    try {
        const status = await patchStatus();
        if (seen !== events || asked < applied) {
            return;
        }
        applied = asked;
        const fetches: Record<string, PatchFetchState> = {};
        for (const fetch of status?.fetches ?? []) {
            fetches[fetch.key] = fetch;
        }
        publish({ fetches, job: status?.job ?? null });
    }
    catch (e) {
        logError("patch: reading the job status", e);
    }
}


export function forgetPatchFetch(key: string) {
    if (!(key in jobs.fetches)) {
        return;
    }
    const fetches = { ...jobs.fetches };
    delete fetches[key];
    publish({ ...jobs, fetches });
}


export function usePatchJobs(): PatchJobs {
    return useSyncExternalStore(subscribe, () => jobs);
}

export function registerPatchJobs() {
    addEventListener(PATCH_EVENT, onPatchEvent);
    void refreshPatchJobs();
}

export function unregisterPatchJobs() {
    removeEventListener(PATCH_EVENT, onPatchEvent);
    if (poll !== 0) {
        window.clearInterval(poll);
        poll = 0;
    }
}
