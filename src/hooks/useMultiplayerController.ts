import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
    getCachedGameImageDataUri,
    getGameImageCached,
    getGamePayload,
    multiplayerChangeGame,
    multiplayerCheck,
    multiplayerModes,
    multiplayerSavePlayPick,
    multiplayerCloseRoom,
    multiplayerGameOptions,
    multiplayerGames,
    multiplayerGuestGame,
    multiplayerLeave,
    multiplayerRoomOptions,
    multiplayerSendSos,
    multiplayerRoomStatus,
    multiplayerSetGameOptions,
    multiplayerSetVisible
} from "../api";
import type {
    MultiplayerCheck,
    MultiplayerModes,
    PlayPick,
    MultiplayerGame,
    MultiplayerAdapter,
    MultiplayerGameOptions,
    MultiplayerMode,
    MultiplayerRoomStatus,
    Payload
} from "../types";
import { logError } from "../utils/errors";
import { getCurrentLanguage } from "../locales";
import { learnNoticesDue } from "../components/multiplayer/ImportantNoticeModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { ROOM_ENDED, problemText } from "../utils/multiplayerProblems";
import {
    forgetMultiplayerRoomChoices,
    multiplayerChoices,
    rememberMultiplayerBroadcast,
    rememberMultiplayerGame,
    rememberMultiplayerHardcore,
    rememberMultiplayerShare,
    rememberMultiplayerSwap,
    rememberMultiplayerVoice,
    rememberMultiplayerWatch,
    rememberMultiplayerTab
} from "../utils/multiplayerChoices";
import {
    launchMultiplayer,
    multiplayerSessionSnapshot,
    startMultiplayerRound,
    subscribeMultiplayerSession
} from "../utils/multiplayerSession";
import { logMultiplayer, pressMultiplayerReady, subscribeMultiplayerRoom } from "../utils/multiplayerRoomState";
import { savesReady } from "../utils/saveFolder";
import { refreshStreamStatus, useStreamSetup } from "../utils/streamPlay";
import { useEmulatorJobsFinished } from "../utils/emulatorJobs";
import { useFixPlan, type FixAnswer } from "../utils/fixPlan";
import { useGameFilePick } from "../utils/gameFilePick";
import { isNonRaGame } from "../utils/raGame";

const TICK_MS = 2000;
const DEFAULT_CHECK_FRAMES = 600;
const RENEW_EVERY = 5;
const SAME_DIALOG_MS = 8000;
const CHECK_RETRY_MS = 2000;
const CHECK_RETRY_MAX_MS = 30000;
const JOIN_WAIT_MS = 8000;
const LATE_SEAT_WAIT_MS = 15000;

type MultiplayerProblem = { code: string; detail?: Record<string, string> };
type ActionResult = { ok: boolean; error?: string; gate?: string; detail?: Record<string, string> };

const headerPayloads = new Map<number, Payload>();
const checkCache = new Map<string, MultiplayerCheck>();
const CHECK_CACHE_MAX = 30;
const ALL_MODES: MultiplayerMode[] = ["link", "couch", "stream"];
const NO_MODES: MultiplayerModes = { ok: false, modes: {}, shortcutFallback: true, tools: {} };

function rememberCheck(key: string, result: MultiplayerCheck) {
    if (checkCache.size >= CHECK_CACHE_MAX && !checkCache.has(key)) {
        checkCache.clear();
    }
    checkCache.set(key, result);
}

const modesCache = new Map<string, MultiplayerModes>();

let gamesCache: { games: MultiplayerGame[]; scanned: boolean; installedCores: string[] } | null = null;

function rememberModes(key: string, answer: MultiplayerModes) {
    if (modesCache.size >= CHECK_CACHE_MAX && !modesCache.has(key)) {
        modesCache.clear();
    }
    modesCache.set(key, answer);
}

function warmPickedGame(gameId: number, mode: MultiplayerMode, core: string, room: string) {
    multiplayerModes(gameId, room)
        .then((answer) => {
            if (answer.ok) {
                rememberModes([gameId, room].join("|"), answer);
            }
        })
        .catch((e) => logError("multiplayer: asking about a picked game's modes", e));
    warmCheck(gameId, mode, core, room);
}

