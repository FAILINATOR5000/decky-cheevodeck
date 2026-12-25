import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from "react";

import { multiplayerCheck, multiplayerPlayInfo, multiplayerSearchMarks } from "../api";
import { showAddToCollection } from "../components/collections/AddToCollectionModal";
import { showPerGameSettings } from "../components/game/PerGameSettingsModal";
import { openFixIt } from "../components/multiplayer/FixItModal";
import { openNoticesFirst } from "../components/multiplayer/ImportantNoticeModal";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import type { ButtonHint } from "../components/ui/ButtonHints";
import { t, type LanguageCode } from "../locales";
import type { PlayInfo, TrackedSetPickerGame } from "../types";
import { logError } from "../utils/errors";
import { HOST_GATES, useFixPlan } from "../utils/fixPlan";
import { useGameFilePick } from "../utils/gameFilePick";
import { BUTTON_OPTIONS, BUTTON_SECONDARY, BUTTON_TRIGGER_LEFT, BUTTON_TRIGGER_RIGHT } from "../utils/gamepadButtons";
import { rememberMultiplayerGame, rememberMultiplayerPage } from "../utils/multiplayerChoices";
import { useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import { readMyGames, useMyGames } from "../utils/myGames";
import { anyGameRunning, launchInFlight, runningAppSnapshot, subscribeRunningApp } from "../utils/multiplayerSession";
import { requestPanelEntry } from "../utils/pendingPanelEntry";
import { openPanelOn, quickAccessIsHidden } from "../utils/quickAccess";
import { cachedPlayInfo, rememberPlayInfo } from "../utils/playInfoCache";
import { playChosen } from "../utils/playLaunch";
import { isNonRaGame } from "../utils/raGame";
import { confirmAmber, errorRed } from "../utils/style";

export type SearchGameActions = {
    hints: (game: TrackedSetPickerGame, inCollection: boolean, removeArmed: boolean) => ButtonHint[];
    language: LanguageCode;
    press: (game: TrackedSetPickerGame, button: number) => void;
    focus: (game: TrackedSetPickerGame) => void;
    watch: (game: TrackedSetPickerGame, element: HTMLElement) => () => void;
    subscribe: (gameId: number, listener: () => void) => () => void;
    answer: (gameId: number) => Answers | undefined;
    version: string;
};

type SearchGameActionsProps = {
    language: LanguageCode;
    showIcons: boolean;
    close: () => void;
    markLaunching?: () => void;
    outsidePanel?: boolean;
    showPlayButton?: boolean;
    showHost?: boolean;
};

type Answers = { launchable?: boolean; host?: string | null };

type Live = {
    props: SearchGameActionsProps;
    blocked: boolean;
    inRoom: boolean;
    owned: Set<number>;
};

function withMark(label: string, mark: boolean): ReactNode {
    return (
        <span>
            {label}
            <span style={{ color: errorRed, opacity: mark ? 1 : 0, transition: "opacity 0.2s" }}>*</span>
        </span>
    );
}

function searchCalls(live: MutableRefObject<Live>, changed: () => void) {
    const answers = new Map<number, Answers>();
    const listeners = new Map<number, Set<() => void>>();
    let desktopTools: { emudeck?: boolean; srm?: boolean } | null = null;
    const tried = new Set<number>();
    let generation = 0;
    let focused: TrackedSetPickerGame | null = null;
    let alive = true;
    let busy = false;

    const onScreen = new Map<number, TrackedSetPickerGame>();
    const watched = new Map<Element, TrackedSetPickerGame>();
    let observer: IntersectionObserver | null = null;
    let checking = false;

    function remember(gameId: number, asked: number, next: Answers) {
        if (asked !== generation || !alive) {
            return;
        }
        answers.set(gameId, { ...answers.get(gameId), ...next });
        tell(gameId);
    }

    function tell(gameId: number) {
        for (const listener of listeners.get(gameId) ?? []) {
            listener();
        }
    }

    function subscribe(gameId: number, listener: () => void) {
        const set = listeners.get(gameId) ?? new Set<() => void>();
        listeners.set(gameId, set);
        set.add(listener);
        return () => {
            set.delete(listener);
            if (set.size === 0) {
                listeners.delete(gameId);
            }
        };
    }

    function answer(gameId: number) {
        return answers.get(gameId);
    }

    function ask(gameIds: number[]): Promise<void> {
        for (const gameId of gameIds) {
            tried.add(gameId);
        }
        const asked = generation;
        const inRoom = live.current.inRoom;
        return multiplayerSearchMarks(gameIds)
            .then((found) => {
                desktopTools = found.tools;
                for (const mark of found.marks) {
                    const host = mark.host && HOST_GATES.includes(mark.host) ? mark.host : null;
                    remember(mark.gameId, asked, inRoom ? { launchable: mark.launchable } : { launchable: mark.launchable, host });
                }
            })
            .catch((e) => logError("search: couldn't check which games can launch and host", e));
    }

    function canPlay(gameId: number) {
        return live.current.owned.has(gameId) || isNonRaGame(gameId);
    }

    function wanted(gameId: number) {
        return Boolean(live.current.props.showPlayButton) && canPlay(gameId) && !tried.has(gameId);
    }

    function pump() {
        if (checking || !alive) {
            return;
        }
        const next = [...onScreen.keys()].filter((gameId) => wanted(gameId) && gameId !== focused?.gameId);
        if (focused !== null && wanted(focused.gameId)) {
            next.unshift(focused.gameId);
        }
        if (next.length === 0) {
            return;
        }
        checking = true;
        void ask(next).then(() => {
            checking = false;
            pump();
        });
    }

    function seen(entries: IntersectionObserverEntry[]) {
        for (const entry of entries) {
            const game = watched.get(entry.target);
            if (game === undefined) {
                continue;
            }
            if (entry.isIntersecting) {
                onScreen.set(game.gameId, game);
            }
            else {
                onScreen.delete(game.gameId);
            }
        }
        pump();
    }

    function watch(game: TrackedSetPickerGame, element: HTMLElement) {
        if (observer === null) {
            const view = element.ownerDocument.defaultView as Window & typeof globalThis;
            observer = new view.IntersectionObserver(seen, { threshold: 0 });
        }
        const watching = observer;
        watched.set(element, game);
        watching.observe(element);
        return () => {
            watching.unobserve(element);
            watched.delete(element);
            onScreen.delete(game.gameId);
        };
    }

    function focus(game: TrackedSetPickerGame) {
        focused = game;
        pump();
    }

    function forget() {
        generation += 1;
        tried.clear();
        const had = [...answers.keys()];
        answers.clear();
        for (const gameId of had) {
            tell(gameId);
        }
        pump();
    }

    function ownedChanged() {
        changed();
        pump();
    }

    function leftRoom() {
        for (const gameId of tried) {
            if (answers.get(gameId)?.host === undefined) {
                tried.delete(gameId);
            }
        }
        pump();
    }

    function stop() {
        alive = false;
        observer?.disconnect();
    }

    function hints(game: TrackedSetPickerGame, inCollection: boolean, removeArmed: boolean): ButtonHint[] {
        const { props, blocked, inRoom } = live.current;
        const language = props.language;
        const shown: ButtonHint[] = [{ button: "a", label: withMark(t(language, "Info"), false) }];
        let collectLabel = withMark(t(language, inCollection ? "Remove from Collection" : "Add to Collection"), false);
        if (removeArmed) {
            collectLabel = <span style={{ color: confirmAmber }}>{t(language, "Press again to remove")}</span>;
        }
        const collect: ButtonHint = { button: "l2", label: collectLabel };
        if (!canPlay(game.gameId) || !props.showPlayButton) {
            if (isNonRaGame(game.gameId)) {
                shown.push({ button: "r2", label: withMark(t(language, "game_card_settings"), false) });
            }
            shown.push(collect);
            return shown;
        }
        const known = answers.get(game.gameId);
        const unplayable = known?.launchable === false;
        if (!blocked) {
            const hostMark = inRoom || (known?.host !== undefined && known.host !== null);
            shown.push({ button: "y", label: withMark(t(language, "play_game"), unplayable) });
            if (props.showHost && !isNonRaGame(game.gameId)) {
                shown.push({ button: "x", label: withMark(t(language, "Host"), hostMark) });
            }
        }
        shown.push({ button: "r2", label: withMark(t(language, "game_card_settings"), unplayable && !isNonRaGame(game.gameId)) });
        shown.push(collect);
        return shown;
    }

    async function whenPlayable(game: TrackedSetPickerGame, go: (info: PlayInfo) => void, settings = false) {
        busy = true;
        const gameId = game.gameId;
        const asked = generation;
        try {
            const info = await multiplayerPlayInfo(gameId, null);
            rememberPlayInfo(gameId, info);
            remember(gameId, asked, { launchable: info.launchable });
            if (!alive) {
                return;
            }
            if (info.launchable || (settings && (info.versions?.anyLaunchable || isNonRaGame(gameId)))) {
                go(info);
                return;
            }
            await openFixIt(live.current.props.language, { target: "play", gameId: info.launchGameId ?? gameId, title: game.title });
        }
        catch (e) {
            logError("search: couldn't ask whether this game can launch", e);
        }
        finally {
            busy = false;
        }
    }

    function play(game: TrackedSetPickerGame) {
        void whenPlayable(game, (info) => {
            const { language, close, markLaunching } = live.current.props;
            void playChosen(language, info.launchGameId ?? game.gameId, info, () => {
                markLaunching?.();
                close();
            });
        });
    }

    function openSettings(game: TrackedSetPickerGame) {
        void whenPlayable(game, (info) => {
            const { language, close, markLaunching } = live.current.props;
            showPerGameSettings({
                language,
                gameId: info.launchGameId ?? game.gameId,
                title: game.title,
                info,
                onLaunching: () => {
                    markLaunching?.();
                    close();
                }
            });
        }, true);
    }

    function openHost(gameId: number) {
        const { language, close, outsidePanel } = live.current.props;
        rememberMultiplayerGame(gameId);
        rememberMultiplayerPage("play");
        if (outsidePanel) {
            close();
            const land = () => window.setTimeout(() => {
                if (quickAccessIsHidden()) {
                    openPanelOn({ kind: "multiplayer" });
                }
            }, 0);
            if (!openNoticesFirst(language, land)) {
                land();
            }
            return;
        }
        requestPanelEntry({ kind: "multiplayer" });
        close();
        openNoticesFirst(language);
    }

    async function host(game: TrackedSetPickerGame) {
        const language = live.current.props.language;
        if (live.current.inRoom) {
            showMultiplayerProblem(language, "Can't Host", t(language, "Cannot host now since you are already in a room."));
            return;
        }
        busy = true;
        const gameId = game.gameId;
        const asked = generation;
        let hostGame = gameId;
        try {
            const known = cachedPlayInfo(gameId) ?? await multiplayerPlayInfo(gameId, null);
            rememberPlayInfo(gameId, known);
            hostGame = known.launchGameId ?? gameId;
            const checked = await multiplayerCheck("couch", hostGame, "", "");
            const gate = checked.gate && HOST_GATES.includes(checked.gate) ? checked.gate : null;
            remember(gameId, asked, { host: gate });
            if (!alive) {
                return;
            }
            if (gate === null) {
                openHost(hostGame);
                return;
            }
            const tools = known.tools ?? desktopTools;
            await openFixIt(live.current.props.language, { target: "couch", gameId: hostGame, title: game.title, host: true, tools });
        }
        catch (e) {
            logError("search: couldn't check whether this game can host", e);
            if (alive) {
                openHost(hostGame);
            }
        }
        finally {
            busy = false;
        }
    }

    function press(game: TrackedSetPickerGame, button: number) {
        if (button === BUTTON_TRIGGER_LEFT) {
            if (busy || launchInFlight()) {
                return;
            }
            const { language, showIcons } = live.current.props;
            showAddToCollection({ language, showIcons, game });
            return;
        }
        const { showPlayButton, showHost } = live.current.props;
        if (busy || !canPlay(game.gameId)) {
            return;
        }
        if (button === BUTTON_TRIGGER_RIGHT) {
            if (showPlayButton || isNonRaGame(game.gameId)) {
                openSettings(game);
            }
            return;
        }
        if (!showPlayButton || anyGameRunning() || launchInFlight()) {
            return;
        }
        if (button === BUTTON_OPTIONS) {
            play(game);
        }
        else if (button === BUTTON_SECONDARY && showHost && !isNonRaGame(game.gameId)) {
            void host(game);
        }
    }

    return { hints, press, focus, watch, subscribe, answer, forget, ownedChanged, leftRoom, stop };
}

export function useSearchGameActions(props: SearchGameActionsProps): SearchGameActions | undefined {
    const running = useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const roomRole = useMultiplayerRoomRole();
    const fixPlan = useFixPlan();
    const { pick, changed: gameFilesChanged } = useGameFilePick();
    const [listed, setListed] = useState(0);
    const blocked = anyGameRunning() || launchInFlight();
    const listing = useMyGames().listing;
    const owned = useMemo(() => new Set((listing?.scanned ? listing.games : [])
        .filter((game) => game.onDevice).map((game) => game.gameId)), [listing]);
    const inRoom = roomRole !== null;
    const live = useRef<Live>({ props, blocked, inRoom, owned });
    live.current = { props, blocked, inRoom, owned };
    const [calls] = useState(() => searchCalls(live, () => setListed((was) => was + 1)));

    useEffect(() => {
        calls.forget();
    }, [fixPlan.finished, gameFilesChanged]);

    const pickSeen = useRef(pick);
    useEffect(() => {
        if (pickSeen.current === pick) {
            return;
        }
        pickSeen.current = pick;
        if (pick?.state === "done" && isNonRaGame(pick.gameId)) {
            void readMyGames();
        }
    }, [pick]);

    useEffect(() => {
        calls.ownedChanged();
    }, [owned]);

    useEffect(() => {
        if (!inRoom) {
            calls.leftRoom();
        }
    }, [inRoom]);

    useEffect(() => () => calls.stop(), []);

    if (!props.markLaunching && !props.outsidePanel) {
        return undefined;
    }
    const run = fixPlan.run;
    const version = [
        listed, running.appid, running.playedGameId, blocked, roomRole ?? "",
        run?.gameId ?? 0, run?.current ?? 0, run?.running ?? false, run?.failed ?? false
    ].join("|");
    return {
        hints: calls.hints, press: calls.press, focus: calls.focus, watch: calls.watch,
        subscribe: calls.subscribe, answer: calls.answer, language: props.language, version
    };
}
