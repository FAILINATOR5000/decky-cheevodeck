import { useEffect, useRef, useState } from "react";

import { getGameSets } from "../api";
import type { GameSetRow } from "../types";
import { logError } from "../utils/errors";
import { useSetsLearned } from "../utils/liveSets";

const setsByGame = new Map<number, GameSetRow[]>();
let learnedSeen = 0;

export function cachedGameSets(gameId: number | null): GameSetRow[] | undefined {
    return gameId != null ? setsByGame.get(gameId) : undefined;
}

function rememberSets(gameId: number, rows: GameSetRow[]) {
    setsByGame.set(gameId, rows);
    for (const row of rows) {
        if (!setsByGame.has(row.gameId)) {
            setsByGame.set(row.gameId, rows);
        }
    }
}

export async function primeGameSets(gameId: number): Promise<void> {
    try {
        const result = await getGameSets(gameId, null);
        rememberSets(gameId, Array.isArray(result?.sets) ? result.sets : []);
    }
    catch (e) {
        logError(`getGameSets ${gameId}`, e);
    }
}

function sameSets(a: GameSetRow[], b: GameSetRow[]): boolean {
    return a.length === b.length && a.every((row, index) => (
        row.gameId === b[index].gameId
        && row.title === b[index].title
        && row.label === b[index].label
        && row.imageIcon === b[index].imageIcon
        && row.achievements === b[index].achievements
    ));
}

export function useGameSets(gameId: number | null, isActive: boolean) {
    const [sets, setSets] = useState<GameSetRow[]>(() => (gameId != null ? setsByGame.get(gameId) : undefined) ?? []);
    const [readyFor, setReadyFor] = useState<number | null>(() => (gameId != null && setsByGame.has(gameId) ? gameId : null));
    const setsRef = useRef(sets);
    setsRef.current = sets;

    const inStrip = gameId != null && sets.some((row) => row.gameId === gameId);
    const learned = useSetsLearned();

    useEffect(() => {
        if (!isActive || gameId == null) {
            return;
        }
        if (learned !== learnedSeen) {
            learnedSeen = learned;
            for (const [id, rows] of setsByGame) {
                if (rows.length === 0) {
                    setsByGame.delete(id);
                }
            }
        }
        const current = setsRef.current;
        const known = current.some((row) => row.gameId === gameId) ? current : setsByGame.get(gameId);
        if (known) {
            setsByGame.set(gameId, known);
            setSets((shown) => (sameSets(shown, known) ? shown : known));
            setReadyFor(gameId);
        }
        const baseId = known && known.length > 0 ? known[0].gameId : null;
        let canceled = false;
        void (async () => {
            let rows: GameSetRow[] = [];
            try {
                const result = await getGameSets(gameId, baseId);
                rows = Array.isArray(result?.sets) ? result.sets : [];
            }
            catch (e) {
                logError(`getGameSets ${gameId}`, e);
                if (known) {
                    return;
                }
            }
            if (canceled) {
                return;
            }
            rememberSets(gameId, rows);
            setSets((shown) => (sameSets(shown, rows) ? shown : rows));
            setReadyFor(gameId);
        })();
        return () => {
            canceled = true;
        };
    }, [gameId, isActive, learned]);

    const cached = gameId != null && !inStrip && readyFor !== gameId ? setsByGame.get(gameId) : undefined;
    return {
        sets: inStrip || readyFor === gameId ? sets : cached ?? [],
        ready: inStrip || readyFor === gameId || cached != null
    };
}