function warmCheck(gameId: number, mode: MultiplayerMode, core: string, room: string) {
    multiplayerCheck(mode, gameId, core, room)
        .then((result) => rememberCheck([mode, gameId, core, room].join("|"), result))
        .catch((e) => logError("multiplayer: checking a game ahead of the page", e));
}

const reported = new Set<string>();
let lastDialog = { titleKey: "", at: 0 };
let missedProblem: MultiplayerProblem | null = null;
let endedLineCleared = false;

const PREPARE_MS = 800;

type RoomGame = { gameId: number; mode: MultiplayerMode; core: string; room: string };

function roomGameOf(status: MultiplayerRoomStatus | null): RoomGame | null {
    if (status?.role === "host") {
        return { gameId: status.room.gameId, mode: status.room.mode, core: status.room.core, room: "" };
    }
    if (status?.role === "guest") {
        return { gameId: status.local?.gameId ?? status.room.gameId, mode: status.room.mode, core: "", room: status.room.room };
    }
    return null;
}

async function prepareRoomGame(game: RoomGame) {
    const modesKey = [game.gameId, game.room].join("|");
    const checkKey = [game.mode, game.gameId, game.core, game.room].join("|");
    const tasks: Promise<unknown>[] = [];
    if (!modesCache.has(modesKey)) {
        tasks.push(multiplayerModes(game.gameId, game.room).then((answer) => {
            if (answer.ok) {
                rememberModes(modesKey, answer);
            }
        }));
    }
    if (!checkCache.has(checkKey)) {
        tasks.push(multiplayerCheck(game.mode, game.gameId, game.core, game.room).then((result) => rememberCheck(checkKey, result)));
    }
    const missingArt = (["icon", "ingame"] as const).filter((kind) => getCachedGameImageDataUri(game.gameId, kind) === null);
    if (!headerPayloads.has(game.gameId)) {
        tasks.push(getGamePayload(game.gameId).then((response) => {
            if (response.payload?.gameId === game.gameId) {
                headerPayloads.set(game.gameId, response.payload);
            }
            return fetchArt(game.gameId, missingArt, response.payload ?? null);
        }));
    }
    else if (missingArt.length > 0) {
        tasks.push(fetchArt(game.gameId, missingArt, headerPayloads.get(game.gameId) ?? null));
    }
    if (tasks.length === 0) {
        return;
    }
    await Promise.race([Promise.allSettled(tasks), new Promise((resolve) => window.setTimeout(resolve, PREPARE_MS))]);
}

function fetchArt(gameId: number, kinds: ("icon" | "ingame")[], payload: Payload | null) {
    const own = payload?.gameId === gameId ? payload : null;
    return Promise.all(kinds.map((kind) => getGameImageCached(gameId, kind, kind === "icon" ? own?.imageIcon : own?.imageIngame)));
}

function showProblem(titleKey: string, problem: MultiplayerProblem) {
    lastDialog = { titleKey, at: Date.now() };
    const language = getCurrentLanguage();
    showMultiplayerProblem(language, titleKey, problemText(language, problem.code, problem.detail));
}

function failureOf(result: ActionResult): MultiplayerProblem {
    return result.gate ? { code: result.gate, detail: result.detail } : { code: result.error ?? "failed" };
}

