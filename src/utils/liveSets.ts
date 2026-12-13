import { useSyncExternalStore } from "react";

const updates = new Map<number, number>();
const listeners = new Set<() => void>();

export function noteUpdatedSets(gameIds: number[] | undefined) {
    if (!Array.isArray(gameIds) || gameIds.length === 0) {
        return;
    }
    for (const gameId of gameIds) {
        updates.set(gameId, (updates.get(gameId) ?? 0) + 1);
    }
    for (const listener of listeners) {
        listener();
    }
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useSetUpdates(gameId: number | null): number {
    return useSyncExternalStore(subscribe, () => (gameId == null ? 0 : updates.get(gameId) ?? 0));
}

let learned = 0;

export function noteSetsLearned(answer: object | null | undefined) {
    if (!answer || !("setsLearned" in answer) || answer.setsLearned !== true) {
        return;
    }
    learned += 1;
    for (const listener of listeners) {
        listener();
    }
}

export function useSetsLearned(): number {
    return useSyncExternalStore(subscribe, () => learned);
}
