import { useEffect, useState } from "react";

import { getGamePayload } from "../api";
import type { Payload } from "../types";
import { logError } from "../utils/errors";

type GameInfo = Pick<Payload, "developer" | "publisher" | "genre" | "released" | "releasedAtGranularity">;

const infoByCore = new Map<number, GameInfo>();
const asking = new Map<number, Promise<void>>();

function infoOf(payload: Payload): GameInfo {
    return {
        developer: payload.developer,
        publisher: payload.publisher,
        genre: payload.genre,
        released: payload.released,
        releasedAtGranularity: payload.releasedAtGranularity
    };
}

export function useCoreGameInfo(coreId: number | null, shown: Payload | null, fetchIfMissing: boolean): GameInfo | null {
    const [, setFetched] = useState(0);
    const own = coreId !== null && shown?.gameId === coreId ? shown : null;
    const known = coreId !== null ? infoByCore.get(coreId) ?? null : null;
    const missing = coreId !== null && own === null && known === null;

    useEffect(() => {
        if (own !== null && coreId !== null) {
            infoByCore.set(coreId, infoOf(own));
        }
    }, [own, coreId]);

    useEffect(() => {
        if (!fetchIfMissing || !missing || coreId === null) {
            return;
        }
        let alive = true;
        let ask = asking.get(coreId);
        if (!ask) {
            ask = getGamePayload(coreId, false, true)
                .then((cached) => (cached?.payload ? cached : getGamePayload(coreId, false)))
                .then((result) => {
                    if (result?.payload) {
                        infoByCore.set(coreId, infoOf(result.payload));
                    }
                })
                .catch((e) => logError(`game info: couldn't read core ${coreId}`, e))
                .finally(() => asking.delete(coreId));
            asking.set(coreId, ask);
        }
        void ask.then(() => {
            if (alive) {
                setFetched((count) => count + 1);
            }
        });
        return () => {
            alive = false;
        };
    }, [coreId, missing, fetchIfMissing]);

    return own !== null ? infoOf(own) : known;
}
