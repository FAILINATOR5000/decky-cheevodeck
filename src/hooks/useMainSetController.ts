import { useEffect, useRef } from "react";

import type { Payload, ViewKey } from "../types";
import { forgetMainSetUnless, mainSetPayloadFor, rememberMainSetPayload, useMainViewedSet } from "../utils/mainViewedSet";
import { useGamePayload } from "./useGamePayload";
import { cachedGameSets } from "./useGameSets";

export function useMainSetController(runningPayload: Payload | null, view: ViewKey) {
    const runningId = runningPayload?.gameId ?? null;
    const viewed = useMainViewedSet(runningId);
    useEffect(() => {
        forgetMainSetUnless(runningId);
    }, [runningId]);

    const seed = mainSetPayloadFor(viewed?.gameId);
    const { payload, error } = useGamePayload({
        isActive: viewed != null && (view === "achievements" || view === "unlockHistory" || view === "tracked"),
        viewedUsername: null,
        gameId: viewed?.gameId ?? null,
        seedPayload: seed,
        seedRevalidate: true
    });
    const viewedPayload = viewed == null ? null : payload?.gameId === viewed.gameId ? payload : seed;
    if (viewedPayload) {
        rememberMainSetPayload(viewedPayload);
    }

    const heldRef = useRef<{ runningId: number | null; payload: Payload } | null>(null);
    const held = heldRef.current?.runningId === runningId ? heldRef.current.payload : null;
    const mainPayload = viewed == null ? runningPayload : viewedPayload ?? held ?? runningPayload;
    if (mainPayload && (viewed == null || viewedPayload)) {
        heldRef.current = { runningId, payload: mainPayload };
    }

    const browsingSet = viewed != null && (cachedGameSets(runningId) ?? []).some((set) => set.gameId === viewed.gameId);

    return {
        viewedPayload,
        viewedError: viewed != null && viewedPayload == null ? error : null,
        trackedPayload: browsingSet ? viewedPayload : runningPayload,
        trackedPending: browsingSet && viewedPayload == null && error == null,
        trackedError: browsingSet && viewedPayload == null ? error : null,
        mainPayload,
        mainGameId: viewed?.gameId ?? runningId
    };
}