export function useMultiplayerController({ isActive }: { isActive: boolean }) {
    const [tab, setTabState] = useState<MultiplayerMode>(() => multiplayerChoices().tab);
    const [currentGameId, setCurrentGameId] = useState<number | null>(null);
    const [payloadGameId, setPayloadGameId] = useState<number | null>(null);
    const [pickedGameId, setPickedGameId] = useState<number | null>(() => multiplayerChoices().gameId);
    const [hardcore, setHardcoreState] = useState(() => multiplayerChoices().hardcore);
    const [shareControls, setShareState] = useState(() => multiplayerChoices().share);
    const [watchOnly, setWatchState] = useState(() => multiplayerChoices().watch);
    const [gameOptions, setGameOptions] = useState<{ gameId: number; options: MultiplayerGameOptions } | null>(null);
    const [visibleError, setVisibleError] = useState("");
    const [status, setStatus] = useState<MultiplayerRoomStatus | null>(null);
    const [check, setCheck] = useState<MultiplayerCheck | null>(null);
    const [checkedFor, setCheckedFor] = useState("");
    const [games, setGames] = useState<MultiplayerGame[] | null>(() => gamesCache?.games ?? null);
    const [scanned, setScanned] = useState(() => gamesCache?.scanned ?? true);
    const [installedCores, setInstalledCores] = useState<string[]>(() => gamesCache?.installedCores ?? []);
    const [busy, setBusy] = useState(false);
    const [missed, setMissedState] = useState<MultiplayerProblem | null>(() => missedProblem);
    const [headerPayload, setHeaderPayload] = useState<Payload | null>(null);
    const [activeSeen, setActiveSeen] = useState(isActive);
    if (activeSeen !== isActive) {
        setActiveSeen(isActive);
        if (isActive) {
            setPickedGameId(multiplayerChoices().gameId);
            setTabState(multiplayerChoices().tab);
        }
    }
    const session = useSyncExternalStore(subscribeMultiplayerSession, multiplayerSessionSnapshot);
    const checkTokenRef = useRef(0);
    const checkFailuresRef = useRef(0);
    const [recheckSeq, setRecheckSeq] = useState(0);
    const changingModeRef = useRef(false);
    const modesTokenRef = useRef(0);
    const [modes, setModes] = useState<{ key: string; answer: MultiplayerModes } | null>(null);
    const statusTokenRef = useRef(0);
    const previousStatusRef = useRef<MultiplayerRoomStatus | null>(null);
    const failureSeqRef = useRef<number | null>(null);

    function setMissed(next: MultiplayerProblem | null) {
        missedProblem = next;
        setMissedState(next);
    }

    function report(key: string, titleKey: string, problem: MultiplayerProblem, witnessed: boolean) {
        if (reported.has(key)) {
            return;
        }
        reported.add(key);
        if (!witnessed) {
            setMissed(problem);
            return;
        }
        if (lastDialog.titleKey === titleKey && Date.now() - lastDialog.at < SAME_DIALOG_MS) {
            return;
        }
        showProblem(titleKey, problem);
    }

    useEffect(() => {
        learnNoticesDue();
    }, []);
    const hosted = status?.role === "host" ? status.room : null;
    const joined = status?.role === "guest" ? status : null;
    const mode: MultiplayerMode = hosted?.mode ?? joined?.room.mode ?? tab;
    const ownGameId = pickedGameId ?? currentGameId;
    const gameId = hosted
        ? hosted.gameId
        : joined
            ? joined.local?.gameId ?? joined.room.gameId
            : ownGameId;
    const roomGameId = hosted || joined ? gameId : null;
    const keepsRoomGame = !isNonRaGame(roomGameId) || Boolean(games?.some((game) => game.gameId === roomGameId));
    const lastRoomGameRef = useRef<number | null>(null);
    useEffect(() => {
        if (roomGameId !== null) {
            if (keepsRoomGame) {
                lastRoomGameRef.current = roomGameId;
                rememberMultiplayerGame(roomGameId);
            }
            return;
        }
        const last = lastRoomGameRef.current;
        lastRoomGameRef.current = null;
        if (last !== null) {
            rememberMultiplayerGame(last);
            setPickedGameId(last);
        }
    }, [roomGameId, keepsRoomGame]);
    const inRoom = hosted !== null || joined !== null;
    useEffect(() => {
        if (!isActive || inRoom || ownGameId === null) {
            return;
        }
        let alive = true;
        multiplayerGameOptions(ownGameId)
            .then((answer) => {
                if (!alive || !answer.ok) {
                    return;
                }
                const { options } = answer;
                setGameOptions({ gameId: ownGameId, options });
                rememberMultiplayerShare(options.share);
                rememberMultiplayerWatch(options.watch);
                setShareState(options.share);
                setWatchState(options.watch);
            })
            .catch((e) => logError("multiplayer: reading the game's room options", e));
        return () => {
            alive = false;
        };
    }, [isActive, inRoom, ownGameId]);
    const checkRoom = joined ? joined.room.room : "";
    const checkCore = hosted ? hosted.core : "";
    const checkKey = [mode, gameId ?? 0, checkCore, checkRoom].join("|");

    const shownStatusRef = useRef<MultiplayerRoomStatus | null>(null);
    const reloadStatus = useCallback(async () => {
        const token = statusTokenRef.current + 1;
        statusTokenRef.current = token;
        try {
            const next = await multiplayerRoomStatus();
            const before = roomGameOf(shownStatusRef.current);
            const after = roomGameOf(next);
            if (before && after && statusTokenRef.current === token
                && (before.gameId !== after.gameId || before.mode !== after.mode || before.core !== after.core)) {
                await prepareRoomGame(after);
            }
            if (statusTokenRef.current === token) {
                shownStatusRef.current = next;
                setStatus(next);
            }
        }
        catch (e) {
            logError("multiplayerRoomStatus", e);
        }
    }, []);

    useEffect(() => {
        if (!isActive) {
            return;
        }
        void reloadStatus();
        void (async () => {
            try {
                const listed = await multiplayerGames();
                gamesCache = { games: listed.games ?? [], scanned: listed.scanned !== false, installedCores: listed.installedCores ?? [] };
                setGames(gamesCache.games);
                setScanned(gamesCache.scanned);
                setInstalledCores(gamesCache.installedCores);
            }
            catch (e) {
                logError("multiplayerGames", e);
                setGames(gamesCache?.games ?? []);
            }
        })();
    }, [isActive, reloadStatus]);

    const wasActiveRef = useRef(isActive);
    useEffect(function endTheVisitOnTheWayOut() {
        const wasActive = wasActiveRef.current;
        wasActiveRef.current = isActive;
        if (isActive || !wasActive) {
            return;
        }
        multiplayerSetVisible(false, false).catch((e) => logError("multiplayerSetVisible", e));
        statusTokenRef.current += 1;
        previousStatusRef.current = null;
        failureSeqRef.current = null;
        shownStatusRef.current = null;
        setStatus(null);
        setCheck(null);
        setCheckedFor("");
        setModes(null);
        setVisibleError("");
    }, [isActive]);

    useEffect(() => {
        if (!isActive) {
            return;
        }
        let alive = true;
        let tick = 0;
        void (async () => {
            try {
                const opened = await multiplayerSetVisible(true, true);
                if (!alive) {
                    return;
                }
                setVisibleError(opened.ok ? "" : opened.error ?? "unavailable");
            }
            catch (e) {
                logError("multiplayerSetVisible", e);
            }
        })();
        const timer = window.setInterval(() => {
            tick += 1;
            if (tick % RENEW_EVERY === 0) {
                multiplayerSetVisible(true, false)
                    .then((renewed) => {
                        if (alive) {
                            setVisibleError(renewed.ok || renewed.error === "cap_reached" ? "" : renewed.error ?? "unavailable");
                        }
                    })
                    .catch((e) => logError("multiplayerSetVisible", e));
            }
            void reloadStatus();
        }, TICK_MS);
        return () => {
            alive = false;
            window.clearInterval(timer);
        };
    }, [isActive, reloadStatus]);

    useEffect(() => {
        if (!isActive) {
            return;
        }
        return subscribeMultiplayerRoom(() => void reloadStatus());
    }, [isActive, reloadStatus]);

    useEffect(function reportWhatTheRoomDid() {
        if (!isActive || status === null) {
            return;
        }
        const previous = previousStatusRef.current;
        previousStatusRef.current = status;
        const witnessed = previous !== null;
        if (status.role === "host") {
            endedLineCleared = false;
            const last = status.room.lastStart;
            if (last && !last.ok) {
                report(`start:${status.room.id}:${last.round}`, "Couldn't Start", { code: last.error }, witnessed);
            }
            return;
        }
        if (status.role === "guest") {
            if (ROOM_ENDED.includes(status.error)) {
                if (witnessed && (previous.role !== "guest" || previous.error !== status.error)) {
                    report(`ended:${status.room.room}`, "The Room Closed", { code: status.error }, true);
                    endedLineCleared = true;
                }
                return;
            }
            endedLineCleared = false;
            const last = status.status?.lastStart;
            if (last && !last.ok) {
                report(`start:${status.room.room}:${last.round}`, "Couldn't Start", { code: "host_start_failed" }, witnessed);
            }
            return;
        }
        if (status.closedReason && previous && previous.role !== null) {
            const room = previous.role === "host" ? previous.room.id : previous.room.room;
            report(`ended:${room}`, "The Room Closed", { code: status.closedReason }, true);
            endedLineCleared = true;
        }
    }, [isActive, status]);

    const joining = Boolean(joined?.ready && joined.status && joined.status.state !== "lobby" && !joined.status.start);
    useEffect(() => {
        if (!isActive || !joining) {
            return;
        }
        const timer = window.setTimeout(() => {
            void pressMultiplayerReady(false, "", false);
            showProblem("Couldn't Start", { code: "seat_not_taken" });
        }, JOIN_WAIT_MS);
        return () => window.clearTimeout(timer);
    }, [isActive, joining]);

    useEffect(function reportFailedLaunches() {
        if (!isActive) {
            return;
        }
        const seen = failureSeqRef.current;
        failureSeqRef.current = session.failureSeq;
        if (session.failureSeq === 0 || session.failureSeq === seen) {
            return;
        }
        report(`failure:${session.failureSeq}`, "Couldn't Start", { code: session.failure }, seen !== null);
    }, [isActive, session.failureSeq]);

    const joinedState = joined?.status?.state ?? "";
    const streamReady = useStreamSetup(isActive).status?.ready ?? false;
    const fixesFinished = useFixPlan().finished;
    const jobsFinished = useEmulatorJobsFinished();
    const gameFilesChanged = useGameFilePick().changed;
    const hostedSeats = hosted?.seats.filter(Boolean).length ?? 0;
    const joinedSeats = joined?.room.seats.filter(Boolean).length ?? 0;
    useEffect(() => {
        if (!isActive || gameId === null) {
            setCheck(null);
            setCheckedFor("");
            return;
        }
        const token = checkTokenRef.current + 1;
        checkTokenRef.current = token;
        void (async () => {
            try {
                const result = await multiplayerCheck(mode, gameId, checkCore, checkRoom);
                if (checkFailuresRef.current > 0) {
                    logMultiplayer(`check answered again key=${checkKey} after ${checkFailuresRef.current} failed`);
                    checkFailuresRef.current = 0;
                }
                rememberCheck(checkKey, result);
                if (checkTokenRef.current === token) {
                    setCheck(result);
                    setCheckedFor(checkKey);
                }
                if (!hosted && !joined) {
                    for (const other of ALL_MODES.filter((each) => each !== mode)) {
                        const otherKey = [other, gameId, checkCore, ""].join("|");
                        multiplayerCheck(other, gameId, checkCore, "")
                            .then((answer) => rememberCheck(otherKey, answer))
                            .catch((e) => logError("multiplayerCheck: the other modes", e));
                    }
                }
            }
            catch (e) {
                logError("multiplayerCheck", e);
                const failures = checkFailuresRef.current + 1;
                checkFailuresRef.current = failures;
                const delay = Math.min(CHECK_RETRY_MAX_MS, CHECK_RETRY_MS * 2 ** (failures - 1));
                if (failures === 1) {
                    logMultiplayer(`check failed key=${checkKey}, trying again (${String(e)})`);
                }
                if (checkTokenRef.current === token && checkedFor !== checkKey) {
                    setCheck(null);
                }
                window.setTimeout(() => {
                    if (checkTokenRef.current === token) {
                        setRecheckSeq((seq) => seq + 1);
                    }
                }, delay);
            }
        })();
    }, [isActive, mode, gameId, checkCore, checkRoom, hosted?.core, hosted?.rev, hostedSeats, joinedSeats, joinedState,
        joined?.status?.rev, joined?.reason, streamReady, fixesFinished, jobsFinished, gameFilesChanged, recheckSeq]);

    const hostState = hosted?.hostState ?? "";
    const fixSeenRef = useRef({ fixesFinished, gameFilesChanged });
    useEffect(() => {
        const seen = fixSeenRef.current;
        fixSeenRef.current = { fixesFinished, gameFilesChanged };
        if (!isActive || !hostState || (seen.fixesFinished === fixesFinished && seen.gameFilesChanged === gameFilesChanged)) {
            return;
        }
        multiplayerSetVisible(true, false).catch((e) => logError("multiplayer: settling the room after a fix", e));
    }, [isActive, fixesFinished, gameFilesChanged]);

    const modesKey = [gameId ?? 0, checkRoom].join("|");
    useEffect(() => {
        if (!isActive || gameId === null) {
            return;
        }
        const token = modesTokenRef.current + 1;
        modesTokenRef.current = token;
        const key = [gameId, checkRoom].join("|");
        multiplayerModes(gameId, checkRoom)
            .then((answer) => {
                if (modesTokenRef.current === token) {
                    setModes({ key, answer });
                }
                if (answer.ok) {
                    rememberModes(key, answer);
                }
            })
            .catch((e) => {
                logError("multiplayerModes", e);
                logMultiplayer(`modes failed key=${key} (${String(e)})`);
                if (modesTokenRef.current === token) {
                    setModes({ key, answer: NO_MODES });
                }
            });
    }, [isActive, gameId, checkRoom, games, hosted?.mode, hosted?.core, hosted?.rev, hostedSeats, joinedState,
        joined?.status?.rev, joined?.reason, streamReady, fixesFinished, gameFilesChanged, recheckSeq]);

    useEffect(() => {
        if (!isActive || gameId === null || gameId === payloadGameId) {
            setHeaderPayload(null);
            return;
        }
        const cached = headerPayloads.get(gameId);
        setHeaderPayload(cached ?? null);
        if (cached && !isNonRaGame(gameId)) {
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const response = await getGamePayload(gameId);
                if (response.payload?.gameId === gameId) {
                    headerPayloads.set(gameId, response.payload);
                    if (!cancelled) {
                        setHeaderPayload(response.payload);
                    }
                }
            }
            catch (e) {
                logError("multiplayer header getGamePayload", e);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isActive, gameId, payloadGameId]);

    function pressed() {
        setMissed(null);
        endedLineCleared = true;
    }

    async function run(titleKey: string, task: () => Promise<ActionResult>) {
        setBusy(true);
        pressed();
        try {
            const result = await task();
            if (!result.ok) {
                showProblem(titleKey, failureOf(result));
            }
            return result.ok;
        }
        catch (e) {
            logError("multiplayer action", e);
            showProblem(titleKey, { code: "failed" });
            return false;
        }
        finally {
            setBusy(false);
            await reloadStatus();
        }
    }

    function setTab(next: MultiplayerMode) {
        if (joined || (hosted && hosted.state !== "lobby")) {
            return;
        }
        if (hosted) {
            if (next === hosted.mode || changingModeRef.current) {
                return;
            }
            changingModeRef.current = true;
            void run("Couldn't Change the Game", async () => {
                const changed = await multiplayerChangeGame(next, hosted.gameId, "");
                if (changed.ok) {
                    rememberMultiplayerTab(next);
                    setTabState(next);
                }
                return changed;
            }).finally(() => {
                changingModeRef.current = false;
            });
            return;
        }
        rememberMultiplayerTab(next);
        setTabState(next);
        pressed();
    }

    function changeGame(next: number, nextMode?: MultiplayerMode) {
        pressed();
        if (joined) {
            multiplayerGuestGame(next)
                .then((changed) => {
                    if (!changed.ok) {
                        showProblem("Couldn't Change the Game", failureOf(changed));
                    }
                })
                .catch((e) => logError("multiplayerGuestGame", e));
            return;
        }
        rememberMultiplayerGame(next);
        if (hosted) {
            const toMode = nextMode ?? hosted.mode;
            multiplayerChangeGame(toMode, next, "")
                .then((changed) => {
                    if (changed.ok) {
                        rememberMultiplayerTab(toMode);
                        setTabState(toMode);
                    }
                    else {
                        showProblem("Couldn't Change the Game", failureOf(changed));
                    }
                })
                .catch((e) => logError("multiplayerChangeGame", e));
        }
    }

    function pickGame(next: number | null) {
        if (next !== null) {
            warmPickedGame(next, mode, checkCore, checkRoom);
        }
        rememberMultiplayerGame(next);
        setPickedGameId(next);
        pressed();
    }

    async function chooseCouchPick(pick: PlayPick | null) {
        if (gameId === null) {
            return;
        }
        try {
            await multiplayerSavePlayPick(gameId, "couch", pick);
        }
        catch (e) {
            logError("multiplayer: saving the Couch pick", e);
        }
    }

    function saveForGame(changes: Partial<MultiplayerGameOptions>) {
        if (inRoom || ownGameId === null) {
            return;
        }
        const forGame = ownGameId;
        setGameOptions((was) => was?.gameId === forGame ? { ...was, options: { ...was.options, ...changes } } : was);
        multiplayerSetGameOptions(forGame, changes)
            .catch((e) => logError("multiplayer: saving the game's room options", e));
    }

    function setHardcore(next: boolean) {
        rememberMultiplayerHardcore(next);
        setHardcoreState(next);
        if ((hosted && (mode === "couch" || mode === "stream")) || (joined && mode === "link")) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(next, null, null, null, null));
        }
    }

    function setShare(next: boolean) {
        rememberMultiplayerShare(next);
        setShareState(next);
        saveForGame({ share: next });
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, next, null, null));
        }
    }

    function setWatch(next: boolean) {
        rememberMultiplayerWatch(next);
        setWatchState(next);
        saveForGame({ watch: next });
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, next, null));
        }
    }

    function setSyncCheck(frames: number) {
        saveForGame({ checkFrames: frames });
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, frames));
        }
    }

    function setStreamBitrate(kbps: number) {
        saveForGame({ bitrate: kbps });
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, null, null, kbps));
        }
    }

    function setStreamUhd(next: boolean) {
        if (hosted || joined) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, null, null, null, next));
        }
    }

    function setAdapter(next: MultiplayerAdapter) {
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, next));
        }
    }

    function setVoice(next: boolean) {
        rememberMultiplayerVoice(next);
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, next));
        }
    }

    function setSwap(next: boolean) {
        rememberMultiplayerSwap(next);
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, null, null, null, null, null, next));
        }
    }

    function setBroadcast(next: boolean) {
        rememberMultiplayerBroadcast(next);
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, null, null, null, null, null, null, next));
        }
    }

    async function sendSos() {
        try {
            await multiplayerSendSos();
        }
        catch (e) {
            logError("multiplayerSendSos", e);
        }
        await reloadStatus();
    }

    function setLocked(next: boolean) {
        if (hosted) {
            void run("Couldn't Change That", () => multiplayerRoomOptions(null, null, null, null, null, null, null, null, null, null, next));
        }
    }

    async function closeRoom() {
        await run("Couldn't Leave the Room", () => multiplayerCloseRoom());
        forgetMultiplayerRoomChoices();
        setHardcoreState(true);
    }

    async function leave() {
        if (joined) {
            await run("Couldn't Leave the Room", () => multiplayerLeave());
        }
    }

    async function fixFor(forMode: MultiplayerMode, forGame: number): Promise<FixAnswer | null> {
        const answer = await multiplayerModes(forGame, checkRoom);
        if (answer.ok) {
            const key = [forGame, checkRoom].join("|");
            rememberModes(key, answer);
            setModes({ key, answer });
        }
        warmCheck(forGame, mode, checkCore, checkRoom);
        const entry = answer.modes[forMode];
        return entry?.plan ? { state: entry.state, gate: entry.gate, detail: entry.detail, plan: entry.plan } : null;
    }

    function play() {
        const appid = check?.local?.appid ?? 0;
        if (!appid) {
            return Promise.resolve(false);
        }
        return run("Couldn't Start", () => launchMultiplayer(appid, hardcore));
    }

    function folderSettled() {
        const emulator = hosted ? hosted.emulator : joined?.local?.emulator;
        return emulator === "xemu" ? savesReady(getCurrentLanguage(), gameId ?? 0, null, true) : Promise.resolve(true);
    }

    async function start() {
        if (!(await folderSettled())) {
            return false;
        }
        const roomId = hosted?.id ?? "";
        return run("Couldn't Start", async () => {
            const result = await startMultiplayerRound();
            if (!result.ok && result.round) {
                reported.add(`start:${roomId}:${result.round}`);
            }
            return result;
        });
    }

    async function joinLate() {
        if (!(await folderSettled())) {
            return false;
        }
        return run("Couldn't Start", async () => {
            const result = await pressMultiplayerReady(true, "", false);
            if (!result.ok) {
                return result;
            }
            const deadline = Date.now() + LATE_SEAT_WAIT_MS;
            while (Date.now() < deadline) {
                await new Promise((resolve) => window.setTimeout(resolve, 500));
                const next = await multiplayerRoomStatus();
                if (!next.ok || next.role !== "guest" || next.launched || next.status?.state !== "playing") {
                    return result;
                }
                const appid = check?.local?.appid ?? 0;
                if (next.rejoin && appid) {
                    return launchMultiplayer(appid, hardcore);
                }
            }
            return result;
        });
    }

    async function toggleReady() {
        if (!joined) {
            return false;
        }
        const next = !joined.ready;
        if (next && !(await folderSettled())) {
            return false;
        }
        return run("Couldn't Start", () => pressMultiplayerReady(next));
    }

    function recheck() {
        checkFailuresRef.current = 0;
        void refreshStreamStatus();
        void reloadStatus();
        setRecheckSeq((seq) => seq + 1);
    }

    return {
        state: {
            tab,
            mode,
            gameId,
            currentGameId,
            pickedGameId,
            hardcore: mode === "couch" && joined?.status
                ? joined.status.hardcore
                : hosted && (mode === "couch" || mode === "stream") ? hosted.hardcore : joined ? joined.hardcore : hardcore,
            shareControls: hosted ? hosted.share : shareControls,
            watchOnly: hosted ? hosted.watch : watchOnly,
            checkFrames: hosted ? hosted.checkFrames
                : gameOptions?.gameId === gameId ? gameOptions.options.checkFrames : DEFAULT_CHECK_FRAMES,
            streamBitrate: hosted ? hosted.bitrate
                : gameOptions?.gameId === gameId ? gameOptions.options.bitrate : 0,
            visibleError,
            hosted,
            joined,
            closedReason: status?.role === null ? status.closedReason : "",
            lobby: status?.role === null ? Boolean(status.lobby) : false,
            check: checkedFor === checkKey ? check : checkCache.get(checkKey) ?? check,
            checkKnown: checkedFor === checkKey || checkCache.has(checkKey),
            checkCurrent: checkedFor === checkKey,
            modes: modes?.key === modesKey ? modes.answer : modesCache.get(modesKey) ?? null,
            games,
            scanned,
            installedCores,
            busy,
            missed,
            endedLineCleared,
            headerPayload: gameId === null ? null
                : headerPayloads.get(gameId) ?? (headerPayload?.gameId === gameId ? headerPayload : null),
            session,
            loaded: games !== null && status !== null
        },
        actions: {
            fixFor,
            setCurrentGameId,
            setPayloadGameId,
            setTab,
            pickGame,
            changeGame,
            chooseCouchPick,
            setHardcore,
            setShare,
            setWatch,
            setSyncCheck,
            setStreamBitrate,
            setStreamUhd,
            setAdapter,
            setVoice,
            setSwap,
            setBroadcast,
            sendSos,
            setLocked,
            closeRoom,
            leave,
            play,
            start,
            joinLate,
            toggleReady,
            recheck
        }
    };
}
