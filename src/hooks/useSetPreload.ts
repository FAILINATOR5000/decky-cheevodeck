import { useEffect, useRef } from "react";

import { getCachedFriendGame } from "../api";
import type { GameSetRow, Payload } from "../types";
import { logError } from "../utils/errors";

export function useSetPreload(sets: GameSetRow[], userRef: string, isActive: boolean, loaded: Payload | null) {
    const ids = isActive && sets.length > 1 ? sets.map((set) => set.gameId).join(",") : "";
    const key = ids ? `${userRef}|${ids}` : "";
    const savedRef = useRef({ key: "", saved: new Map<number, Payload>() });

    useEffect(() => {
        const saved = new Map<number, Payload>();
        savedRef.current = { key: ids ? `${userRef}|${ids}` : "", saved };
        if (!ids) {
            return;
        }
        for (const id of ids.split(",").map(Number)) {
            getCachedFriendGame(userRef, id)
                .then((result) => {
                    if (result?.payload?.gameId === id && !saved.has(id)) {
                        saved.set(id, result.payload);
                    }
                })
                .catch((e) => logError(`set preload ${id}`, e));
        }
    }, [ids, userRef]);

    const current = savedRef.current.key === key ? savedRef.current.saved : null;
    if (current && loaded?.gameId != null && sets.some((set) => set.gameId === loaded.gameId)) {
        current.set(loaded.gameId, loaded);
    }
    return (gameId: number | null | undefined) => (gameId != null ? current?.get(gameId) ?? null : null);
}
