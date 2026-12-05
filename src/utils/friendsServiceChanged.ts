const listeners = new Set<(on: boolean) => void>();

export function announceFriendsServiceChanged(on: boolean): void {
    for (const listener of listeners) {
        listener(on);
    }
}

export function subscribeFriendsServiceChanged(listener: (on: boolean) => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
