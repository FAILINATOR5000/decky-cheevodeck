import { useSyncExternalStore } from "react";

import type { Payload } from "../types";

type MainViewedSet = {
    runningId: number;
    gameId: number;
};

let viewed: MainViewedSet | null = null;
const listeners = new Set<() => void>();
const payloads = new Map<number, Payload>();

export function rememberMainSetPayload(payload: Payload) {
    if (payload.gameId != null) {
        payloads.set(payload.gameId, payload);
    }
}

export function mainSetPayloadFor(gameId: number | null | undefined): Payload | null {
    return gameId != null ? payloads.get(gameId) ?? null : null;
}

export function forgetMainSet() {
    payloads.clear();
    viewMainSet(null);
}

export function viewMainSet(next: MainViewedSet | null) {
    if (viewed === next || (viewed && next && viewed.runningId === next.runningId && viewed.gameId === next.gameId)) {
        return;
    }
    viewed = next;
    for (const listener of listeners) {
        listener();
    }
}

export function forgetMainSetUnless(runningId: number | null) {
    if (runningId != null && viewed && viewed.runningId !== runningId) {
        payloads.clear();
        viewMainSet(null);
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function readViewed(): MainViewedSet | null {
    return viewed;
}

export function mainViewedSetFor(runningId: number | null | undefined): MainViewedSet | null {
    return viewed && viewed.runningId === runningId ? viewed : null;
}

export function useMainViewedSet(runningId: number | null): MainViewedSet | null {
    const current = useSyncExternalStore(subscribe, readViewed);
    return current && current.runningId === runningId ? current : null;
}
