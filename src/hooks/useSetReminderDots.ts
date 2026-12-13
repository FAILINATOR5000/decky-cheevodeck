import { addEventListener, removeEventListener } from "@decky/api";
import { useEffect, useState } from "react";

import { NOTIFICATION_EVENT, loadGameNotesReminderDots } from "../api";
import type { GameSetRow } from "../types";
import { logError } from "../utils/errors";

const NO_DOTS: Record<string, boolean> = {};

export function useSetReminderDots(sets: GameSetRow[], isActive: boolean): Record<string, boolean> {
    const ids = sets.length > 1 ? sets.map((set) => set.gameId).join(",") : "";
    const [read, setRead] = useState<{ ids: string; dots: Record<string, boolean> } | null>(null);
    const [fired, setFired] = useState(0);

    useEffect(() => {
        const onNotification = (payload: { type?: string }) => {
            if (payload?.type === "noteReminder") {
                setFired((count) => count + 1);
            }
        };
        addEventListener(NOTIFICATION_EVENT, onNotification);
        return () => {
            removeEventListener(NOTIFICATION_EVENT, onNotification);
        };
    }, []);

    useEffect(() => {
        if (!isActive || !ids) {
            return;
        }
        let alive = true;
        loadGameNotesReminderDots(ids.split(",").map(Number))
            .then((result) => {
                if (alive) {
                    setRead({ ids, dots: result?.dots ?? NO_DOTS });
                }
            })
            .catch((e) => logError("sets: couldn't read the strip's reminder dots", e));
        return () => {
            alive = false;
        };
    }, [isActive, ids, fired]);

    return read?.ids === ids ? read.dots : NO_DOTS;
}
