import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { multiplayerCheck, multiplayerPlayInfo } from "../api";
import { showPerGameSettings } from "../components/game/PerGameSettingsModal";
import { openFixIt } from "../components/multiplayer/FixItModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { GameSetRow, PlayInfo } from "../types";
import { logError } from "../utils/errors";
import { HOST_GATES, useFixPlan } from "../utils/fixPlan";
import { useGameFilePick } from "../utils/gameFilePick";
import { rememberMultiplayerGame, rememberMultiplayerPage } from "../utils/multiplayerChoices";
import { logMultiplayer, useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import { anyGameRunning, runningAppSnapshot, subscribeRunningApp } from "../utils/multiplayerSession";
import { cachedPlayInfo, fetchVersionNames, rememberPlayInfo } from "../utils/playInfoCache";
import { anotherGameRunning, playChosen, stopRunningGame } from "../utils/playLaunch";
import { isNonRaGame } from "../utils/raGame";

export type PlayMode = "play" | "host" | "settings";

const STANDALONE_CONSOLE = "Standalone";

const NEXT_MODE: Record<PlayMode, PlayMode> = { play: "host", host: "settings", settings: "play" };

type HostCheck = { gameId: number; gate: string | null };

export function useGamePlayController(props: {
    gameId: number | null;
    coreGameId: number | null;
    sets: GameSetRow[];
    setsReady: boolean;
    title: string;
    consoleName: string | null;
    isActive: boolean;
    language: LanguageCode;
    openMultiplayer: () => void;
    showHost: boolean;
}) {
    const { gameId, isActive, language, setsReady } = props;
    const baseId = props.coreGameId;
    const standalone = props.consoleName === STANDALONE_CONSOLE;
    const gameFilesChanged = useGameFilePick().changed;
    const fixPlan = useFixPlan();
    const fixesFinished = fixPlan.finished;
    const [chosen, setChosen] = useState<{ gameId: number | null; mode: PlayMode }>({ gameId, mode: "play" });
    const mode: PlayMode = chosen.gameId === gameId && (chosen.mode !== "host" || props.showHost) ? chosen.mode : "play";
    const [loaded, setLoaded] = useState<{ gameId: number; baseId: number | null; info: PlayInfo } | null>(null);
    const [failedFor, setFailedFor] = useState<string | null>(null);
    const info = gameId == null ? null
        : loaded?.gameId === gameId && loaded.baseId === baseId ? loaded.info : cachedPlayInfo(gameId, baseId);
    const failed = failedFor === `${gameId}:${baseId}`;
    const heldInfoRef = useRef<{ baseId: number | null; info: PlayInfo } | null>(null);
    if (info !== null) {
        heldInfoRef.current = { baseId, info };
    }
    const held = info === null && !failed && !standalone && gameId != null && heldInfoRef.current?.baseId === baseId
        ? heldInfoRef.current.info
        : null;
    const shown = info ?? held;
    const launchId = shown?.launchGameId ?? gameId;
    const launchTitle = props.sets.find((set) => set.gameId === launchId)?.title ?? props.title;
    const [hostCheck, setHostCheck] = useState<HostCheck | null>(null);
    const host = hostCheck?.gameId === gameId ? hostCheck : null;
    const running = useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const roomRole = useMultiplayerRoomRole();

    useEffect(() => {
        if (!isActive || gameId == null || standalone || !setsReady) {
            return;
        }
        let alive = true;
        multiplayerPlayInfo(gameId, null, "", baseId)
            .then((next) => {
                rememberPlayInfo(gameId, next, baseId);
                if (alive) {
                    setLoaded({ gameId, baseId, info: next });
                }
                return alive && next.labelsNeeded ? fetchVersionNames(next.launchGameId ?? gameId, baseId) : null;
            })
            .then((named) => {
                if (named && alive) {
                    rememberPlayInfo(gameId, named, baseId);
                    setLoaded({ gameId, baseId, info: named });
                }
            })
            .catch((e) => {
                logError("play: couldn't ask whether this game can launch", e);
                if (alive) {
                    setFailedFor(`${gameId}:${baseId}`);
                }
            });
        return () => {
            alive = false;
        };
    }, [isActive, gameId, baseId, standalone, setsReady, gameFilesChanged, fixesFinished]);

    useEffect(() => {
        setHostCheck(null);
    }, [gameFilesChanged, fixesFinished]);

    const queuedHost = useRef<number | null>(null);
    const queuedPress = useRef<{ gameId: number; mode: PlayMode; acts: boolean } | null>(null);
    useEffect(() => {
        queuedHost.current = null;
        queuedPress.current = null;
    }, [gameId]);

    function openHost(hostGame: number) {
        rememberMultiplayerGame(hostGame);
        rememberMultiplayerPage("play");
        props.openMultiplayer();
    }

    const hostChecked = host !== null;
    const infoKnown = info !== null || failed;
    useEffect(() => {
        if (!isActive || mode !== "host" || gameId == null || launchId == null || !infoKnown || standalone
            || roomRole !== null || hostChecked) {
            return;
        }
        let alive = true;
        const forGame = gameId;
        const hostGame = launchId;
        const asked = Date.now();
        multiplayerCheck("couch", hostGame, "", "")
            .then((checked) => {
                if (alive) {
                    logMultiplayer(`play: host check took ${Date.now() - asked} ms (${checked.gate || "no gate"})`);
                    setHostCheck({ gameId: forGame, gate: checked.gate && HOST_GATES.includes(checked.gate) ? checked.gate : null });
                }
            })
            .catch((e) => {
                logError("play: couldn't check whether this game can host", e);
                if (alive && queuedHost.current === forGame) {
                    queuedHost.current = null;
                    openHost(hostGame);
                }
            });
        return () => {
            alive = false;
        };
    }, [isActive, mode, gameId, launchId, infoKnown, standalone, roomRole, hostChecked]);

    const ownAppid = shown?.launchable && !shown.fallback ? shown.appid : 0;
    const playing = (ownAppid !== 0 && running.appid === ownAppid)
        || (gameId != null && running.playedGameId === gameId)
        || (running.playedGameId !== 0 && props.sets.some((set) => set.gameId === running.playedGameId))
        || (running.appid !== 0 && Boolean(shown?.sessionAppids?.includes(running.appid)))
        || (running.appid !== 0 && Boolean(shown?.versions?.rows.some((row) => row.appids.includes(running.appid))));
    const gameRunning = anyGameRunning();

    let label: string;
    let press: (() => void) | null = null;
    let explain: (() => void) | null = null;
    const stop = playing && mode !== "settings" && !standalone;
    if (stop) {
        label = t(language, "Stop");
        const appid = running.appid;
        press = () => void stopRunningGame(language, appid);
    }
    else if (mode === "settings") {
        label = t(language, "Per-Game Settings");
        if (shown && launchId != null && (shown.launchable || shown.versions?.anyLaunchable || isNonRaGame(launchId))) {
            const about = { language, gameId: launchId, title: launchTitle, info: shown };
            press = () => showPerGameSettings(about);
        }
        else if (shown && launchId != null) {
            const about = { target: "play" as const, gameId: launchId, title: launchTitle };
            explain = () => void openFixIt(language, about);
        }
    }
    else if (mode === "host") {
        label = t(language, "Host");
        if (roomRole !== null) {
            explain = () => showMultiplayerProblem(language, "Can't Host", t(language, "Cannot host now since you are already in a room."));
        }
        else if (gameRunning) {
            explain = () => anotherGameRunning(language);
        }
        else if (host !== null && host.gate === null && launchId != null) {
            const hostGame = launchId;
            press = () => openHost(hostGame);
        }
        else if (host?.gate && launchId != null) {
            const about = { target: "couch" as const, gameId: launchId, title: launchTitle, host: true, tools: shown?.tools ?? null };
            explain = () => void openFixIt(language, about);
        }
    }
    else {
        label = t(language, "play_game");
        if (shown?.launchable && launchId != null) {
            const ready = { gameId: launchId, info: shown };
            press = () => void playChosen(language, ready.gameId, ready.info);
        }
        else if (shown && launchId != null) {
            const about = { target: "play" as const, gameId: launchId, title: launchTitle };
            explain = () => void openFixIt(language, about);
        }
    }
    if (standalone) {
        press = null;
        explain = () => showMultiplayerProblem(language, "Standalone Games Not Supported",
            t(language, "This game is a standalone game. Standalone games are currently not supported."));
    }

    function offered(next: PlayMode) {
        if ((playing || !props.showHost) && next === "host") {
            return false;
        }
        return !standalone || next !== "settings";
    }

    function onToggleMode() {
        let next = NEXT_MODE[mode];
        while (!offered(next)) {
            next = NEXT_MODE[next];
        }
        queuedHost.current = null;
        queuedPress.current = null;
        setChosen({ gameId, mode: next });
    }

    const hostPending = mode === "host" && roomRole === null && gameId != null && host === null && !gameRunning && !playing;

    function onPress() {
        if (hostPending) {
            queuedHost.current = gameId;
            return;
        }
        if (held !== null && !stop && gameId != null) {
            queuedPress.current = { gameId, mode, acts: press !== null };
            return;
        }
        (press ?? explain)?.();
    }

    useEffect(() => {
        if (mode === "host" && host !== null && queuedHost.current === host.gameId) {
            queuedHost.current = null;
            (press ?? explain)?.();
        }
    }, [mode, host]);

    useEffect(() => {
        const queued = queuedPress.current;
        if (queued === null || (info === null && !failed)) {
            return;
        }
        queuedPress.current = null;
        if (info === null || queued.gameId !== gameId || queued.mode !== mode || stop || queued.acts !== (press !== null)) {
            return;
        }
        (press ?? explain)?.();
    }, [info, failed]);
    const playLit = Boolean(shown?.launchable) && !playing;

    const run = fixPlan.run;
    const fixRun = run !== null && run.gameId === launchId && (run.running || run.failed) ? run : null;

    return { mode, label, stop, disabled: hostPending ? !playLit : press === null, onPress, onToggleMode, fixRun };
}
