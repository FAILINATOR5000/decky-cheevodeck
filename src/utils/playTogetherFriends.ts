import { multiplayerFriends } from "../api";
import type { MultiplayerFriend } from "../types";
import { logError } from "./errors";

let friends: MultiplayerFriend[] = [];

export function playTogetherFriendFor(ulid: string): MultiplayerFriend | null {
    return (ulid && friends.find((row) => row.ulid === ulid)) || null;
}

export async function readPlayTogetherFriends(): Promise<void> {
    try {
        const state = await multiplayerFriends();
        friends = (state.ok && state.friends) || [];
    }
    catch (e) {
        logError("friend profile: Play Together presence", e);
    }
}
