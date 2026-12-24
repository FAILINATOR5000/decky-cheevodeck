import {
    useCallback,
    useEffect,
    useRef,
    type Dispatch,
    type RefObject,
    type SetStateAction
} from "react";
import { checkCurrentGame, clearResumeState, logFocusDebug, refreshCurrentGame, saveResumeState, systemListDue } from "../api";
import { rootMountReason } from "../focusRecords";
import type { LanguageCode } from "../locales";
import type { Payload, ResumeState, ViewKey } from "../types";
import { noteCurrentGameMoved, takeCheckOnNextMount, useCurrentGameRefreshed } from "../utils/currentGameCheck";
import { noteSetsLearned, noteUpdatedSets } from "../utils/liveSets";
import { noteRichPresence } from "../utils/richPresence";
import { isNonRaGame } from "../utils/raGame";
import { logError } from "../utils/errors"
import { t } from "../locales"

type BootstrapState = {
    username: string;
    hasApiKey: boolean;
    autoRefresh: boolean;
    payload: Payload | null;
};

const SYSTEM_INFO_COVER_LIMIT_MS = 30_000;

type UseGameDataControllerArgs = {
    mountedRef: RefObject<boolean>;
    payloadRef: RefObject<Payload | null>;
    payload: Payload | null;
    setPayload: Dispatch<SetStateAction<Payload | null>>;
    setLoadingText: Dispatch<SetStateAction<string>>;
    username: string;
    hasApiKey: boolean;
    autoRefresh: boolean;
    language: LanguageCode;
    setLoading: Dispatch<SetStateAction<boolean>>;
    setError: Dispatch<SetStateAction<string | null>>;
    setCheckingGame: Dispatch<SetStateAction<boolean>>;
    setSettingsMode: Dispatch<SetStateAction<boolean>>;
    setSettingsLoaded: Dispatch<SetStateAction<boolean>>;
    setPendingPrimaryViewRestoreGameId: Dispatch<SetStateAction<number | null | undefined>>;
    setTrackedValidating: Dispatch<SetStateAction<boolean>>;
    loading: boolean;
    viewRef: RefObject<ViewKey>;
    rememberLastPageRef: RefObject<boolean>;
    loadSettingsAndCache: () => Promise<BootstrapState | null>;
    buildResumeState: () => ResumeState;
};

