type LatestRichPresence = {
    gameId: number;
    message: string | null;
};

export type SetPresence = {
    baseId: number;
    live: number[];
    appid: number;
    bySet: Record<string, string>;
};

let latest: LatestRichPresence | null = null;
let sets: SetPresence | null = null;
const listeners = new Set<() => void>();

export function noteRichPresence(gameId: number | null | undefined, message: string | null | undefined) {
    if (gameId == null || message === undefined) {
        return;
    }
    const next = message ? message : null;
    if (latest && latest.gameId === gameId && latest.message === next) {
        return;
    }
    latest = { gameId, message: next };
    for (const listener of listeners) {
        listener();
    }
}

export function noteSetPresence(baseId: number | null | undefined, live: unknown, bySet: unknown, appid: number) {
    if (baseId == null || !Array.isArray(live) || bySet === null || typeof bySet !== "object") {
        return;
    }
    const ids = live.filter((id): id is number => typeof id === "number");
    const lines = bySet as Record<string, string>;
    if (sets && sets.baseId === baseId && sets.appid === appid && sameIds(sets.live, ids) && sameLines(sets.bySet, lines)) {
        return;
    }
    sets = { baseId, live: ids, appid, bySet: lines };
    for (const listener of listeners) {
        listener();
    }
}

function sameIds(a: number[], b: number[]): boolean {
    return a.length === b.length && a.every((id, i) => id === b[i]);
}

function sameLines(a: Record<string, string>, b: Record<string, string>): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

export function setPresenceSnapshot(): SetPresence | null {
    return sets;
}

export function subscribeRichPresence(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function latestRichPresence(): LatestRichPresence | null {
    return latest;
}

export function forgetRichPresence() {
    if (latest === null && sets === null) {
        return;
    }
    latest = null;
    sets = null;
    for (const listener of listeners) {
        listener();
    }
}
