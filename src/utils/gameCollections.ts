import { useSyncExternalStore } from "react";

import {
    addGameToCollection,
    createGameCollection,
    deleteGameCollection,
    gameCollectionsList,
    removeGameFromCollection,
    renameGameCollection
} from "../api";
import { t, type LanguageCode } from "../locales";
import type { CollectionGame, GameCollection, GameCollectionsResponse, TrackedSetPickerGame } from "../types";
import { logError } from "./errors";
import { isRaGame } from "./raGame";

export const FAVORITES_ID = "favorites";
export const COLLECTION_NAME_MAX = 40;

let collections: GameCollection[] | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function useGameCollections(): GameCollection[] | null {
    return useSyncExternalStore(subscribe, () => collections);
}

async function run(what: string, call: () => Promise<GameCollectionsResponse>): Promise<GameCollectionsResponse> {
    try {
        const result = await call();
        if (Array.isArray(result?.collections)) {
            collections = result.collections;
            for (const listener of listeners) {
                listener();
            }
        }
        return result ?? { ok: false, error: "failed" };
    }
    catch (e) {
        logError(`collections: couldn't ${what}`, e);
        return { ok: false, error: "failed" };
    }
}

function snapshot(game: TrackedSetPickerGame): TrackedSetPickerGame {
    return {
        gameId: game.gameId,
        title: game.title,
        imageIcon: game.imageIcon,
        consoleName: game.consoleName,
        maxPossible: game.maxPossible
    };
}

export function loadGameCollections(): void {
    void run("load the list", () => gameCollectionsList());
}

export function createCollection(name: string, language: LanguageCode, game?: TrackedSetPickerGame) {
    return run("create one", () => createGameCollection(name, t(language, "Favorites"), game ? snapshot(game) : null));
}

export function renameCollection(collectionId: string, name: string, language: LanguageCode) {
    return run("rename one", () => renameGameCollection(collectionId, name, t(language, "Favorites")));
}

export function deleteCollection(collectionId: string) {
    return run("delete one", () => deleteGameCollection(collectionId));
}

export function addToCollection(collectionId: string, game: TrackedSetPickerGame) {
    return run("add a game", () => addGameToCollection(collectionId, snapshot(game)));
}

export function removeFromCollection(collectionId: string, gameId: number) {
    return run("remove a game", () => removeGameFromCollection(collectionId, gameId));
}

export function collectionLabel(collection: GameCollection, language: LanguageCode): string {
    return collection.id === FAVORITES_ID ? t(language, "Favorites") : collection.name;
}

export function sortedCollections(list: GameCollection[], language: LanguageCode): GameCollection[] {
    const favorites = list.filter((collection) => collection.id === FAVORITES_ID);
    const rest = list.filter((collection) => collection.id !== FAVORITES_ID);
    rest.sort((a, b) => a.name.localeCompare(b.name, language));
    return [...favorites, ...rest];
}

export function collectionMosaic(collection: GameCollection): CollectionGame[] {
    return collection.games.filter((game) => isRaGame(game.gameId) || game.imageIcon).sort(byTitle).slice(0, 4);
}

export function mosaicGames(favorites: GameCollection | null, mounted: GameCollection[]): CollectionGame[] {
    return (favorites ? [favorites, ...mounted] : mounted).flatMap(collectionMosaic);
}

export function byTitle(a: TrackedSetPickerGame, b: TrackedSetPickerGame): number {
    const left = a.title.toLowerCase();
    const right = b.title.toLowerCase();
    if (left === right) {
        return 0;
    }
    return left < right ? -1 : 1;
}
