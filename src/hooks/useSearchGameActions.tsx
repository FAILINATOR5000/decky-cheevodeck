import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from "react";

import { multiplayerCheck, multiplayerPlayInfo } from "../api";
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
import { BUTTON_OPTIONS, BUTTON_SECONDARY, BUTTON_TRIGGER_RIGHT } from "../utils/gamepadButtons";
import { rememberMultiplayerGame, rememberMultiplayerPage } from "../utils/multiplayerChoices";
import { useMultiplayerRoomRole } from "../utils/multiplayerRoomState";
import { useMyGames } from "../utils/myGames";
import { anyGameRunning, launchInFlight, runningAppSnapshot, subscribeRunningApp } from "../utils/multiplayerSession";
import { requestPanelEntry } from "../utils/pendingPanelEntry";
import { cachedPlayInfo, rememberPlayInfo } from "../utils/playInfoCache";
import { launchGame } from "../utils/playLaunch";
import { errorRed } from "../utils/style";

export type SearchGameActions = {
    hints: (game: TrackedSetPickerGame) => ButtonHint[];
    language: LanguageCode;
    press: (game: TrackedSetPickerGame, button: number) => void;
    focus: (game: TrackedSetPickerGame) => void;
    watch: (game: TrackedSetPickerGame, element: HTMLElement) => () => void;
    version: string;
};

type SearchGameActionsProps = {
    language: LanguageCode;
    close: () => void;
    markLaunching?: () => void;
};

