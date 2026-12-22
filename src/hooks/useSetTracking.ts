import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
    cacheTrackedCount,
    cacheTrackedIds,
    cacheTrackedNotes,
    cacheTrackedNotesColor,
    getCachedTrackedIds,
    getCachedTrackedNotes,
    getCachedTrackedNotesColor,
    getTrackedAchievements,
    toggleTrackedAchievement
} from "../api";
import type { AchievementRow, Payload, TrackedNotes, TrackedNotesColor } from "../types";
import { earned } from "../utils/achievements";
import { onDataImported } from "../utils/dataTransferImported";
import { logError } from "../utils/errors";
import { recordMilestoneEvent } from "../utils/milestoneEvents";

type SetTracked = { gameId: number; ids: number[]; notes: TrackedNotes; notesColor: TrackedNotesColor };

const NO_IDS: number[] = [];
const NO_NOTES: TrackedNotes = {};
const NO_COLORS: TrackedNotesColor = {};

function remember(next: SetTracked) {
    cacheTrackedCount(next.gameId, next.ids.length);
    cacheTrackedIds(next.gameId, next.ids);
    cacheTrackedNotes(next.gameId, next.notes);
    cacheTrackedNotesColor(next.gameId, next.notesColor);
}

function fromCache(gameId: number | null): SetTracked | null {
    if (gameId == null) {
        return null;
    }
    return {
        gameId,
        ids: getCachedTrackedIds(gameId) ?? NO_IDS,
        notes: getCachedTrackedNotes(gameId) ?? NO_NOTES,
        notesColor: getCachedTrackedNotesColor(gameId) ?? NO_COLORS
    };
}

export function useSetTracking(payload: Payload | null, isActive: boolean) {
    const gameId = payload?.gameId ?? null;
    const seeded = useMemo(() => fromCache(gameId), [gameId]);
    const [loaded, setLoaded] = useState<SetTracked | null>(null);
    const current = loaded?.gameId === gameId ? loaded : seeded;
    const payloadRef = useRef(payload);
    payloadRef.current = payload;
    const toggledRef = useRef(0);
    const [reloadToken, setReloadToken] = useState(0);
    useEffect(() => onDataImported("tracked", (importedId) => {
        if (importedId === payloadRef.current?.gameId) {
            setReloadToken((token) => token + 1);
        }
    }), []);
    const keep = useCallback((next: SetTracked) => {
        remember(next);
        if (payloadRef.current?.gameId === next.gameId) {
            setLoaded(next);
        }
    }, []);

    useEffect(() => {
        if (!isActive || gameId == null) {
            return;
        }
        let alive = true;
        const toggled = toggledRef.current;
        getTrackedAchievements(gameId)
            .then((result) => {
                if (alive && toggled === toggledRef.current) {
                    keep({
                        gameId,
                        ids: Array.isArray(result?.achievementIds) ? result.achievementIds : NO_IDS,
                        notes: result?.notes ?? NO_NOTES,
                        notesColor: result?.notesColor ?? NO_COLORS
                    });
                }
            })
            .catch((e) => logError(`sets: couldn't read what's tracked in ${gameId}`, e));
        return () => {
            alive = false;
        };
    }, [isActive, gameId, reloadToken]);

    const toggle = useCallback(async (achievement: AchievementRow) => {
        const payload = payloadRef.current;
        if (payload?.gameId == null || earned(achievement)) {
            return;
        }
        const setId = payload.gameId;
        toggledRef.current += 1;
        try {
            const result = await toggleTrackedAchievement(
                setId,
                achievement.id,
                payload.title ?? null,
                payload.consoleName ?? null,
                payload.imageIcon ?? null
            );
            const ids = result.achievementIds ?? NO_IDS;
            if (ids.includes(achievement.id)) {
                recordMilestoneEvent("track");
            }
            keep({ gameId: setId, ids, notes: result.notes ?? NO_NOTES, notesColor: result.notesColor ?? NO_COLORS });
        }
        catch (e) {
            logError(`sets: couldn't track ${achievement.id} in ${setId}`, e);
        }
    }, [keep]);

    return {
        trackedIds: current?.ids ?? NO_IDS,
        notes: current?.notes ?? NO_NOTES,
        notesColor: current?.notesColor ?? NO_COLORS,
        toggle
    };
}
