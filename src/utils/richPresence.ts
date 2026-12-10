type LatestRichPresence = {
    gameId: number;
    message: string | null;
};

let latest: LatestRichPresence | null = null;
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
    if (latest === null) {
        return;
    }
    latest = null;
    for (const listener of listeners) {
        listener();
    }
}