type Answers = { play?: PlayInfo; host?: string | null };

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
        changed();
    }

    function ask(game: TrackedSetPickerGame): Promise<unknown> {
        const gameId = game.gameId;
        const known = answers.get(gameId);
        tried.add(gameId);
        const asked = generation;
        const asks: Promise<void>[] = [];
        if (known?.play === undefined) {
            asks.push(multiplayerPlayInfo(gameId, null)
                .then((info) => {
                    rememberPlayInfo(gameId, info);
                    remember(gameId, asked, { play: info });
                })
                .catch((e) => logError("search: couldn't ask whether this game can launch", e)));
        }
        if (known?.host === undefined && !live.current.inRoom) {
            asks.push(multiplayerCheck("couch", gameId, "", "")
                .then((checked) => {
                    remember(gameId, asked, { host: checked.gate && HOST_GATES.includes(checked.gate) ? checked.gate : null });
                })
                .catch((e) => logError("search: couldn't check whether this game can host", e)));
        }
        return Promise.all(asks);
    }

    function wanted(game: TrackedSetPickerGame) {
        return live.current.owned.has(game.gameId) && !tried.has(game.gameId);
    }

    function pump() {
        if (checking || !alive) {
            return;
        }
        const next = focused !== null && wanted(focused) ? focused : [...onScreen.values()].find(wanted);
        if (next === undefined) {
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
        if (answers.size > 0) {
            answers.clear();
            changed();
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

    function hints(game: TrackedSetPickerGame): ButtonHint[] {
        const { props, blocked, inRoom, owned } = live.current;
        const language = props.language;
        const shown: ButtonHint[] = [{ button: "a", label: withMark(t(language, "Info"), false) }];
        if (!owned.has(game.gameId)) {
            return shown;
        }
        const known = answers.get(game.gameId);
        const unplayable = known?.play !== undefined && !known.play.launchable;
        if (!blocked) {
            const hostMark = inRoom || (known?.host !== undefined && known.host !== null);
            shown.push({ button: "y", label: withMark(t(language, "play_game"), unplayable) });
            shown.push({ button: "x", label: withMark(t(language, "Host"), hostMark) });
        }
        shown.push({ button: "r2", label: withMark(t(language, "Per-Game Settings"), unplayable) });
        return shown;
    }

    async function whenPlayable(game: TrackedSetPickerGame, go: (info: PlayInfo) => void) {
        busy = true;
        const gameId = game.gameId;
        const asked = generation;
        try {
            const info = await multiplayerPlayInfo(gameId, null);
            rememberPlayInfo(gameId, info);
            remember(gameId, asked, { play: info });
            if (!alive) {
                return;
            }
            if (info.launchable) {
                go(info);
                return;
            }
            await openFixIt(live.current.props.language, { target: "play", gameId, title: game.title });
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
            markLaunching?.();
            close();
            launchGame(language, game.gameId, info.appid, info.fallback, null, info.kind ?? "");
        });
    }

    function openSettings(game: TrackedSetPickerGame) {
        void whenPlayable(game, (info) => {
            const { language, close, markLaunching } = live.current.props;
            showPerGameSettings({
                language,
                gameId: game.gameId,
                title: game.title,
                info,
                onLaunching: () => {
                    markLaunching?.();
                    close();
                }
            });
        });
    }

    function openHost(gameId: number) {
        const { language, close } = live.current.props;
        rememberMultiplayerGame(gameId);
        rememberMultiplayerPage("play");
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
        try {
            const checked = await multiplayerCheck("couch", gameId, "", "");
            const gate = checked.gate && HOST_GATES.includes(checked.gate) ? checked.gate : null;
            remember(gameId, asked, { host: gate });
            if (!alive) {
                return;
            }
            if (gate === null) {
                openHost(gameId);
                return;
            }
            const tools = answers.get(gameId)?.play?.tools ?? cachedPlayInfo(gameId)?.tools ?? null;
            await openFixIt(live.current.props.language, { target: "couch", gameId, title: game.title, host: true, tools });
        }
        catch (e) {
            logError("search: couldn't check whether this game can host", e);
            if (alive) {
                openHost(gameId);
            }
        }
        finally {
            busy = false;
        }
    }

    function press(game: TrackedSetPickerGame, button: number) {
        if (busy || !live.current.owned.has(game.gameId)) {
            return;
        }
        if (button === BUTTON_TRIGGER_RIGHT) {
            openSettings(game);
            return;
        }
        if (anyGameRunning() || launchInFlight()) {
            return;
        }
        if (button === BUTTON_OPTIONS) {
            play(game);
        }
        else if (button === BUTTON_SECONDARY) {
            void host(game);
        }
    }

    return { hints, press, focus, watch, forget, ownedChanged, leftRoom, stop };
}

export function useSearchGameActions(props: SearchGameActionsProps): SearchGameActions | undefined {
    const running = useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const roomRole = useMultiplayerRoomRole();
    const fixPlan = useFixPlan();
    const gameFilesChanged = useGameFilePick().changed;
    const [answered, setAnswered] = useState(0);
    const blocked = anyGameRunning() || launchInFlight();
    const listing = useMyGames().listing;
    const owned = useMemo(() => new Set((listing?.scanned ? listing.games : [])
        .filter((game) => game.onDevice).map((game) => game.gameId)), [listing]);
    const inRoom = roomRole !== null;
    const live = useRef<Live>({ props, blocked, inRoom, owned });
    live.current = { props, blocked, inRoom, owned };
    const [calls] = useState(() => searchCalls(live, () => setAnswered((was) => was + 1)));

    useEffect(() => {
        calls.forget();
    }, [fixPlan.finished, gameFilesChanged]);

    useEffect(() => {
        calls.ownedChanged();
    }, [owned]);

    useEffect(() => {
        if (!inRoom) {
            calls.leftRoom();
        }
    }, [inRoom]);

    useEffect(() => () => calls.stop(), []);

    if (!props.markLaunching) {
        return undefined;
    }
    const run = fixPlan.run;
    const version = [
        answered, running.appid, running.playedGameId, blocked, roomRole ?? "",
        run?.gameId ?? 0, run?.current ?? 0, run?.running ?? false, run?.failed ?? false
    ].join("|");
    return { hints: calls.hints, press: calls.press, focus: calls.focus, watch: calls.watch, language: props.language, version };
}