export function useGameDataController({
    mountedRef,
    payloadRef,
    payload,
    setPayload,
    setLoadingText,
    username,
    hasApiKey,
    autoRefresh,
    language,
    setLoading,
    setError,
    setCheckingGame,
    setSettingsMode,
    setSettingsLoaded,
    setPendingPrimaryViewRestoreGameId,
    setTrackedValidating,
    loading,
    viewRef,
    rememberLastPageRef,
    loadSettingsAndCache,
    buildResumeState
}: UseGameDataControllerArgs) {
    const refreshBusyRef = useRef(false);
    const resumeWritableRef = useRef(false);

    useEffect(() => {
        payloadRef.current = payload;
    }, [payload, payloadRef]);

    const refreshed = useCurrentGameRefreshed();
    const refreshSeenRef = useRef(refreshed.version);
    useEffect(() => {
        if (refreshed.version === refreshSeenRef.current) {
            return;
        }
        refreshSeenRef.current = refreshed.version;
        const result = refreshed.result;
        if (!result || result.needsSettings || result.error || !result.payload || refreshBusyRef.current) {
            return;
        }
        if (result.payload.gameId === payloadRef.current?.gameId) {
            if (isNonRaGame(result.payload.gameId)) {
                setPayload(result.payload);
            }
            return;
        }
        noteRichPresence(result.payload.gameId, result.richPresence);
        setSettingsMode(false);
        setError(null);
        setPayload(result.payload);
        const nextGameId = result.payload.gameId ?? null;
        setPendingPrimaryViewRestoreGameId((pending) => (pending === undefined ? undefined : nextGameId));
    }, [refreshed]);

    const loadingKeyRef = useRef<"Refreshing Achievements..." | "Loading System Info...">("Refreshing Achievements...");
    useEffect(() => {
        if (!loading) {
            return;
        }
        setLoadingText(t(language, loadingKeyRef.current));
    }, [language, loading, setLoadingText]);

    const refreshGameData = useCallback(
        async (
            force: boolean,
            _preserveFocus: boolean,
            loadingMessage = t(language, "Refreshing Achievements..."),
            creds?: { username: string; hasApiKey: boolean }
        ) => {
            if (refreshBusyRef.current) {
                return;
            }
            const effectiveUsername = creds?.username ?? username;
            const effectiveHasApiKey = creds?.hasApiKey ?? hasApiKey;
            if (!effectiveUsername.trim() || !effectiveHasApiKey) {
                setSettingsMode(true);
                return;
            }

            refreshBusyRef.current = true;
            setCheckingGame(false);
            loadingKeyRef.current = "Refreshing Achievements...";
            setLoadingText(loadingMessage);
            setLoading(true);
            setError(null);

            try {
                const result = await refreshCurrentGame(force);
                if (!mountedRef.current) {
                    return;
                }
                if (result.needsSettings) {
                    setSettingsMode(true);
                    setError(result.error || "Please enter your RetroAchievements username and Web API key.");
                    if (result.payload) {
                        setPayload(result.payload);
                        setPendingPrimaryViewRestoreGameId(result.payload?.gameId ?? null);
                    }
                }
                else {
                    noteRichPresence(result.payload?.gameId, result.richPresence);
                    noteSetsLearned(result);
                    noteUpdatedSets(result.staleSets);
                    setSettingsMode(false);
                    setError(result.error ?? null);
                    setPayload(result.payload);
                    setPendingPrimaryViewRestoreGameId(result.payload?.gameId ?? null);
                }
            } catch (e: any) {
                logError("refreshGameData", e);
                if (mountedRef.current) {
                    setError(String(e?.message || e || "Couldn't refresh your achievements right now."));
                }
            } finally {
                refreshBusyRef.current = false;
                if (mountedRef.current) {
                    setLoading(false);
                }
            }
        },
        [
            username,
            hasApiKey,
            language,
            mountedRef,
            setCheckingGame,
            setError,
            setLoading,
            setLoadingText,
            setPayload,
            setPendingPrimaryViewRestoreGameId,
            setSettingsMode
        ]
    );

    const checkForCurrentGameChange = async (
        _cachedPayload: Payload | null,
        creds?: { username: string; hasApiKey: boolean; autoRefresh?: boolean }
    ) => {
        const effectiveUsername = creds?.username ?? username;
        const effectiveHasApiKey = creds?.hasApiKey ?? hasApiKey;
        if (!effectiveUsername.trim() || !effectiveHasApiKey) {
            return;
        }

        const afterSwitch = takeCheckOnNextMount();
        if (rootMountReason() === "modalReturn" && !afterSwitch) {
            logFocusDebug("check", "skipped", "modal return");
            return;
        }

        const shouldShowTrackedValidation =
            Boolean(_cachedPayload) && viewRef.current === "tracked" && Boolean(creds?.autoRefresh ?? autoRefresh);

        setCheckingGame(true);
        if (shouldShowTrackedValidation) {
            setTrackedValidating(true);
        }
        let checkDone = false;
        const checking = checkCurrentGame().finally(() => {
            checkDone = true;
        });
        checking.catch(() => undefined);
        const listDue = await systemListDue().then((answer) => Boolean(answer?.due), (e) => {
            logError("check: couldn't ask whether a system list is due", e);
            return false;
        });
        let coverTimer = 0;
        const covered = listDue && !checkDone && mountedRef.current && !refreshBusyRef.current;
        const liftCover = () => {
            if (mountedRef.current && !refreshBusyRef.current) {
                setLoading(false);
            }
        };
        if (covered) {
            loadingKeyRef.current = "Loading System Info...";
            setLoadingText(t(language, "Loading System Info..."));
            setLoading(true);
            coverTimer = window.setTimeout(liftCover, SYSTEM_INFO_COVER_LIMIT_MS);
        }

        try {
            const result = await checking;
            if (result.changed && !result.sameGame) {
                noteCurrentGameMoved();
            }
            noteRichPresence(result.currentGameId, result.richPresence);
            noteUpdatedSets(result.updatedSets);
            noteSetsLearned(result);
            if (!mountedRef.current) {
                return;
            }
            if (result.needsSettings) {
                return;
            }
            if (result.error) {
                setError(result.error);
            }
            if (result.changed) {
                if (result.sameGame && result.payload) {
                    setError(result.error ?? null);
                    setPayload(result.payload);
                    setPendingPrimaryViewRestoreGameId(result.payload?.gameId ?? null);
                }
                else {
                    await refreshGameData(true, false, t(language, "Refreshing Achievements..."), {
                        username: effectiveUsername,
                        hasApiKey: effectiveHasApiKey
                    });
                }
            }
            else if (result.payload && result.payload.gameId !== payloadRef.current?.gameId) {
                setError(result.error ?? null);
                setPayload(result.payload);
                setPendingPrimaryViewRestoreGameId(result.payload.gameId ?? null);
            }
        } catch (e: any) {
            logError("checkForCurrentGameChange", e);
            if (mountedRef.current) {
                setError(String(e?.message || e || "Couldn't check your current game right now."));
            }
        } finally {
            if (covered) {
                window.clearTimeout(coverTimer);
                liftCover();
            }
            if (mountedRef.current) {
                setCheckingGame(false);
                setTrackedValidating(false);
            }
        }
    };

    useEffect(() => {
        mountedRef.current = true;

        void (async () => {
            try {
                const state = await loadSettingsAndCache();
                if (!mountedRef.current || !state) {
                    return;
                }
                if (!state.username.trim() || !state.hasApiKey) {
                    return;
                }
                resumeWritableRef.current = true;
                if (state.payload) {
                    void checkForCurrentGameChange(state.payload, {
                        username: state.username,
                        hasApiKey: state.hasApiKey,
                        autoRefresh: state.autoRefresh
                    });
                }
                else {
                    await refreshGameData(false, false, t(language, "Refreshing Achievements..."), {
                        username: state.username,
                        hasApiKey: state.hasApiKey
                    });
                }
            } catch (e) {
                logError("bootstrap loadSettingsAndCache", e);
                if (mountedRef.current) {
                    setError("Couldn't load plugin settings.");
                    setSettingsLoaded(true);
                }
            }
        })();

        return () => {
            if (resumeWritableRef.current) {
                if (rememberLastPageRef.current) {
                    void saveResumeState(buildResumeState());
                }
                else {
                    void clearResumeState();
                }
            }
            mountedRef.current = false;
        };
    }, []);

    return {
        refreshGameData
    };
}
