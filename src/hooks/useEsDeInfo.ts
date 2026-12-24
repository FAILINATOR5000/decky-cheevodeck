import { useEffect, useState } from "react";

import { getEsDeInfo } from "../api";
import type { EsDeInfo } from "../types";
import { logError } from "../utils/errors";

const infoByGame = new Map<number, EsDeInfo | null>();

export function forgetEsDeInfo() {
    infoByGame.clear();
}

export function useEsDeInfo(gameId: number | null, isActive: boolean) {
    const [, setAnswers] = useState(0);
    const [failedFor, setFailedFor] = useState<number | null>(null);

    useEffect(() => {
        if (!isActive || gameId === null) {
            return;
        }
        let alive = true;
        void (async () => {
            try {
                const answer = await getEsDeInfo(gameId);
                if (answer?.ok) {
                    infoByGame.set(gameId, answer.info ?? null);
                }
            }
            catch (e) {
                logError(`getEsDeInfo ${gameId}`, e);
            }
            if (alive) {
                setFailedFor(infoByGame.has(gameId) ? null : gameId);
                setAnswers((count) => count + 1);
            }
        })();
        return () => {
            alive = false;
        };
    }, [gameId, isActive]);

    return {
        info: gameId === null ? null : infoByGame.get(gameId) ?? null,
        ready: gameId === null || infoByGame.has(gameId) || failedFor === gameId
    };
}
