import { useSyncExternalStore } from "react";

import type { Payload } from "../types";

type FriendViewedSet = {
    subject: string;
    gameId: number;
};

let viewed: FriendViewedSet | null = null;
const listeners = new Set<() => void>();
const payloads = new Map<string, Payload>();
let payloadsSubject: string | null = null;
let freshEntryGameId: number | null = null;

export function friendSetSubject(
    ulid: string | null | undefined,
    username: string | null | undefined,
    entryGameId: number | null | undefined
): string | null {
    const who = ulid || username?.toLowerCase();
    return who && entryGameId != null ? `${who}:${entryGameId}` : null;
}

export function rememberFriendSetPayload(subject: string, payload: Payload) {
    if (payload.gameId == null) {
        return;
    }
    if (payloadsSubject !== subject) {
        payloads.clear();
        payloadsSubject = subject;
    }
    payloads.set(`${subject}:${payload.gameId}`, payload);
}

export function friendSetPayloadFor(subject: string | null, gameId: number | null | undefined): Payload | null {
    return subject != null && gameId != null ? payloads.get(`${subject}:${gameId}`) ?? null : null;
}

export function viewFriendSet(next: FriendViewedSet | null) {
    if (viewed === next || (viewed && next && viewed.subject === next.subject && viewed.gameId === next.gameId)) {
        return;
    }
    viewed = next;
    for (const listener of listeners) {
        listener();
    }
}

export function forgetFriendSet() {
    payloads.clear();
    payloadsSubject = null;
    freshEntryGameId = null;
    viewFriendSet(null);
}

export function markFreshFriendEntry(gameId: number) {
    freshEntryGameId = gameId;
}

export function consumeFreshFriendEntry(gameId: number | null): boolean {
    const fresh = gameId != null && freshEntryGameId === gameId;
    freshEntryGameId = null;
    return fresh;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function readViewed(): FriendViewedSet | null {
    return viewed;
}

export function friendViewedSetFor(subject: string | null): FriendViewedSet | null {
    return viewed && subject != null && viewed.subject === subject ? viewed : null;
}

export function useFriendViewedSet(subject: string | null): FriendViewedSet | null {
    const current = useSyncExternalStore(subscribe, readViewed);
    return current && subject != null && current.subject === subject ? current : null;
}
