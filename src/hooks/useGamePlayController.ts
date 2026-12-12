import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { multiplayerCheck, multiplayerPlayInfo } from "../api";
import { showPerGameSettings } from "../components/game/PerGameSettingsModal";
import { openFixIt } from "../components/multiplayer/FixItModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { PlayInfo } from "../types";
import { logError } from "../utils/errors";
import { HOST_GATES, useFixPlan } from "../utils/fixPlan";
import { useGameFilePick } from "../utils/gameFilePick";
import { rememberMultiplayerGame, rememberMultiplayerPage } from "../utils/multiplayerChoices";
import { logMultiplayer, useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import { anyGameRunning, runningAppSnapshot, subscribeRunningApp } from "../utils/multiplayerSession";
import { cachedPlayInfo, fetchVersionNames, rememberPlayInfo } from "../utils/playInfoCache";
import { anotherGameRunning, playChosen, stopRunningGame } from "../utils/playLaunch";

export type PlayMode = "play" | "host" | "settings";

const STANDALONE_CONSOLE = "Standalone";

const NEXT_MODE: Record<PlayMode, PlayMode> = { play: "host", host: "settings", settings: "play" };

type HostCheck = { gameId: number; gate: string | null };

export function useGamePlayController(props: {
    gameId: number | null;
    live?: { live: number[]; appid: number } | null;
    title: string;
    consoleName: string | null;
    isActive: boolean;
    language: LanguageCode;
    openMultiplayer: () => void;
}) {
    const { gameId, isActive, language } = props;
    const standalone = props.consoleName === STANDALONE_CONSOLE;
    const gameFilesChanged = useGameFilePick().changed;
    const fixPlan = useFixPlan();
    const fixesFinished = fixPlan.finished;
    const [chosen, setChosen] = useState<{ gameId: number | null; mode: PlayMode }>({ gameId, mode: "play" });
    const mode: PlayMode = chosen.gameId === gameId ? chosen.mode : "play";
    const [loaded, setLoaded] = useState<{ gameId: number; info: PlayInfo } | null>(null);
    const info = gameId == null ? null : loaded?.gameId === gameId ? loaded.info : cachedPlayInfo(gameId);
    const [hostCheck, setHostCheck] = useState<HostCheck | null>(null);
    const host = hostCheck?.gameId === gameId ? hostCheck : null;
    const running = useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const roomRole = useMultiplayerRoomRole();

    useEffect(() => {
        if (!isActive || gameId == null || standalone) {
            return;
        }
        let alive = true;
        multiplayerPlayInfo(gameId, null)
            .then((next) => {
                rememberPlayInfo(gameId, next);
                if (alive) {
                    setLoaded({ gameId, info: next });
                }
                return alive && next.labelsNeeded ? fetchVersionNames(gameId) : null;
            })
            .then((named) => {
                if (named && alive) {
                    rememberPlayInfo(gameId, named);
                    setLoaded({ gameId, info: named });
                }
            })
            .catch((e) => logError("play: couldn't ask whether this game can launch", e));
        return () => {
            alive = false;
        };
    }, [isActive, gameId, standalone, gameFilesChanged, fixesFinished]);

    useEffect(() => {
        setHostCheck(null);
    }, [gameFilesChanged, fixesFinished]);

    const queuedHost = useRef<number | null>(null);
    useEffect(() => {
        queuedHost.current = null;
    }, [gameId]);

    function openHost(hostGame: number) {
        rememberMultiplayerGame(hostGame);
        rememberMultiplayerPage("play");
        props.openMultiplayer();
    }

    const hostChecked = host !== null;
    useEffect(() => {
        if (!isActive || mode !== "host" || gameId == null || standalone || roomRole !== null || hostChecked) {
            return;
        }
        let alive = true;
        const forGame = gameId;
        const asked = Date.now();
        multiplayerCheck("couch", forGame, "", "")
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
                    openHost(forGame);
                }
            });
        return () => {
            alive = false;
        };
    }, [isActive, mode, gameId, standalone, roomRole, hostChecked]);

    const ownAppid = info?.launchable && !info.fallback ? info.appid : 0;
    const playing = (ownAppid !== 0 && running.appid === ownAppid)
        || (gameId != null && running.playedGameId === gameId)
        || (gameId != null && running.appid !== 0 && props.live?.appid === running.appid && props.live.live.includes(gameId))
        || (running.appid !== 0 && Boolean(info?.versions?.rows.some((row) => row.appids.includes(running.appid))));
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
        if ((info?.launchable || info?.versions?.anyLaunchable) && gameId != null) {
            const about = { language, gameId, title: props.title, info };
            press = () => showPerGameSettings(about);
        }
        else if (info && gameId != null) {
            const about = { target: "play" as const, gameId, title: props.title };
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
        else if (host !== null && host.gate === null && gameId != null) {
            const hostGame = gameId;
            press = () => openHost(hostGame);
        }
        else if (host?.gate && gameId != null) {
            const about = { target: "couch" as const, gameId, title: props.title, host: true, tools: info?.tools ?? null };
            explain = () => void openFixIt(language, about);
        }
    }
    else {
        label = t(language, "play_game");
        if (info?.launchable && gameId != null) {
            const ready = { gameId, info };
            press = () => void playChosen(language, ready.gameId, ready.info);
        }
        else if (info && gameId != null) {
            const about = { target: "play" as const, gameId, title: props.title };
            explain = () => void openFixIt(language, about);
        }
    }
    if (standalone) {
        press = null;
        explain = () => showMultiplayerProblem(language, "Standalone Games Not Supported",
            t(language, "This game is a standalone game. Standalone games are currently not supported."));
    }

    function offered(next: PlayMode) {
        if (playing && next === "host") {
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
        setChosen({ gameId, mode: next });
    }

    const hostPending = mode === "host" && roomRole === null && gameId != null && host === null && !gameRunning && !playing;

    function onPress() {
        if (hostPending) {
            queuedHost.current = gameId;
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
    const playLit = Boolean(info?.launchable) && !playing;

    const run = fixPlan.run;
    const fixRun = run !== null && run.gameId === gameId && (run.running || run.failed) ? run : null;

    return { mode, label, stop, disabled: hostPending ? !playLit : press === null, onPress, onToggleMode, fixRun };
}
