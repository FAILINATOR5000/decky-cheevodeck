import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type Dispatch,
    type RefObject,
    type SetStateAction
} from "react";
import {
    cacheTrackedCount,
    cacheTrackedIds,
    cacheTrackedNotes,
    cacheTrackedNotesColor,
    bulkToggleTracked,
    getCachedTrackedIds,
    getCachedTrackedNotes,
    getCachedTrackedNotesColor,
    getGamePayload,
    getTrackedAchievements,
    saveTrackedNote,
    saveTrackedCollapsedTags,
    saveTrackedSortForGame
} from "../api";
import type {
    AchievementRow,
    AOSource,
    NoteColor,
    OkResult,
    Payload,
    ReorderDirection,
    TrackedAchievementAction,
    TrackedAchievementSort,
    TrackedNotes,
    TrackedNotesColor,
    TrackedTab
} from "../types";
import type { LanguageCode } from "../locales";
import { earned, metricSortComparator } from "../utils/achievements";
import { logError } from "../utils/errors";
import { useSetUpdates } from "../utils/liveSets";
import { useTagMarking } from "./useTagMarking";
import { landOn, liveOrder, orderAfterGroupMove, stepTo } from "../utils/reorderOrder";

const ORDER_WRITE_SETTLE_MS = 250;
import { openExternalUrl, raAchievementUrl } from "../utils/navigation";
import { groupIdsForTrackedTarget, trackedRemovalLanding, trackedRetagLanding } from "../components/tracked/TrackedListBody";
import { noteSaveErrorKey } from "../utils/noteSaveErrors";
import { overrideRecord } from "../focusRecords";
import { onDataImported } from "../utils/dataTransferImported";
import { useFocusClaim } from "./useFocusClaim";
import { clearedList, clearedRecord } from "../utils/cleared";

type UseTrackedForGameControllerArgs = {
    selectedGameId: number | null;
    mountedRef: RefObject<boolean>;
    isActive: boolean;
    language: LanguageCode;
    setPendingFocusKey: (key: string | null) => void;
    claimBackButton: () => void;
    showAButtonModeTracked: boolean;
    mouseKeyboardMode: boolean;
    trackedAchievementAction: TrackedAchievementAction;
    trackedAchievementSort: TrackedAchievementSort;
    setError: Dispatch<SetStateAction<string | null>>;
    openNoteModal: (
        gameId: number | null,
        achievement: AchievementRow,
        currentNote: string,
        currentColor: NoteColor | null,
        saveNote: (achievementId: number, note: string, color: NoteColor) => Promise<OkResult>
    ) => void;
    saveTrackedAchievementActionWithRollback: (nextValue: TrackedAchievementAction) => Promise<void>;
    activeTrackedTab: TrackedTab;
    currentGameId: number | null;
    currentTrackedLoadedForGameId: number | null;
    currentTrackedSort: TrackedAchievementSort;
    currentTrackedCount: number;
    legacyAchievementLinks: boolean;
    goToAchievementOverviewRef: RefObject<
        ((achievement: AchievementRow, parentGameId: number | null, source: AOSource, viewedUsername: string | null, viewedUserRef: string | null) => void) | null
    >;
};

