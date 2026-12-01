import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { multiplayerCheck, multiplayerPlayInfo, multiplayerSavePlayPick } from "../api";
import { showPlayWith } from "../components/game/PlayWithModal";
import { showControls } from "../components/game/ControlsModal";
import { showDolphinMappings } from "../components/game/DolphinMappingsModal";
import { showSaveBackups } from "../components/game/SaveBackupsModal";
import { openFixIt } from "../components/multiplayer/FixItModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { MultiplayerAdapter, PlayInfo, PlayPick } from "../types";
import { logError } from "../utils/errors";
import { HOST_GATES, useFixPlan } from "../utils/fixPlan";
import { useGameFilePick } from "../utils/gameFilePick";
import { rememberMultiplayerGame, rememberMultiplayerPage } from "../utils/multiplayerChoices";
import { problemText } from "../utils/multiplayerProblems";
import { logMultiplayer, useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import {
    anyGameRunning,
    launchInFlight,
    playGame,
    runningAppSnapshot,
    type PlayChoice,
    subscribeRunningApp
} from "../utils/multiplayerSession";

export type PlayMode = "play" | "host" | "with" | "backups" | "controls";

const STANDALONE_CONSOLE = "Standalone";

const NEXT_MODE: Record<PlayMode, PlayMode> = { play: "host", host: "with", with: "backups", backups: "controls", controls: "play" };

type HostCheck = { gameId: number; gate: string | null };

const playInfos = new Map<number, PlayInfo>();

export function useGamePlayController(props: {
    gameId: number | null;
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
    const info = gameId == null ? null : loaded?.gameId === gameId ? loaded.info : playInfos.get(gameId) ?? null;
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
                playInfos.set(gameId, next);
                if (alive) {
                    setLoaded({ gameId, info: next });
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
        || (gameId != null && running.playedGameId === gameId);
    const gameRunning = anyGameRunning();

    function anotherGameRunning() {
        showMultiplayerProblem(language, "Another Game Is Running", t(language, "Close the running game first"));
    }

    function launch(forGame: number, appid: number, fallback: boolean, choice: PlayChoice = null, kind = "") {
        if (anyGameRunning() || launchInFlight()) {
            anotherGameRunning();
            return;
        }
        playGame(forGame, appid, fallback, choice, kind)
            .then((result) => {
                if (result.error === "busy") {
                    anotherGameRunning();
                }
                else if (!result.ok) {
                    showMultiplayerProblem(language, "Couldn't Start",
                        problemText(language, result.gate ?? result.error ?? "launch_failed", result.detail));
                }
            })
            .catch((e) => logError("play: the launch threw", e));
    }

    async function launchPicked(forGame: number, pick: PlayPick | null, remember: boolean) {
        try {
            if (remember) {
                await multiplayerSavePlayPick(forGame, "play", pick);
            }
            const choice = pick ?? {};
            const picked = await multiplayerPlayInfo(forGame, choice);
            if (!picked.launchable) {
                showMultiplayerProblem(language, "Couldn't Start", problemText(language, picked.gate ?? "launch_failed", picked.detail));
                return;
            }
            launch(forGame, picked.appid, picked.fallback, choice, picked.kind ?? "");
        }
        catch (e) {
            logError("play: Play With couldn't start the pick", e);
        }
    }

    function savedPlayAdapter(forGame: number, chosen: MultiplayerAdapter) {
        const cached = playInfos.get(forGame);
        if (cached) {
            const next = { ...cached, playAdapter: chosen };
            playInfos.set(forGame, next);
            setLoaded({ gameId: forGame, info: next });
        }
    }

    function openPlayWith(forGame: number) {
        showPlayWith({
            language,
            gameId: forGame,
            purpose: "launch",
            onPick: (pick, remember) => void launchPicked(forGame, pick, remember)
        });
    }

    let label: string;
    let press: (() => void) | null = null;
    let explain: (() => void) | null = null;
    if (mode === "controls") {
        label = t(language, "Controls");
        if (gameId != null && info?.dolphinMappings) {
            const about = { language, gameId, title: props.title };
            press = () => showDolphinMappings(about);
        }
        else if (gameId != null && info?.taps?.length) {
            const forGame = gameId;
            const about = {
                language, gameId, title: props.title, choices: info.taps, tapAuto: info.tapAuto ?? "",
                chosen: info.playAdapter ?? "auto"
            };
            press = () => showControls({ ...about, onSaved: (chosen) => savedPlayAdapter(forGame, chosen) });
        }
    }
    else if (mode === "backups") {
        label = t(language, "play_mode_backups");
        if (gameId != null) {
            const about = { language, gameId, title: props.title };
            press = () => showSaveBackups(about);
        }
    }
    else if (mode === "host") {
        label = t(language, "Host");
        if (roomRole !== null) {
            explain = () => showMultiplayerProblem(language, "Can't Host", t(language, "Cannot host now since you are already in a room."));
        }
        else if (playing) {
            explain = () => showMultiplayerProblem(language, "Can't Host", t(language, "You're playing this game right now. Close it first, then host it."));
        }
        else if (gameRunning) {
            explain = anotherGameRunning;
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
    else if (playing) {
        label = t(language, "Playing");
    }
    else if (mode === "with") {
        label = t(language, "Play With…");
        const unscanned = info?.gate === "no_scan" || info?.gate === "not_in_results";
        if (info && !unscanned && gameId != null) {
            const forGame = gameId;
            press = () => {
                if (anyGameRunning() || launchInFlight()) {
                    anotherGameRunning();
                    return;
                }
                openPlayWith(forGame);
            };
        }
        else if (info && gameId != null) {
            const about = { target: "play" as const, gameId, title: props.title };
            explain = () => void openFixIt(language, about);
        }
    }
    else {
        label = t(language, "play_game");
        if (info?.launchable && gameId != null) {
            const ready = { gameId, appid: info.appid, fallback: info.fallback, kind: info.kind ?? "" };
            press = () => launch(ready.gameId, ready.appid, ready.fallback, null, ready.kind);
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
        if (standalone) {
            return next === "play" || next === "host";
        }
        return (next !== "backups" || Boolean(info?.backups))
            && (next !== "controls" || Boolean(info?.dolphinMappings) || Boolean(info?.taps?.length));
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

    return { mode, label, disabled: hostPending ? !playLit : press === null, onPress, onToggleMode, fixRun };
}
