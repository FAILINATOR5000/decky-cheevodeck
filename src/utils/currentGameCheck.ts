import { useSyncExternalStore } from "react";

import type { RefreshResponse } from "../types";

let movedAt = 0;

export function noteCurrentGameMoved() {
    movedAt = Date.now();
}

export function currentGameMovedSince(at: number): boolean {
    return movedAt >= at;
}

let checkOnNextMount = false;

export function checkCurrentGameOnNextMount() {
    checkOnNextMount = true;
}

export function takeCheckOnNextMount(): boolean {
    const due = checkOnNextMount;
    checkOnNextMount = false;
    return due;
}

let refreshed: { version: number; result: RefreshResponse | null } = { version: 0, result: null };
const refreshListeners = new Set<() => void>();

export function noteCurrentGameRefreshed(result: RefreshResponse) {
    refreshed = { version: refreshed.version + 1, result };
    for (const listener of refreshListeners) {
        listener();
    }
}

function subscribeRefreshed(listener: () => void): () => void {
    refreshListeners.add(listener);
    return () => {
        refreshListeners.delete(listener);
    };
}

export function useCurrentGameRefreshed() {
    return useSyncExternalStore(subscribeRefreshed, () => refreshed);
}