export function useTrackedForGameController({
    selectedGameId,
    mountedRef,
    isActive,
    language,
    setPendingFocusKey,
    claimBackButton,
    showAButtonModeTracked,
    mouseKeyboardMode,
    trackedAchievementAction,
    trackedAchievementSort,
    setError,
    openNoteModal,
    saveTrackedAchievementActionWithRollback,
    activeTrackedTab,
    currentGameId,
    currentTrackedLoadedForGameId,
    currentTrackedSort,
    currentTrackedCount,
    legacyAchievementLinks,
    goToAchievementOverviewRef
}: UseTrackedForGameControllerArgs) {
    const [payload, setPayload] = useState<Payload | null>(null);
    const [payloadLoading, setPayloadLoading] = useState(false);
    const [payloadError, setPayloadError] = useState<string | null>(null);
    const [trackedIds, setTrackedIds] = useState<number[]>([]);
    const [trackedIdsLoadedForGameId, setTrackedIdsLoadedForGameId] = useState<number | null>(null);
    const [notesByAchievementId, setNotesByAchievementId] = useState<TrackedNotes>({});
    const [notesColorByAchievementId, setNotesColorByAchievementId] = useState<TrackedNotesColor>({});
    const [sort, setSort] = useState<TrackedAchievementSort>(trackedAchievementSort);
    const [collapsedTags, setCollapsedTags] = useState<string[]>([]);
    const [reorderTargetId, setReorderTargetId] = useState<number | null>(null);
    const [reorderInFlight, setReorderInFlight] = useState(false);

    const pendingOrderRef = useRef<{
        gameId: number;
        ids: number[];
        title: string | null;
        consoleName: string | null;
        imageIcon: string | null;
    } | null>(null);
    const orderWriteTimerRef = useRef(0);

    const payloadRef = useRef(payload);
    payloadRef.current = payload;
    const [reorderViaSwap, setReorderViaSwap] = useState(false);

    const payloadForGameRef = useRef<number | null>(null);
    const payloadRunIdRef = useRef(0);

    const rowClaim = useFocusClaim();
    const collapsedTagSet = useMemo(() => new Set(collapsedTags), [collapsedTags]);

    const restorePendingFocusNextTick = useCallback((key: string) => {
        if (mountedRef.current) {
            window.setTimeout(() => {
                if (!mountedRef.current) {
                    return;
                }
                setPendingFocusKey(key);
            }, 0);
        }
    }, [mountedRef, setPendingFocusKey]);

    const restoreFocusAfterRemoval = useCallback(
        (removedAchievementId: number, currentTrackedAchievements: AchievementRow[]) => {
            const landing = trackedRemovalLanding(
                currentTrackedAchievements,
                notesByAchievementId,
                language,
                collapsedTagSet,
                removedAchievementId
            );
            if (landing.claimBack) {
                claimBackButton();
                restorePendingFocusNextTick(landing.focusKey);
                return;
            }
            restorePendingFocusNextTick(landing.focusKey);
            if (landing.claimSlot !== null) {
                rowClaim.claimSlot(landing.claimSlot);
            }
        },
        [notesByAchievementId, collapsedTagSet, language, claimBackButton,
            restorePendingFocusNextTick, rowClaim.claimSlot]
    );

    useEffect(() => {
        payloadRunIdRef.current += 1;
        payloadForGameRef.current = null;

        if (selectedGameId === null) {
            setPayload(null);
            setPayloadLoading(false);
            setPayloadError(null);
            setTrackedIds(clearedList);
            setTrackedIdsLoadedForGameId(null);
            setNotesByAchievementId(clearedRecord);
            setNotesColorByAchievementId(clearedRecord);
            setSort(trackedAchievementSort);
            setCollapsedTags(clearedList);
            return;
        }

        const seededTrackedIds = getCachedTrackedIds(selectedGameId);
        if (seededTrackedIds) {
            setTrackedIds(seededTrackedIds);
        }
        else {
            setTrackedIds([]);
        }
        const seededNotes = getCachedTrackedNotes(selectedGameId);
        setNotesByAchievementId(seededNotes ?? {});
        const seededNotesColor = getCachedTrackedNotesColor(selectedGameId);
        setNotesColorByAchievementId(seededNotesColor ?? {});
        setTrackedIdsLoadedForGameId(null);
        setPayload(null);
        setPayloadError(null);
        setPayloadLoading(true);

        let cancelled = false;

        void (async () => {
            try {
                const result = await getTrackedAchievements(selectedGameId);
                if (cancelled || !mountedRef.current) {
                    return;
                }
                const achievementIds = result.achievementIds ?? [];
                const notes = result.notes ?? {};
                const notesColor = result.notesColor ?? {};
                cacheTrackedCount(selectedGameId, achievementIds.length);
                cacheTrackedIds(selectedGameId, achievementIds);
                cacheTrackedNotes(selectedGameId, notes);
                cacheTrackedNotesColor(selectedGameId, notesColor);
                setTrackedIds(achievementIds);
                setNotesByAchievementId(notes);
                setNotesColorByAchievementId(notesColor);
                setSort(result.sort ?? trackedAchievementSort);
                setCollapsedTags(result.collapsedTags ?? []);
                setTrackedIdsLoadedForGameId(selectedGameId);
            } catch (e) {
                logError("getTrackedAchievements (drill-in)", e);
                if (cancelled || !mountedRef.current) {
                    return;
                }
                setTrackedIds([]);
                setNotesByAchievementId({});
                setNotesColorByAchievementId({});
                setCollapsedTags([]);
                setTrackedIdsLoadedForGameId(selectedGameId);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [mountedRef, selectedGameId]);

    useEffect(() => onDataImported("tracked", (gameId) => {
        if (gameId !== selectedGameId) {
            return;
        }
        void (async () => {
            try {
                const result = await getTrackedAchievements(gameId);
                if (!mountedRef.current) {
                    return;
                }
                const achievementIds = result.achievementIds ?? [];
                cacheTrackedCount(gameId, achievementIds.length);
                cacheTrackedIds(gameId, achievementIds);
                cacheTrackedNotes(gameId, result.notes ?? {});
                cacheTrackedNotesColor(gameId, result.notesColor ?? {});
                setTrackedIds(achievementIds);
                setNotesByAchievementId(result.notes ?? {});
                setNotesColorByAchievementId(result.notesColor ?? {});
                setCollapsedTags(result.collapsedTags ?? []);
            }
            catch (e) {
                logError("getTrackedAchievements (imported)", e);
            }
        })();
    }), [mountedRef, selectedGameId]);

    useEffect(() => {
        if (!isActive || selectedGameId === null || payloadForGameRef.current === selectedGameId) {
            return;
        }
        const gameId = selectedGameId;
        const runId = payloadRunIdRef.current + 1;
        payloadRunIdRef.current = runId;
        payloadForGameRef.current = gameId;
        setPayloadLoading(true);
        setPayloadError(null);
        void (async () => {
            try {
                const result = await getGamePayload(gameId);
                if (payloadRunIdRef.current !== runId || !mountedRef.current) {
                    return;
                }
                if (result?.error) {
                    payloadForGameRef.current = null;
                    setPayloadError(result.error);
                    setPayload(null);
                    return;
                }
                setPayload(result?.payload ?? null);
                setPayloadError(null);
            } catch (e: any) {
                logError("getGamePayload (drill-in)", e);
                if (payloadRunIdRef.current !== runId || !mountedRef.current) {
                    return;
                }
                payloadForGameRef.current = null;
                setPayloadError(
                    String(e?.message || e || "Couldn't load this game's achievements.")
                );
                setPayload(null);
            } finally {
                if (payloadRunIdRef.current === runId && mountedRef.current) {
                    setPayloadLoading(false);
                }
            }
        })();
    }, [isActive, mountedRef, selectedGameId]);

    const setUpdates = useSetUpdates(selectedGameId);
    const seenSetUpdatesRef = useRef({ gameId: selectedGameId, setUpdates });
    const reReadRunRef = useRef(0);
    useEffect(() => {
        const seen = seenSetUpdatesRef.current;
        if (seen.gameId !== selectedGameId) {
            seenSetUpdatesRef.current = { gameId: selectedGameId, setUpdates };
            return;
        }
        if (!isActive || selectedGameId === null || payloadLoading || setUpdates === seen.setUpdates
            || payloadForGameRef.current !== selectedGameId) {
            return;
        }
        seenSetUpdatesRef.current = { gameId: selectedGameId, setUpdates };
        const gameId = selectedGameId;
        const runId = reReadRunRef.current + 1;
        reReadRunRef.current = runId;
        const loadRun = payloadRunIdRef.current;
        void (async () => {
            try {
                const result = await getGamePayload(gameId);
                if (reReadRunRef.current === runId && payloadRunIdRef.current === loadRun
                    && payloadForGameRef.current === gameId && mountedRef.current && result?.payload) {
                    setPayload(result.payload);
                }
            }
            catch (e) {
                logError(`tracked drill-in: re-reading set ${gameId} after its update`, e);
            }
        })();
    }, [isActive, mountedRef, selectedGameId, setUpdates, payloadLoading]);

    const achievementMap = useMemo(() => {
        const map = new Map<number, AchievementRow>();
        for (const achievement of payload?.achievements ?? []) {
            map.set(achievement.id, achievement);
        }
        return map;
    }, [payload]);

    const earnedAchievementIds = useMemo(() => {
        const ids = new Set<number>();
        for (const achievement of payload?.achievements ?? []) {
            if (earned(achievement)) {
                ids.add(achievement.id);
            }
        }
        return ids;
    }, [payload]);

    useEffect(() => {
        if (selectedGameId === null) {
            return;
        }
        if (trackedIdsLoadedForGameId !== selectedGameId) {
            return;
        }
        if (!payload) {
            return;
        }
        if (trackedIds.length <= 0) {
            return;
        }

        const nextTrackedIds = trackedIds.filter((id) => !earnedAchievementIds.has(id));
        if (nextTrackedIds.length === trackedIds.length) {
            return;
        }
        const earnedTrackedIds = trackedIds.filter((id) => earnedAchievementIds.has(id));

        cacheTrackedCount(selectedGameId, nextTrackedIds.length);
        cacheTrackedIds(selectedGameId, nextTrackedIds);
        setTrackedIds(nextTrackedIds);

        void bulkToggleTracked(
            selectedGameId,
            earnedTrackedIds,
            "untrack",
            payload.title ?? null,
            payload.consoleName ?? null,
            payload.imageIcon ?? null,
        ).catch((e) => logError("bulkToggleTracked(validation, drill-in)", e));
    }, [earnedAchievementIds, payload, selectedGameId, trackedIds, trackedIdsLoadedForGameId]);

    useEffect(() => {
        if (trackedAchievementAction !== "reorder") {
            setReorderTargetId(null);
            setReorderInFlight(false);
            setReorderViaSwap(false);
        }
    }, [trackedAchievementAction]);

    useEffect(() => {
        if (sort !== "manual") {
            setReorderTargetId(null);
            setReorderViaSwap(false);
        }
    }, [sort]);

    useEffect(() => {
        if (reorderTargetId === null) {
            return;
        }
        if (!trackedIds.includes(reorderTargetId)) {
            setReorderTargetId(null);
            setReorderViaSwap(false);
        }
    }, [reorderTargetId, trackedIds]);

    const trackedAchievements = useMemo(() => {
        const trackedRows = trackedIds
            .map((id) => achievementMap.get(id))
            .filter((achievement): achievement is AchievementRow => Boolean(achievement))
            .filter((achievement) => !earned(achievement));

        if (sort === "manual") {
            return trackedRows;
        }

        const metricComparator = metricSortComparator(sort);
        if (metricComparator) {
            return [...trackedRows].sort(metricComparator);
        }

        const sorted = [...trackedRows].sort((a, b) => (a.displayOrder - b.displayOrder) || (a.id - b.id));
        return sorted;
    }, [trackedIds, achievementMap, sort]);

    const trackedReady =
        selectedGameId !== null
            && payload !== null
            && trackedIdsLoadedForGameId === selectedGameId;

    useEffect(function keepReorderWhereItFits() {
        if (trackedAchievementAction !== "reorder") {
            return;
        }

        let reorderFitsActiveContext = false;
        if (activeTrackedTab === "thisGame") {
            const ready = currentGameId != null && currentTrackedLoadedForGameId === currentGameId;
            if (!ready) {
                return;
            }
            reorderFitsActiveContext = currentTrackedSort === "manual" && currentTrackedCount >= 2;
        }
        else if (activeTrackedTab === "otherGames") {
            if (selectedGameId === null) {
                reorderFitsActiveContext = false;
            }
            else if (!trackedReady) {
                return;
            }
            else {
                reorderFitsActiveContext = sort === "manual" && trackedIds.length >= 2;
            }
        }
        else {
            reorderFitsActiveContext = false;
        }

        if (!reorderFitsActiveContext) {
            void saveTrackedAchievementActionWithRollback("editNote");
        }
    }, [
        trackedAchievementAction,
        activeTrackedTab,
        selectedGameId,
        currentGameId,
        currentTrackedLoadedForGameId,
        currentTrackedSort,
        currentTrackedCount,
        trackedReady,
        sort,
        trackedIds.length,
        saveTrackedAchievementActionWithRollback
    ]);

    const onToggleCollapsedTag = useCallback((key: string) => {
        if (selectedGameId === null) {
            return;
        }
        setCollapsedTags((previous) => {
            const next = previous.includes(key)
                ? previous.filter((entry) => entry !== key)
                : [...previous, key];
            void saveTrackedCollapsedTags(selectedGameId, next).catch((e) => {
                logError("saveTrackedCollapsedTags (drill-in)", e);
            });
            return next;
        });
    }, [selectedGameId]);

    const landingInputsRef = useRef({ trackedAchievements, notesByAchievementId, collapsedTagSet, language });
    landingInputsRef.current = { trackedAchievements, notesByAchievementId, collapsedTagSet, language };

    const onSaveTrackedNote = useCallback(
        async (achievementId: number, note: string, color: NoteColor, entryId?: number | null): Promise<OkResult> => {
            if (selectedGameId === null) {
                return { ok: false, error: "No game selected." };
            }
            const inputs = landingInputsRef.current;
            const landingId = trackedRetagLanding(
                inputs.trackedAchievements,
                inputs.notesByAchievementId,
                inputs.language,
                inputs.collapsedTagSet,
                achievementId,
                note
            );

            let result;
            try {
                result = await saveTrackedNote(selectedGameId, achievementId, note, color);
            } catch (e: any) {
                logError("onSaveTrackedNote (drill-in)", e);
                return { ok: false, error: "Couldn't save your note." };
            }
            if (!result?.ok) {
                return { ok: false, error: noteSaveErrorKey(result?.error, "Couldn't save your note.") };
            }
            if (landingId !== null && entryId != null) {
                overrideRecord(entryId, { focusKey: `achievement:${landingId}` });
            }
            const nextNotes = result.notes ?? {};
            const nextNotesColor = result.notesColor ?? {};
            cacheTrackedNotes(selectedGameId, nextNotes);
            cacheTrackedNotesColor(selectedGameId, nextNotesColor);
            if (!mountedRef.current) {
                return { ok: true };
            }
            setNotesByAchievementId(nextNotes);
            setNotesColorByAchievementId(nextNotesColor);
            if (Array.isArray(result.collapsedTags)) {
                setCollapsedTags(result.collapsedTags);
            }
            return { ok: true };
        },
        [mountedRef, selectedGameId]
    );

    const onSortChange = async (nextSort: TrackedAchievementSort) => {
        if (selectedGameId === null) {
            return;
        }
        const previousSort = sort;
        setSort(nextSort);
        try {
            const result = await saveTrackedSortForGame(selectedGameId, nextSort);
            if (!mountedRef.current) {
                return;
            }
            if (!result?.ok) {
                setSort(previousSort);
                return;
            }
            if (result.sort && result.sort !== nextSort) {
                setSort(result.sort);
            }
            const effectiveSort = result.sort ?? nextSort;
            if (effectiveSort !== "manual" && trackedAchievementAction === "reorder") {
                void saveTrackedAchievementActionWithRollback("editNote");
            }
        } catch (e: any) {
            logError("onSortChange (drill-in)", e);
            if (!mountedRef.current) {
                return;
            }
            setSort(previousSort);
        }
    };

    const onReorderSwap = useCallback(
        async (pressedId: number, allowSwap = true) => {
            if (selectedGameId === null || !payload) {
                return;
            }
            if (sort !== "manual") {
                return;
            }
            if (reorderTargetId === null) {
                setReorderViaSwap(false);
                setReorderTargetId(pressedId);
                return;
            }
            if (pressedId === reorderTargetId) {
                setReorderViaSwap(false);
                setReorderTargetId(null);
                return;
            }

            const selectedGroup = groupIdsForTrackedTarget(
                trackedAchievements,
                notesByAchievementId,
                reorderTargetId
            );
            const sameGroup = selectedGroup !== null && selectedGroup.includes(pressedId);
            if (!allowSwap || !sameGroup) {
                setReorderViaSwap(false);
                setReorderTargetId(pressedId);
                return;
            }

            if (reorderInFlight) {
                return;
            }

            const current = trackedIds.slice();
            const fromIndex = current.indexOf(reorderTargetId);
            const toIndex = current.indexOf(pressedId);
            if (fromIndex < 0 || toIndex < 0) {
                return;
            }

            const swapped = current.slice();
            const held = swapped[fromIndex];
            swapped[fromIndex] = swapped[toIndex];
            swapped[toIndex] = held;

            const movedId = reorderTargetId;

            setReorderInFlight(true);
            setError(null);
            try {
                const result = await bulkToggleTracked(
                    selectedGameId,
                    swapped,
                    "reorder",
                    payload.title ?? null,
                    payload.consoleName ?? null,
                    payload.imageIcon ?? null
                );
                if (!mountedRef.current) {
                    return;
                }
                const achievementIds = result.achievementIds ?? [];
                const notes = result.notes ?? {};
                const notesColor = result.notesColor ?? {};
                cacheTrackedCount(selectedGameId, achievementIds.length);
                cacheTrackedIds(selectedGameId, achievementIds);
                cacheTrackedNotes(selectedGameId, notes);
                cacheTrackedNotesColor(selectedGameId, notesColor);
                setTrackedIds(achievementIds);
                setNotesByAchievementId(notes);
                setNotesColorByAchievementId(notesColor);
                if (result.sort) {
                    setSort(result.sort);
                }
                setReorderViaSwap(true);
                setReorderTargetId(movedId);
            } catch (e: any) {
                logError("onReorderSwap (drill-in)", e);
                if (!mountedRef.current) {
                    return;
                }
                setError(String(e?.message || e || "Couldn't reorder tracked achievements."));
            } finally {
                if (mountedRef.current) {
                    setReorderInFlight(false);
                }
            }
        },
        [
            mountedRef,
            notesByAchievementId,
            payload,
            reorderInFlight,
            reorderTargetId,
            selectedGameId,
            setError,
            sort,
            trackedAchievements,
            trackedIds
        ]
    );

    const clearReorderSelection = () => {
        setReorderTargetId(null);
        setReorderViaSwap(false);
    };

    const onViewInfo = useCallback(
        async (achievement: AchievementRow) => {
            if (selectedGameId === null) {
                return;
            }
            clearReorderSelection();
            setError(null);
            if (legacyAchievementLinks) {
                await openExternalUrl(raAchievementUrl(achievement.id));
                return;
            }
            goToAchievementOverviewRef.current?.(achievement, selectedGameId, "tracked", null, null);
        },
        [goToAchievementOverviewRef, legacyAchievementLinks, selectedGameId, setError]
    );

    const onEditNote = useCallback(
        (achievement: AchievementRow) => {
            if (selectedGameId === null) {
                return;
            }
            clearReorderSelection();
            setError(null);
            const currentNote = notesByAchievementId[String(achievement.id)] ?? "";
            const currentColor = notesColorByAchievementId[String(achievement.id)] ?? null;
            openNoteModal(selectedGameId, achievement, currentNote, currentColor, onSaveTrackedNote);
        },
        [
            notesByAchievementId,
            notesColorByAchievementId,
            onSaveTrackedNote,
            openNoteModal,
            selectedGameId,
            setError
        ]
    );

    const onUntrack = useCallback(
        async (achievement: AchievementRow) => {
            if (selectedGameId === null || !payload) {
                return;
            }
            clearReorderSelection();
            setError(null);
            try {
                const result = await bulkToggleTracked(
                    selectedGameId,
                    [achievement.id],
                    "untrack",
                    payload.title ?? null,
                    payload.consoleName ?? null,
                    payload.imageIcon ?? null
                );
                if (!mountedRef.current) {
                    return;
                }
                const achievementIds = result.achievementIds ?? [];
                const notes = result.notes ?? {};
                const notesColor = result.notesColor ?? {};
                cacheTrackedCount(selectedGameId, achievementIds.length);
                cacheTrackedIds(selectedGameId, achievementIds);
                cacheTrackedNotes(selectedGameId, notes);
                cacheTrackedNotesColor(selectedGameId, notesColor);
                setTrackedIds(achievementIds);
                setNotesByAchievementId(notes);
                setNotesColorByAchievementId(notesColor);
                if (result.sort) {
                    setSort(result.sort);
                }
                if (Array.isArray(result.collapsedTags)) {
                    setCollapsedTags(result.collapsedTags);
                }
                restoreFocusAfterRemoval(achievement.id, trackedAchievements);
            } catch (e: any) {
                logError("onUntrack (drill-in)", e);
                if (!mountedRef.current) {
                    return;
                }
                setError(String(e?.message || e || "Couldn't update tracked achievements."));
            }
        },
        [mountedRef, payload, selectedGameId, setError, trackedAchievements, restoreFocusAfterRemoval]
    );

    const onAchievementClick = useCallback(
        async (achievement: AchievementRow, _currentTrackedAchievements: AchievementRow[]) => {
            const effectiveTrackedAction: TrackedAchievementAction = mouseKeyboardMode
                ? (showAButtonModeTracked ? trackedAchievementAction : "untrack")
                : "info";

            if (effectiveTrackedAction === "info") {
                await onViewInfo(achievement);
                return;
            }
            if (effectiveTrackedAction === "editNote") {
                onEditNote(achievement);
                return;
            }
            if (effectiveTrackedAction === "reorder") {
                setError(null);
                void onReorderSwap(achievement.id);
                return;
            }
            await onUntrack(achievement);
        },
        [
            mouseKeyboardMode,
            onEditNote,
            onReorderSwap,
            onUntrack,
            onViewInfo,
            setError,
            showAButtonModeTracked,
            trackedAchievementAction
        ]
    );

    const visibleOrder = useCallback(
        () => liveOrder(pendingOrderRef.current?.ids ?? null, trackedIds),
        [trackedIds]
    );

    const flushOrderWrite = useCallback(async () => {
        const pending = pendingOrderRef.current;
        if (pending === null) {
            return;
        }
        const gameId = pending.gameId;
        setReorderInFlight(true);
        try {
            const result = await bulkToggleTracked(
                gameId,
                pending.ids,
                "reorder",
                pending.title,
                pending.consoleName,
                pending.imageIcon
            );
            if (pendingOrderRef.current === pending) {
                pendingOrderRef.current = null;
            }
            if (!mountedRef.current) {
                return;
            }
            const achievementIds = result.achievementIds ?? [];
            const notes = result.notes ?? {};
            const notesColor = result.notesColor ?? {};
            cacheTrackedCount(gameId, achievementIds.length);
            cacheTrackedIds(gameId, achievementIds);
            cacheTrackedNotes(gameId, notes);
            cacheTrackedNotesColor(gameId, notesColor);
            setTrackedIds(achievementIds);
            setNotesByAchievementId(notes);
            setNotesColorByAchievementId(notesColor);
            if (result.sort) {
                setSort(result.sort);
            }
        } catch (e: any) {
            logError("onReorderMove (drill-in)", e);
            if (!mountedRef.current) {
                return;
            }
            setError(String(e?.message || e || "Couldn't reorder tracked achievements."));
        } finally {
            if (mountedRef.current) {
                setReorderInFlight(false);
            }
        }
    }, [mountedRef, setError]);

    const applyOrder = useCallback((gameId: number, next: number[]) => {
        const payloadNow = payloadRef.current;
        pendingOrderRef.current = {
            gameId,
            ids: next,
            title: payloadNow?.title ?? null,
            consoleName: payloadNow?.consoleName ?? null,
            imageIcon: payloadNow?.imageIcon ?? null
        };
        setTrackedIds(next);
        cacheTrackedIds(gameId, next);
        if (orderWriteTimerRef.current !== 0) {
            window.clearTimeout(orderWriteTimerRef.current);
        }
        orderWriteTimerRef.current = window.setTimeout(() => {
            orderWriteTimerRef.current = 0;
            void flushOrderWrite();
        }, ORDER_WRITE_SETTLE_MS);
    }, [flushOrderWrite]);

    useEffect(function writeAnyUnsettledOrderOnTheWayOut() {
        return () => {
            if (orderWriteTimerRef.current === 0) {
                return;
            }
            window.clearTimeout(orderWriteTimerRef.current);
            orderWriteTimerRef.current = 0;
            const pending = pendingOrderRef.current;
            if (pending === null) {
                return;
            }
            void bulkToggleTracked(
                pending.gameId,
                pending.ids,
                "reorder",
                pending.title,
                pending.consoleName,
                pending.imageIcon
            ).catch((e) => logError("bulkToggleTracked (on the way out, drill-in)", e));
        };
    }, []);

    const onReorderMove = useCallback(
        (direction: ReorderDirection, groupIds?: number[] | null) => {
            if (selectedGameId === null || !payload || sort !== "manual" || reorderTargetId === null) {
                return;
            }
            const next = orderAfterGroupMove(
                visibleOrder(),
                groupIds ?? null,
                reorderTargetId,
                stepTo(direction)
            );
            if (next === null) {
                return;
            }
            setError(null);
            setReorderViaSwap(false);
            applyOrder(selectedGameId, next);
        },
        [applyOrder, payload, reorderTargetId, selectedGameId, setError, sort, visibleOrder]
    );

    const onReorderToward = useCallback(
        (landedAchievementId: number, groupIds?: number[] | null) => {
            if (selectedGameId === null || sort !== "manual" || reorderTargetId === null) {
                return;
            }
            if (landedAchievementId === reorderTargetId) {
                return;
            }
            const next = orderAfterGroupMove(
                visibleOrder(),
                groupIds ?? null,
                reorderTargetId,
                landOn(landedAchievementId)
            );
            if (next === null) {
                return;
            }
            setError(null);
            setReorderViaSwap(true);
            applyOrder(selectedGameId, next);
        },
        [applyOrder, reorderTargetId, selectedGameId, setError, sort, visibleOrder]
    );

    const tagMarking = useTagMarking({
        selectedGameId,
        language,
        trackedIds,
        notesByAchievementId,
        isActive,
        mountedRef,
        setNotesByAchievementId,
        setNotesColorByAchievementId,
        setCollapsedTags
    });

    return {
        state: {
            payload,
            payloadLoading,
            payloadError,
            trackedReady,
            trackedAchievements,
            trackedIds,
            notesByAchievementId,
            notesColorByAchievementId,
            sort,
            collapsedTags,
            reorderTargetId,
            reorderViaSwap,
            rowClaim,
            tagMarkedIds: tagMarking.tagMarkedIds,
            tagMarkCount: tagMarking.tagMarkCount,
            lastTag: tagMarking.lastTag,
            applyingTag: tagMarking.applyingTag,
            canApplyTag: tagMarking.canApplyTag
        },
        actions: {
            onToggleTagMark: tagMarking.onToggleTagMark,
            onApplyMarkedTag: tagMarking.onApplyMarkedTag,
            onAchievementClick,
            onUntrack,
            onEditNote,
            onReorderSwap,
            onToggleCollapsedTag,
            onSaveTrackedNote,
            onSortChange,
            onReorderMove,
            onReorderToward
        }
    };
}
