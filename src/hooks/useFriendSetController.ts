import { useMemo } from "react";

import type { UnlockHistorySource } from "../pages/UnlockHistoryPage";
import type { FriendGamePayload, FriendRow, Payload, ViewKey } from "../types";
import { friendSetPayloadFor, friendSetSubject, rememberFriendSetPayload, useFriendViewedSet } from "../utils/friendViewedSet";
import { userRefFor } from "../utils/friends";
import { useGamePayload } from "./useGamePayload";

export type FriendSet = {
    game: FriendGamePayload | null;
    loading: boolean;
    error: string | null;
};

export function useFriendSetController(
    friendGamePayload: FriendGamePayload | null,
    selectedFriend: FriendRow | null,
    view: ViewKey,
    unlockHistorySource: UnlockHistorySource
): FriendSet {
    const entryId = friendGamePayload?.selectedGameId ?? null;
    const friendName = selectedFriend?.username ?? friendGamePayload?.friendUsername ?? null;
    const subject = friendSetSubject(friendGamePayload?.ulid || selectedFriend?.ulid, friendName, entryId);
    const viewed = useFriendViewedSet(subject);
    const tile = viewed != null && viewed.gameId !== entryId ? viewed.gameId : null;
    const self = selectedFriend?.isSelf === true;
    const viewedUsername = self ? null : friendName;
    let viewedUserRef: string | null = null;
    if (!self && selectedFriend) {
        viewedUserRef = userRefFor(selectedFriend);
    }
    else if (!self) {
        viewedUserRef = friendGamePayload?.ulid || friendName;
    }
    const askable = self || Boolean(friendName);
    const seed = useMemo(() => friendSetPayloadFor(subject, tile), [subject, tile]);
    const { payload, error, needsSettings, loadedGameId, loadedViewedUsername } = useGamePayload({
        isActive: view === "friendGame"
            || (view === "unlockHistory" && unlockHistorySource === "friendGame")
            || view === "friendCompare",
        viewedUsername,
        viewedUserRef,
        gameId: askable ? tile : null,
        seedPayload: seed,
        seedRevalidate: true
    });
    const fresh: Payload | null =
        tile != null && payload != null && loadedGameId === tile && loadedViewedUsername === viewedUsername ? payload : null;
    if (fresh && subject) {
        rememberFriendSetPayload(subject, fresh);
    }
    const tilePayload = fresh ?? seed;
    const loading = tile != null && tilePayload == null && error == null && !needsSettings;
    let tileError: string | null = null;
    if (tile != null && tilePayload == null) {
        tileError = needsSettings ? "Couldn't load this game's achievements." : error;
    }

    const game = useMemo(() => {
        if (friendGamePayload == null || tile == null) {
            return friendGamePayload;
        }
        return {
            ...friendGamePayload,
            selectedGameId: tile,
            selectedGameTitle: tilePayload?.title ?? friendGamePayload.selectedGameTitle,
            payload: tilePayload
        };
    }, [friendGamePayload, tile, tilePayload]);

    return useMemo(() => ({ game, loading, error: tileError }), [game, loading, tileError]);
}
