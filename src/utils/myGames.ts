import { useSyncExternalStore } from "react";

import { myGamesList, refreshMyGames, saveGameKindFilter, saveGameSearchTab, saveMyGamesLastSystemId } from "../api";
import type { GameKindFilter, MyGamesList } from "../types";
import { logError } from "./errors";

type MyGamesFailure = "" | "error" | "needsSettings";

type MyGamesStore = {
    listing: MyGamesList | null;
    fetching: "" | "quiet" | "loud";
    failure: MyGamesFailure;
    settled: boolean;
};

let store: MyGamesStore = { listing: null, fetching: "", failure: "", settled: false };
let inFlight: Promise<void> | null = null;
let fetchesDone = 0;
let filterPresses = 0;
const listeners = new Set<() => void>();

function publish(next: Partial<MyGamesStore>) {
    store = { ...store, ...next };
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

export function useMyGames(): MyGamesStore {
    return useSyncExternalStore(subscribe, () => store);
}

function usable(result: MyGamesList | null | undefined): result is MyGamesList {
    return Boolean(result?.ok) && Array.isArray(result?.games);
}

export function myGamesLoading(state: MyGamesStore): boolean {
    if (state.listing === null) {
        return false;
    }
    const nothingToShow = !state.listing.scanned && !state.listing.cached;
    return nothingToShow && !state.failure && (state.fetching !== "" || !state.settled);
}

function keepingFilter(answer: MyGamesList, pressesBefore: number): MyGamesList {
    if (answer.kindFilter === null || pressesBefore === filterPresses) {
        return answer;
    }
    return { ...answer, kindFilter: store.listing?.kindFilter ?? answer.kindFilter };
}

export async function readMyGames(): Promise<MyGamesList | null> {
    const startedAt = fetchesDone;
    const pressesBefore = filterPresses;
    try {
        const result = await myGamesList();
        if (usable(result) && startedAt === fetchesDone) {
            publish({ listing: keepingFilter(result, pressesBefore) });
        }
    }
    catch (e) {
        logError("myGamesList", e);
    }
    return store.listing;
}

export function rememberMyGamesSystem(systemId: number): void {
    if (store.listing) {
        publish({ listing: { ...store.listing, recentSystemId: systemId } });
    }
    void saveMyGamesLastSystemId(systemId).catch((e) => logError("saveMyGamesLastSystemId", e));
}

export function rememberSearchTab(tab: MyGamesList["searchTab"]): void {
    if (store.listing) {
        publish({ listing: { ...store.listing, searchTab: tab } });
    }
    void saveGameSearchTab(tab).catch((e) => logError("saveGameSearchTab", e));
}

export function setGameKindFilter(next: GameKindFilter): void {
    filterPresses += 1;
    if (store.listing) {
        publish({ listing: { ...store.listing, kindFilter: next } });
    }
    void saveGameKindFilter(next).catch((e) => logError("saveGameKindFilter", e));
}

export function fetchMyGames(loud: boolean): void {
    if (inFlight) {
        if (loud && store.fetching === "quiet") {
            publish({ fetching: "loud", failure: "" });
        }
        return;
    }
    publish({ fetching: loud ? "loud" : "quiet", failure: "" });
    inFlight = (async () => {
        let failure: MyGamesFailure = "";
        let answer: MyGamesList | null = null;
        const pressesBefore = filterPresses;
        try {
            const result = await refreshMyGames();
            if (usable(result)) {
                answer = result;
            }
            if (result?.needsSettings) {
                failure = "needsSettings";
            }
            else if (!usable(result) || result.error) {
                failure = "error";
            }
        }
        catch (e) {
            logError("refreshMyGames", e);
            failure = "error";
        }
        fetchesDone += 1;
        inFlight = null;
        publish({
            listing: answer ? keepingFilter(answer, pressesBefore) : store.listing,
            fetching: "",
            failure: store.fetching === "loud" ? failure : "",
            settled: true
        });
    })();
}
