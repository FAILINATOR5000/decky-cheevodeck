import { DialogButton, Focusable, PanelSectionRow, SliderField } from "@decky/ui";
import { FaGamepad, FaLifeRing } from "react-icons/fa";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { PanelSection } from "../components/ui/PanelSection";
import { BackButton } from "../components/ui/BackButton";
import { BottomFocusAnchor } from "../components/ui/BottomFocusAnchor";
import { FocusableItem } from "../components/ui/FocusableItem";
import { ConfirmRow } from "../components/ui/ConfirmRow";
import { FocusTarget } from "../components/ui/FocusTarget";
import { PageHelpButton, PageNavStrip } from "../components/ui/PageNavStrip";
import { SubTabButton } from "../components/ui/SubTabButton";
import { ModeChart } from "../components/multiplayer/ModeChart";
import { ModeSummaryCard } from "../components/multiplayer/ModeCompare";
import { openFixIt, showFixIt, type FixItRequest } from "../components/multiplayer/FixItModal";
import { FixRunLine } from "../components/multiplayer/FixRunLine";
import { setMultiplayerPageShown, useFixPlan } from "../utils/fixPlan";
import { forgetGameFile, gameFilePickFailure, useGameFilePick } from "../utils/gameFilePick";
import { showMultiplayerProblem, type ProblemItem } from "../components/multiplayer/ProblemModal";
import { HostOptionsNote } from "../components/multiplayer/HostOptionsModal";
import { RetroArchQuitHotkey } from "../components/multiplayer/RetroArchQuitHotkey";
import { openStreamSetup } from "../components/multiplayer/StreamSetupModal";
import { TextViewerModal } from "../components/ui/TextViewerModal";
import { ToggleRow } from "../components/ui/ToggleRow";
import { GameHeaderCard, useGameHeaderArt } from "../components/games/GameHeaderCard";
import { openCorePicker } from "../components/multiplayer/CorePickerModal";
import { showPerGameSettings, showRoomControls } from "../components/game/PerGameSettingsModal";
import { showPlayWith } from "../components/game/PlayWithModal";
import { showAddToCollection } from "../components/collections/AddToCollectionModal";
import { RoomChatBox } from "../components/multiplayer/RoomChatBox";
import { RoomTable, type RoomTableVoice, type StreamSeatState } from "../components/multiplayer/RoomTable";
import { ROOM_TABS, RoomTabs } from "../components/multiplayer/RoomTabs";
import { GameVoteTab } from "../components/multiplayer/GameVoteTab";
import { LoungeTab } from "../components/multiplayer/LoungeTab";
import { pressOwnMic } from "../components/multiplayer/VoiceDialogs";
import { FriendsTab } from "../components/multiplayer/FriendsTab";
import { openSeatCard } from "../components/multiplayer/SeatCardModal";
import { openInviteFriends } from "../components/multiplayer/InviteFriendsModal";
import { openChatSay } from "../components/multiplayer/ChatSayModal";
import { openMessageCenter } from "../components/multiplayer/MessageCenterModal";
import { openHostRoom } from "../components/multiplayer/HostRoomModal";
import { confirmFriendsService, friendsServiceOn } from "../components/multiplayer/FriendsServiceConfirm";
import { confirmRequestHelp } from "../components/multiplayer/RequestHelpConfirm";
import { openStreamScreenWarning } from "../components/multiplayer/StreamScreenWarningModal";
import { openUnreadyStart } from "../components/multiplayer/UnreadyStartModal";
import { openImportantNotice } from "../components/multiplayer/ImportantNoticeModal";
import { bitrateLabel, openStreamBitrate } from "../components/multiplayer/StreamBitrateModal";
import { openRooms } from "../components/multiplayer/RoomsModal";
import { SectionTitle } from "../components/ui/SectionTitle";
import { useMultiplayer } from "../components/multiplayer/MultiplayerContext";
import { CheevoCheckGamesModal } from "../components/pickers/CheevoCheckGamesModal";
import { skipWhileHidden } from "../components/panel/skipWhileHidden";
import { landOnTop, overrideRecord, topEntryId, usePageLanding, type LandingWindows } from "../focusRecords";
import { requestRoute } from "../utils/pendingPanelEntry";
import { t, type LanguageCode } from "../locales";
import type {
    ButtonSpacing,
    CheevoCheckBrowseRow,
    MultiplayerCoreChoice,
    MultiplayerGuestGame,
    MultiplayerAdapter,
    MultiplayerLoungeGame,
    MultiplayerMode,
    MultiplayerRoomTab,
    MultiplayerSeatState,
    MultiplayerTab,
    Payload,
    ShortcutButton,
    ViewKey
} from "../types";
import { showManagedModal } from "../utils/modalRegistry";
import { logError } from "../utils/errors";
import { BUTTON_TRIGGER_LEFT } from "../utils/gamepadButtons";
import { multiplayerGuestGames, multiplayerPlayInfo, multiplayerSendSos, multiplayerTakeRefreshNote, saveMpFriendsEnabled } from "../api";
import { anyGameRunning, otherGameRunning } from "../utils/multiplayerSession";
import { cachedPlayInfo, nameVersion, rememberPlayInfo } from "../utils/playInfoCache";
import { anotherGameRunning, chooseVersion, stopRunningGame } from "../utils/playLaunch";
import {
    forgetMultiplayerRoomTab,
    multiplayerChoices,
    rememberMultiplayerLoungeGame,
    rememberMultiplayerRoomTab
} from "../utils/multiplayerChoices";
import { shortcutButtonGlyphs } from "../utils/options";
import { changeMicLevel, changePttToggle, changePushToTalk, changeSensitivity, usePushToTalk, useVoiceChat } from "../utils/voiceChat";
import {
    changeDuck,
    changeDuckStrength,
    changeGameVolume,
    changeIncomingVolume,
    useGameVolume
} from "../utils/gameVolume";
import { changeOutputVolume, useOutputVolume } from "../utils/outputVolume";
import { screenMaxRefresh } from "../utils/screenRefresh";
import {
    changeFramePacing,
    changeSlowConnection,
    changeStreamOverlay,
    changeVsync,
    pressRemoveStreaming,
    setupRunning,
    streamScreenWarningOff,
    updateStreaming,
    useFramePacing,
    useSlowConnection,
    useStreamOverlay,
    useStreamSetup,
    useVsync
} from "../utils/streamPlay";
import { changeChatToastsInGame, logMultiplayer, unreadyStartWarningShown, useChatToastsInGame } from "../utils/multiplayerRoomState";
import { mainRunningApp, runningAppId } from "../utils/steam/runningApp";
import { ProgressBar } from "../components/ui/ProgressBar";
import { CoreInstallLine, useCoreInstalls } from "../components/emulators/CoreInstall";
import { bannerSize, modalSize, textSize } from "../utils/scale";
import { hotspotWithoutInternet, useHotspot } from "../utils/hotspotState";
import { getCurrentControllerGlyphStyle } from "../utils/controllerGlyphs";
import { ButtonHints, type ButtonHint } from "../components/ui/ButtonHints";
import { openExternalUrl, raLookupSearchUrl } from "../utils/navigation";
import { playMoveSound, playOkSound } from "../utils/navSound";
import { ROOM_ENDED, gateText, problemText, roomGameWhy, streamHostProblemText, warningText } from "../utils/multiplayerProblems";
import { useMainViewedSet } from "../utils/mainViewedSet";
import { isNonRaGame } from "../utils/raGame";
import {
    bodyTextStyle,
    errorRed,
    regularButtonSpacingStyle,
    steamPlayGreen,
    steamPlayGrey,
    steamPlayGreyText,
    warnAmber
} from "../utils/style";

const BACK_BUTTON_SCROLL_MARGIN_PX = 24;
const NAV_ENTER_MAINTAIN_Y = 3;
const DIR_UP = 9;

const DOLPHIN_CONSOLES = ["GameCube", "Wii"];
const GBA_SYSTEM = 5;
const N3DS_SYSTEM = 62;
const SWITCH_SYSTEM = 901;
const XBOX_SYSTEM = 22;
const LINK_INSTALLS: Record<string, { core: string; name: string }> = {
    link_needs_gambatte: { core: "gambatte", name: "Gambatte" },
    link_needs_gpsp: { core: "gpsp", name: "gpSP" },
    link_needs_melondsds: { core: "melondsds", name: "melonDS DS" },
    link_needs_ppsspp: { core: "ppsspp", name: "PPSSPP" }
};
const UNLOAD_SAVE_SYSTEMS = [9, 81, 14, 43, 27, 60, 24, 29];
const DREAMCAST_SYSTEM = 40;
const NO_CORES: MultiplayerCoreChoice[] = [];

const STREAM_SEAT_STATES: StreamSeatState[] = ["pairing", "connecting", "streaming", "relay", "failed"];

function asSentence(language: LanguageCode, text: string): string {
    const trimmed = text.trim();
    if (/[.!?。！？]$/.test(trimmed)) {
        return trimmed;
    }
    return trimmed + (language === "ja" ? "。" : ".");
}

function seatMark(ready: boolean, seatState: MultiplayerSeatState | undefined, can: boolean): "ready" | MultiplayerSeatState {
    if (ready) {
        return "ready";
    }
    return seatState || (can ? "" : "never");
}

function streamSeat(value: string | undefined): StreamSeatState {
    return STREAM_SEAT_STATES.find((state) => state === value) ?? "";
}

const TABS: { tab: MultiplayerTab; labelKey: string; focusKey: string }[] = [
    { tab: "play", labelKey: "play_game", focusKey: "multiplayer:tab:play" },
    { tab: "friends", labelKey: "Friends", focusKey: "multiplayer:tab:friends" }
];


const SETUP_LINES: Record<string, { key: string; color?: string }> = {
    sunshine: { key: "Downloading Sunshine…" },
    moonlight: { key: "Installing Moonlight…" },
    finishing: { key: "Finishing setup…" },
    done: { key: "Streaming is ready." },
    failed: { key: "Couldn't set up streaming. Check your internet connection and try again.", color: errorRed }
};

const UPDATE_LINES: Record<string, { key: string; color?: string }> = {
    sunshine: { key: "Updating Sunshine…" },
    moonlight: { key: "Updating Moonlight…" },
    finishing: { key: "Finishing the update…" },
    done: { key: "Streaming is ready." },
    failed: { key: "Couldn't update streaming. Check your internet connection and try again.", color: errorRed }
};

const MODE_FACTS = ["link_system", "link_gc_no_lan", "ds_no_couch", "psp_no_couch", "n3ds_no_couch", "switch_no_couch", "xbox_no_couch",
    "pcsx2_no_multiplayer", "link_gba_cant_link"];

const SYNC_FREQUENCIES = [600, 1800, 3600, 7200, 10800, 14400, 18000, 36000, 54000];

const PER_GAME_KEYS = ["multiplayer:controls", "multiplayer:toggle:share", "multiplayer:toggle:watch", "multiplayer:adapter",
    "multiplayer:core", "multiplayer:linkgames", "multiplayer:linkcore", "multiplayer:runswith", "multiplayer:streambitrate",
    "multiplayer:toggle:synccheck", "multiplayer:synccheck"];

function perGameFallback(key: string, joined: boolean): string[] {
    const at = PER_GAME_KEYS.indexOf(key);
    const near: string[] = [];
    for (let step = 1; step < PER_GAME_KEYS.length; step++) {
        if (at + step < PER_GAME_KEYS.length) {
            near.push(PER_GAME_KEYS[at + step]);
        }
        if (at - step >= 0) {
            near.push(PER_GAME_KEYS[at - step]);
        }
    }
    return [...near, "multiplayer:toggle:hardcore", joined ? "multiplayer:leave" : "multiplayer:host", "multiplayer:back"];
}

function syncFrequencyLabel(language: LanguageCode, frames: number) {
    if (frames === 0) {
        return t(language, "Off");
    }
    if (frames === 600) {
        return t(language, "Default (10 sec)");
    }
    const seconds = frames / 60;
    return seconds < 60
        ? t(language, "{{count}} sec", { count: seconds })
        : t(language, "{{count}} min", { count: seconds / 60 });
}

const ADAPTER_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Team Player",
    "4way": "Multiplayer Adapter: 4-Way Play",
    port1: "Multitap: Port 1",
    port2: "Multitap: Port 2",
    "auto:team": "Multiplayer Adapter: Auto (Team Player)",
    "auto:4way": "Multiplayer Adapter: Auto (4-Way Play)",
    "auto:port1": "Multitap: Auto (Port 1)",
    "auto:port2": "Multitap: Auto (Port 2)",
    "auto:on": "Multitap: Auto (On)",
    "auto:off": "Multitap: Auto (Off)",
    "auto:off:adapter": "Multiplayer Adapter: Auto (Off)",
    "off:multitap": "Multitap: Off",
    "off:adapter": "Multiplayer Adapter: Off"
};

type MultiplayerPageState = {
    view: ViewKey;
    language: LanguageCode;
    buttonSpacing: ButtonSpacing;
    showIcons: boolean;
    mouseKeyboardMode: boolean;
    payload: Payload | null;
    dynamicAllGames: boolean;
    dynamicInitialRows: number;
    dynamicRowStep: number;
    dynamicPrefetchDistance: number;
    dynamicSentinelRootMargin: number;
    showDeveloperOptions: boolean;
};

type MultiplayerPageActions = {
    onBack: () => void | Promise<void>;
    onHome: () => void | Promise<void>;
    onSetUpVoiceShortcuts: () => void;
    onOpenDolphinMapper: () => void;
};

type MultiplayerPageProps = {
    state: MultiplayerPageState;
    actions: MultiplayerPageActions;
};

function HintSlot(props: { forms: ButtonHint[]; shown: number; over?: ButtonHint }) {
    const style = getCurrentControllerGlyphStyle();
    return (
        <div style={{ display: "inline-grid" }}>
            {props.forms.map((form, index) => (
                <div key={index} style={{ gridArea: "1 / 1", visibility: index === props.shown ? "visible" : "hidden" }}>
                    <ButtonHints style={style} hints={[form]} />
                </div>
            ))}
            {props.over && (
                <div style={{ gridArea: "1 / 1", width: 0, whiteSpace: "nowrap" }}>
                    <ButtonHints style={style} hints={[props.over]} />
                </div>
            )}
        </div>
    );
}

function OutputVolumeRow(props: { language: LanguageCode; heading: boolean; style: CSSProperties; focusFallback: string[] }) {
    const volume = useOutputVolume();
    if (volume === null) {
        return null;
    }
    return (
        <>
            {props.heading && <SectionTitle label={t(props.language, "Global")} />}
            <PanelSectionRow>
                <FocusTarget focusKey="multiplayer:voice:output" focusFallback={props.focusFallback} style={props.style}>
                    <SliderField
                        label={t(props.language, "Master Volume")}
                        description={t(props.language, "Volume for everything you hear.")}
                        value={volume}
                        min={0}
                        max={100}
                        step={5}
                        showValue
                        valueSuffix="%"
                        layout="below"
                        bottomSeparator="none"
                        onChange={changeOutputVolume}
                    />
                </FocusTarget>
            </PanelSectionRow>
        </>
    );
}

function ReadyOffLog(props: { line: string; back: string }) {
    const saidRef = useRef("");
    useEffect(() => {
        const said = saidRef.current;
        saidRef.current = props.line;
        if (props.line) {
            logMultiplayer(props.line);
        }
        else if (said && props.back) {
            logMultiplayer(props.back);
        }
    }, [props.line]);
    return null;
}

function MultiplayerPage(props: MultiplayerPageProps) {
    const { state, actions: page } = props;
    const { language } = state;
    const visible = state.view === "multiplayer";
    const { state: mp, actions, friends, page: tabs } = useMultiplayer();
    const fixPlan = useFixPlan();
    const gameFilePick = useGameFilePick().pick;
    const fixRun = fixPlan.run;

    useEffect(() => {
        setMultiplayerPageShown(visible);
        return () => setMultiplayerPageShown(false);
    }, [visible]);
    const landingWindows = useRef<LandingWindows | null>(null);
    const streamModeNav = useRef<any>(null);
    const [playFocused, setPlayFocused] = useState(false);
    const [mapperFocused, setMapperFocused] = useState(false);
    const [hostFocused, setHostFocused] = useState(false);
    const [pickFocused, setPickFocused] = useState(false);
    const [sosFocused, setSosFocused] = useState(false);
    const [sosBox, setSosBox] = useState<HTMLDivElement | null>(null);
    const [sosRoom, setSosRoom] = useState<number | null>(null);
    const [sosWord, setSosWord] = useState(0);
    const sosMeasureRef = useRef<HTMLDivElement>(null);
    const [, setSosTick] = useState(0);
    const [screenHz, setScreenHz] = useState<number | null>(null);
    const voice = useVoiceChat(visible);
    const [seatAction, setSeatAction] = useState<{ label: string | null; own: boolean }>({ label: null, own: false });
    const pushToTalk = usePushToTalk();
    const gameVolume = useGameVolume(visible);
    const stream = useStreamSetup(visible && mp.mode === "stream");
    const slowConnection = useSlowConnection();
    const vsync = useVsync();
    const framePacing = useFramePacing();
    const streamOverlay = useStreamOverlay();
    const chatToastsInGame = useChatToastsInGame();
    const hotspot = useHotspot();

    useEffect(() => {
        if (visible) {
            void screenMaxRefresh().then(setScreenHz);
        }
    }, [visible]);

    useEffect(() => {
        if (!visible) {
            return;
        }
        multiplayerTakeRefreshNote()
            .then((note) => {
                if (note.ok && note.show) {
                    openImportantNotice(language);
                }
            })
            .catch((e) => logError("multiplayer: the 60 Hz note", e));
    }, [visible]);

    const payloadGameId = state.payload?.gameId ?? null;
    const viewedSetId = useMainViewedSet(payloadGameId)?.gameId ?? null;
    const [viewedLaunch, setViewedLaunch] = useState<{ gameId: number; launchId: number } | null>(null);
    const viewedLaunchId = viewedSetId === null ? null
        : viewedLaunch?.gameId === viewedSetId ? viewedLaunch.launchId
        : cachedPlayInfo(viewedSetId, payloadGameId)?.launchGameId ?? null;
    useEffect(() => {
        if (!visible || viewedSetId === null || payloadGameId === null) {
            return;
        }
        let alive = true;
        multiplayerPlayInfo(viewedSetId, null, "", payloadGameId)
            .then((info) => {
                rememberPlayInfo(viewedSetId, info, payloadGameId);
                if (alive) {
                    setViewedLaunch({ gameId: viewedSetId, launchId: info.launchGameId ?? payloadGameId });
                }
            })
            .catch((e) => logError("play together: couldn't ask which file the viewed set launches", e));
        return () => {
            alive = false;
        };
    }, [visible, viewedSetId, payloadGameId]);
    const currentGameId = viewedSetId !== null && viewedLaunchId === viewedSetId ? viewedSetId : payloadGameId;
    useEffect(() => {
        if (visible) {
            actions.setCurrentGameId(currentGameId);
            actions.setPayloadGameId(payloadGameId);
        }
    }, [visible, currentGameId, payloadGameId]);

    const choices = mp.check?.local?.choices ?? NO_CORES;

    const checkAnswered = mp.loaded && (mp.gameId === null || mp.checkKnown);
    const [lowerDrawn, setLowerDrawn] = useState(false);
    useEffect(() => {
        if (checkAnswered) {
            setLowerDrawn(true);
        }
    }, [checkAnswered]);
    const drawLower = lowerDrawn || checkAnswered;

    const roomId = mp.hosted?.id ?? mp.joined?.room.room ?? "";
    const roomVoice = mp.hosted ? mp.hosted.voice : Boolean(mp.joined?.room.voice);
    const [roomTabChoice, setRoomTabChoice] = useState(() => multiplayerChoices().roomTab);
    const streamRoom = (mp.hosted?.mode ?? mp.joined?.room.mode) === "stream";
    const tabOff: Partial<Record<MultiplayerRoomTab, boolean>> = { audio: !roomVoice, stream: !streamRoom };
    const chosenTab = roomTabChoice.room === roomId ? roomTabChoice.tab : "room";
    const roomTab: MultiplayerRoomTab = ROOM_TABS.some((entry) => entry.tab === chosenTab) && !tabOff[chosenTab] ? chosenTab : "room";
    function showRoomTab(tab: MultiplayerRoomTab) {
        setRoomTabChoice({ room: roomId, tab });
        rememberMultiplayerRoomTab(roomId, tab);
    }
    useEffect(() => {
        if (mp.loaded && !roomId) {
            setRoomTabChoice({ room: "", tab: "room" });
            forgetMultiplayerRoomTab();
        }
    }, [mp.loaded, roomId]);
    const tabBodyRef = useRef<HTMLDivElement | null>(null);
    const cursorTab = useRef<MultiplayerRoomTab | null>(null);
    const lostTab = roomTabChoice.room === roomId && tabOff[roomTabChoice.tab] ? roomTabChoice.tab : null;
    useEffect(() => {
        if (!lostTab) {
            return;
        }
        const wasInside = cursorTab.current === lostTab;
        showRoomTab("room");
        if (wasInside) {
            landOnTop("multiplayer", "multiplayer:roomtab:room");
        }
    }, [lostTab]);
    const cursorOnChart = useRef(false);
    const guestMode = mp.joined?.room.mode ?? null;
    const seenGuestMode = useRef(guestMode);
    useEffect(() => {
        const before = seenGuestMode.current;
        seenGuestMode.current = guestMode;
        if (guestMode && before && before !== guestMode && cursorOnChart.current) {
            landOnTop("multiplayer", `multiplayer:mode:${guestMode}`);
        }
    }, [guestMode]);
    const [loungeGame, setLoungeGame] = useState(() => multiplayerChoices().loungeGame);
    function showLoungeGame(game: MultiplayerLoungeGame) {
        setLoungeGame(game);
        rememberMultiplayerLoungeGame(game);
    }

    const sosHost = mp.hosted;
    const sosUntilMs = (sosHost?.sosUntil ?? 0) * 1000;
    const sosAsked = Boolean(sosHost && (sosHost.sosPending || sosUntilMs > Date.now()));
    const sosShown = Boolean(sosHost && sosHost.state === "playing" && sosHost.where === "online" && !sosHost.private
        && (sosHost.mode === "stream" || (sosHost.mode === "couch" && sosHost.emulator === "retroarch")));
    usePageLanding({
        view: "multiplayer",
        active: visible,
        subject: null,
        tabPath: [tabs.tab, mp.mode, roomTab, loungeGame],
        restoreTabPath: ([nextTab, nextMode, nextRoomTab, nextLounge]) => {
            let changed = false;
            const tab = TABS.find((entry) => entry.tab === nextTab);
            if (tab && tab.tab !== tabs.tab) {
                tabs.show(tab.tab);
                changed = true;
            }
            if ((nextMode === "link" || nextMode === "couch" || nextMode === "stream") && nextMode !== mp.tab && !mp.hosted && !mp.joined) {
                actions.setTab(nextMode);
                changed = true;
            }
            const nextShown = ROOM_TABS.find((entry) => entry.tab === nextRoomTab)?.tab;
            if (roomId && nextShown && !tabOff[nextShown] && nextShown !== roomTab) {
                showRoomTab(nextShown);
                changed = true;
            }
            if ((nextLounge === "ttt" || nextLounge === "c4" || nextLounge === "rev" || nextLounge === "chk") && nextLounge !== loungeGame) {
                showLoungeGame(nextLounge);
                changed = true;
            }
            return changed;
        },
        defaultKey: "multiplayer:back",
        ready: tabs.tab === "friends" ? friends.state.data !== null : drawLower && (mp.gameId === null || mp.modes !== null),
        holds: (key) => (key === "multiplayer:sos" && sosShown && !sosAsked) || (landingWindows.current?.holds(key) ?? false),
        open: (key) => {
            if (key !== "multiplayer:sos") {
                landingWindows.current?.open(key);
            }
        },
        timing: { revealDeadlineMs: 1000, pressGuardCeilingMs: 1050 }
    });

    const shown = mp.gameId !== null && mp.gameId === payloadGameId ? state.payload : mp.headerPayload;
    const art = useGameHeaderArt(mp.gameId, shown, state.showIcons && visible);
    const linkInstalls = useCoreInstalls(() => undefined);
    useEffect(() => {
        const wait = sosUntilMs - Date.now();
        if (wait <= 0) {
            return;
        }
        const timer = window.setTimeout(() => setSosTick((tick) => tick + 1), wait + 100);
        return () => window.clearTimeout(timer);
    }, [sosUntilMs]);
    useEffect(() => {
        const view = sosBox?.ownerDocument.defaultView;
        if (!sosBox || !view) {
            return;
        }
        const measure = () => {
            setSosRoom(sosBox.clientWidth);
            setSosWord(sosMeasureRef.current?.offsetWidth ?? 0);
        };
        measure();
        const observer = new view.ResizeObserver(measure);
        observer.observe(sosBox);
        if (sosMeasureRef.current) {
            observer.observe(sosMeasureRef.current);
        }
        return () => {
            observer.disconnect();
        };
    }, [sosBox]);

    if (!visible) {
        return null;
    }

    const hosted = mp.hosted;
    const joined = mp.joined;
    const onPlay = tabs.tab === "play";
    const local = mp.check?.local ?? null;
    const roomCore = hosted?.core ?? joined?.room.core ?? local?.core ?? "";
    const runsPpsspp = roomCore === "ppsspp" || roomCore === "ppsspp-standalone";
    const runsRmg = mp.mode === "couch" && roomCore === "rmg-standalone";
    const systemId = hosted?.systemId ?? joined?.room.systemId
        ?? mp.games?.find((game) => game.gameId === mp.gameId)?.systemId;
    const runs3ds = systemId === N3DS_SYSTEM;
    const pingsSaves = (hosted?.emulator ?? joined?.room.emulator ?? local?.emulator) === "retroarch"
        && (mp.mode === "couch" || roomCore === "gpsp" || roomCore === "melondsds");
    const savesOnClose = mp.mode === "couch"
        && UNLOAD_SAVE_SYSTEMS.includes(hosted?.systemId ?? joined?.room.systemId ?? local?.systemId ?? 0);
    const streamRetroArchHost = mp.mode === "stream" && !joined && (hosted?.emulator ?? local?.emulator) === "retroarch";
    const dreamcastHost = streamRetroArchHost && (hosted?.systemId ?? local?.systemId) === DREAMCAST_SYSTEM;
    const roomTitle = hosted?.title ?? joined?.room.title ?? local?.title ?? "";
    const gateCheck = mp.checkCurrent ? mp.check : null;
    const shownCheck = gateCheck ?? mp.check;
    const session = mp.session;
    const playing = session.appid > 0;
    const roomLocked = Boolean(hosted && hosted.state !== "lobby") || Boolean(joined);
    const couchGuest = (mp.mode === "couch" || mp.mode === "stream") && joined !== null;

    function gameProblem(): { code: string; detail?: Record<string, string> } | null {
        if (mp.visibleError) {
            return { code: mp.visibleError };
        }
        if (shownCheck?.gate) {
            if (shownCheck.gate === "not_in_results" && shownCheck.detail?.dolphinSkipped
                && DOLPHIN_CONSOLES.includes(shown?.consoleName ?? "")) {
                return { code: "dolphin_flatpak_needed" };
            }
            return { code: shownCheck.gate, detail: shownCheck.detail };
        }
        return null;
    }

    const roomState = hosted ? hosted.state : joined?.status?.state ?? "lobby";
    const inLobby = roomState === "lobby";
    const runningOther = anyGameRunning() && !playing;
    const ownGameOk = local !== null && mp.checkCurrent && !gateCheck?.gate;
    const canStartNow = Boolean(hosted?.canStart) && !mp.busy && ownGameOk && !otherGameRunning() && !playing;
    const canStartShown = Boolean(hosted?.canStart) && local !== null && !shownCheck?.gate && !otherGameRunning() && !playing;
    const readyShown = Boolean(joined && inLobby && !joined.launched
        && (joined.ready || (local !== null && !shownCheck?.gate && !runningOther)));
    const readyAllowed = Boolean(joined && inLobby && !joined.launched
        && (joined.ready || (ownGameOk && !runningOther)));
    const canRejoinShown = Boolean(joined?.rejoin) && !playing && !runningOther && ownGameOk;
    const roomMode = hosted?.mode ?? joined?.room.mode;
    const dropIn = roomMode === "stream" || (roomMode === "couch" && (hosted?.emulator ?? joined?.room.emulator) === "retroarch");
    const canJoinLateShown = !playing && !runningOther && ownGameOk;

    const problem = gameProblem();
    const modeFact = problem && MODE_FACTS.includes(problem.code) ? problem : null;
    const shownProblem = problem && !modeFact ? problem : null;
    const inSession = hosted !== null || joined !== null;

    const endedCode = !inSession ? mp.closedReason
        : joined && ROOM_ENDED.includes(joined.error) ? joined.error : "";
    const missedLine = mp.missed ?? (endedCode && !mp.endedLineCleared ? { code: endedCode } : null);

    function problemLine(code: string, detail?: Record<string, string>) {
        if (mp.mode === "stream" && !joined) {
            return streamHostProblemText(language, code, detail);
        }
        return problemText(language, code, detail);
    }

    const roomWarnings = (shownCheck?.warnings ?? []).map((warning) => warningText(language, warning.code, warning.detail));
    const fixHere = fixRun !== null && fixRun.target !== "play" && (fixRun.running || fixRun.gameId === mp.gameId) ? fixRun : null;
    const installing = mp.mode === "stream" && setupRunning(stream);
    const settingUp = mp.mode === "stream" && (installing || stream.lastJob === "setup") ? stream.stage : "";
    const setupLine = SETUP_LINES[settingUp] ?? null;
    const updating = setupRunning(stream, "update");
    const updateLine = updating || stream.lastJob === "update" ? UPDATE_LINES[stream.stage] ?? null : null;
    const needsSetup = mp.mode === "stream" && shownProblem?.code === "stream_not_set_up";
    const setupPending = needsSetup && !installing;
    const problemShown = shownProblem && !(shownProblem.code === "stream_not_set_up" && !setupPending) ? shownProblem : null;
    const chartShowsGate = mp.modes === null || mp.modes.modes[mp.mode] !== undefined;
    const needsAmd = mp.mode === "stream" && !hosted && !joined
        && (mp.modes?.modes[mp.mode] ?? shownCheck)?.gate === "stream_host_needs_amd";
    const lineProblem = problemShown && problemShown.code !== "stream_host_needs_amd"
        && (mp.visibleError || !chartShowsGate) ? problemShown : null;
    const problemLines = [
        ...(missedLine ? [{ text: problemText(language, missedLine.code, missedLine.detail), color: errorRed }] : []),
        ...(setupLine && !installing ? [{ text: t(language, setupLine.key), color: setupLine.color }] : []),
        ...(joined?.streamBusy ? [{ text: problemText(language, "stream_busy"), color: warnAmber }] : []),
        ...(joined?.hostVersion ? [{ text: t(language, joined.hostVersion === "older"
            ? "The host runs an older CheevoDeck ({{version}}). Some things may not show until they update."
            : "The host runs a newer CheevoDeck ({{version}}). Update CheevoDeck to see everything.",
        { version: joined.room.pv ?? "" }), color: undefined }] : []),
        ...(needsAmd ? [{ text: problemText(language, "stream_host_needs_amd"), color: warnAmber }] : []),
        ...(lineProblem ? [{ text: problemLine(lineProblem.code, { size: stream.size || "?", ...lineProblem.detail }),
            color: warnAmber }] : []),
        ...roomWarnings.map((text) => ({ text, color: warnAmber }))
    ];
    function sixtyHzNote() {
        if (mp.mode === "couch") {
            return t(language, "Couch Play runs best when every player's screen runs at the same refresh rate. A mismatch, such as 90 Hz and 60 Hz, makes the game jitter or warp. 60 Hz is the safest choice: set it in Steam's Performance menu while the game runs.");
        }
        if (mp.mode === "stream" && joined) {
            return t(language, "Stream Play looks smoothest with your screen at 60 Hz. The stream runs at 60 fps, so a faster screen shows it unevenly. Set 60 Hz in Steam's Performance menu while you play.");
        }
        if (mp.mode === "stream") {
            return t(language, "Stream rooms run best with your screen at 60 Hz. Above that, your game looks smooth to you but jitters for your guests, because the stream runs at 60 fps and the mismatch skips frames unevenly.");
        }
        return t(language, "Multiplayer runs best with every player's screen at 60 Hz. If the game jitters, set 60 Hz in Steam's Performance menu while it runs.");
    }

    const exitHeadsUp = pingsSaves ? t(language, savesOnClose ? "unload_saves_heads_up" : "retroarch_exit_heads_up") : null;
    const warnings = [
        ...(runsPpsspp ? [t(language, "PSP multiplayer is experimental. Some games lose the connection when a match starts.")] : []),
        ...(screenHz !== null && (screenHz === 0 || screenHz > 60) ? [sixtyHzNote()] : []),
        ...(runsRmg ? [t(language, "rmg_heads_up")] : []),
        ...(mp.mode === "link" ? [t(language, "link_latency_heads_up"), t(language, "link_trade_heads_up")] : []),
        ...(mp.mode === "stream" && joined ? [] : [t(language, "safe_close_note_body")]),
        ...(exitHeadsUp ? [exitHeadsUp] : []),
        ...(dreamcastHost ? [t(language, "dreamcast_exit_heads_up")] : []),
        ...(mp.mode === "stream" && !joined
            ? [t(language, streamRetroArchHost ? "Shaders are off while you host, so the stream stays sharp." : "stream_shaders_heads_up_plain")] : [])
    ];
    const tips = [
        ...(mp.mode === "link" && systemId === SWITCH_SYSTEM
            ? [t(language, "Everyone needs the same version of the game. Open its local wireless menu to find each other.")] : []),
        ...(mp.mode === "link" && systemId === XBOX_SYSTEM
            ? [
                t(language, "CheevoDeck connects your devices for you. Just open the game's multiplayer menu and pick the mode for connected consoles. Many games call it System Link, others LAN or Network. One player hosts, the others join. If you can't find each other, try the same version of the game."),
                t(language, "How many devices can link is up to the game. Each one can have up to four players, if the game allows it.")
            ] : []),
        ...(mp.mode === "link" ? [problemText(language, "link_system")] : []),
        ...(modeFact && modeFact.code !== "link_system" ? [problemText(language, modeFact.code, modeFact.detail)] : []),
        ...(mp.mode === "couch" && local?.emulator === "dolphin"
            ? [t(language, joined
                ? "CheevoDeck joins for you. If it gets stuck, open Tools, then Start NetPlay, then Connect. The host's address is filled in."
                : "CheevoDeck opens NetPlay and starts the game for you. If it gets stuck, open Tools, then Start NetPlay, then Host. Pick the game and press Start once everyone has joined.")]
            : []),
        ...(runsRmg ? [t(language, joined ? "rmg_tip_guest" : "rmg_tip_host", { game: roomTitle })] : []),
        ...(mp.mode === "stream" && !joined ? [t(language, "stream_band_tip")] : [])
    ];

    let playLabel = "Host & Play";
    let canPlay = canStartShown;
    let pressPlay = () => {
        if (!canStartNow) {
            return;
        }
        const waiting = hosted?.seats.some((seat, index) => index > 0 && seat !== null && !seat.ready);
        if (waiting && unreadyStartWarningShown()) {
            openUnreadyStart(language, () => void actions.start());
            return;
        }
        void actions.start();
    };
    if (hosted && !inLobby) {
        canPlay = false;
    }
    else if (joined) {
        if (inLobby) {
            playLabel = joined.ready ? "Unready" : "Ready";
            canPlay = readyShown;
            pressPlay = () => {
                if (!mp.busy && readyAllowed) {
                    void actions.toggleReady();
                }
            };
        }
        else if (joined.rejoin) {
            playLabel = joined.room.watch ? "Watch" : "Join & Play";
            canPlay = canRejoinShown;
            pressPlay = () => {
                if (!mp.busy && canRejoinShown) {
                    void actions.play();
                }
            };
        }
        else if (dropIn) {
            playLabel = joined.room.watch ? "Watch" : "Join & Play";
            canPlay = roomState === "playing" && !joined.status?.start && !joined.ready && !joined.launched
                && canJoinLateShown;
            pressPlay = () => {
                if (!mp.busy && canPlay) {
                    void actions.joinLate();
                }
            };
        }
        else {
            playLabel = "Ready";
            canPlay = false;
        }
    }
    const stopShown = !canPlay && session.running;
    if (stopShown) {
        playLabel = "Stop";
    }
    const pressStop = () => void stopRunningGame(language, session.appid);
    function startWhy(): string | null {
        if (!inLobby || playing) {
            return null;
        }
        const own = mp.modes?.modes[mp.mode];
        const ownGate = own && own.state !== "ready" ? own.gate : null;
        if (hosted?.hostState) {
            const gate = ownGate ?? hosted.hostGate;
            const detail = ownGate ? own?.detail ?? {} : hosted.hostDetail;
            return hosted.hostState === "setup"
                ? t(language, "Setup is needed for this game first. Select “Needs setup” on the chart to fix it.")
                : t(language, "This game won't work on your device. {{reason}} Pick another game with Change Game.",
                    { reason: asSentence(language, reasonText(mp.mode, gate, detail)) });
        }
        if (hosted && !hosted.canStart && !hosted.seats.slice(1).some((seat) => seat?.ready)
            && (hosted.mode === "link" || (hosted.mode === "couch" && hosted.emulator !== "retroarch"))) {
            return t(language, hosted.mode === "link"
                ? "In Link Play, at least one player needs to ready up before launching."
                : "For this emulator in Couch Play, at least one player needs to ready up before launching. Only RetroArch allows people to drop in later for Couch Play.");
        }
        if (!joined || joined.ready || joined.launched) {
            return null;
        }
        if (ownGate) {
            return own?.state === "setup"
                ? t(language, "Setup is needed for this game first. Select “Needs setup” on the chart to fix it.")
                : t(language, "This game won't work on your device. {{reason}}",
                    { reason: asSentence(language, reasonText(mp.mode, ownGate, own?.detail ?? {})) });
        }
        return null;
    }
    const whyNot = canPlay ? null : startWhy();
    const startBlockedByGame = Boolean(hosted) && inLobby && !canPlay && otherGameRunning();
    function explainStart() {
        if (whyNot) {
            showMultiplayerProblem(language, hosted ? "Start" : "Ready", whyNot);
        }
        else if (startBlockedByGame) {
            anotherGameRunning(language);
        }
    }

    const readyFaded = Boolean(joined && inLobby && !joined.ready) && !readyShown;
    function explainReady() {
        const checkAgain = { label: t(language, "Check Again"), onPress: actions.recheck };
        if (joined?.launched) {
            showMultiplayerProblem(language, "Ready",
                t(language, "You're still in the last round's game. Close it to ready up."), false, checkAgain);
            return;
        }
        if (runningOther) {
            const app = mainRunningApp()?.display_name;
            showMultiplayerProblem(language, "Ready", app
                ? t(language, "You're in {{app}}. Close it to ready up.", { app })
                : t(language, "Ready disabled. Please ensure you are not in any game or application right now."),
                false, checkAgain);
            return;
        }
        const gate = shownCheck?.gate;
        if (gate && mp.modes?.modes[mp.mode]?.state === "never") {
            openModeReason(mp.mode);
            return;
        }
        if (gate) {
            showMultiplayerProblem(language, "Ready", whyNot ?? asSentence(language, reasonText(mp.mode, gate, shownCheck?.detail ?? {})),
                false, [{ label: t(language, "Fix It"), onPress: () => void openReadyFix() }, checkAgain]);
            return;
        }
        if (!mp.checkCurrent || !mp.check?.ok) {
            showMultiplayerProblem(language, "Ready", t(language, "Your device is still checking if it can play this game. Wait a moment, then select Check Again."), false, checkAgain);
            return;
        }
        showMultiplayerProblem(language, "Ready", [
            {
                node: (
                    <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4, marginBottom: "1.4em" }}>
                        {t(language, "Ready disabled. Please ensure you are not in any game or application right now.")}
                    </div>
                )
            },
            t(language, "Another game or app is open."),
            t(language, "Streaming tools are still finishing setup."),
            t(language, "Your device is still checking if it can play this game.")
        ], false, checkAgain);
    }

    async function openReadyFix() {
        const entry = mp.modes?.modes[mp.mode];
        if ((fixRun?.running && fixRun.target !== "play") || (entry?.gate && entry.state !== "ready")) {
            openModeReason(mp.mode);
            return;
        }
        const answer = await actions.fixFor(mp.mode, mp.gameId ?? 0);
        if (answer) {
            showFixIt(language, { ...fixRequest(mp.mode), answer });
        }
    }

    const readyOffLine = readyFaded && joined
        ? `ready off room=${joined.room.room} local=${local ? 1 : 0} gate=${shownCheck?.gate ?? "-"}`
            + ` current=${mp.checkCurrent ? 1 : 0} known=${mp.checkKnown ? 1 : 0} key=${mp.mode}|${mp.gameId ?? 0}`
            + ` runningApp=${runningAppId()} "${mainRunningApp()?.display_name ?? ""}" anyRunning=${anyGameRunning() ? 1 : 0}`
            + ` session=${session.appid} launched=${joined.launched ? 1 : 0} reason=${joined.reason || "-"}`
        : "";
    const readyBackLine = joined ? `ready ${joined.ready ? "pressed" : "shown"} again room=${joined.room.room}` : "";

    const playFixable = !canPlay && inLobby && inSession && Boolean(shownCheck?.gate);
    const hostGated = !hosted && Boolean((mp.modes?.modes[mp.mode] ?? shownCheck)?.gate);
    const noGamesWhy = !mp.scanned ? "scan" : mp.games?.length === 0 ? "empty" : null;
    const pickExplains = noGamesWhy !== null;
    const hostExplains = !hosted && mp.gameId === null && noGamesWhy !== null;
    function explainNoGames() {
        const action = {
            label: t(language, "Run Cheevo Check Scan"),
            onPress: () => requestRoute({ kind: "cheevoCheck" })
        };
        if (noGamesWhy === "empty") {
            showMultiplayerProblem(language, "No Games Found",
                t(language, "Your Cheevo Check scan didn't find any RetroAchievements games on this device. Make sure it's scanning the folder your ROMs are in, then run it again."),
                false, action);
        }
        else {
            showMultiplayerProblem(language, "Cheevo Check Scan Required",
                t(language, "Play Together needs to know what games you have in your library. Run a scan of your entire library first."), false, action);
        }
    }
    const playGreen = playLabel !== "Unready";
    const playBackground = !playGreen || playFocused || stopShown ? undefined : canPlay ? steamPlayGreen : steamPlayGrey;
    const playColor = !playGreen || playFocused || stopShown ? undefined : canPlay ? "#ffffff" : steamPlayGreyText;
    const yStarts = canStartShown && !state.mouseKeyboardMode;
    const xReadies = readyShown && !state.mouseKeyboardMode;
    const yExplains = Boolean(hosted) && !yStarts && (Boolean(whyNot) || startBlockedByGame) && !state.mouseKeyboardMode;
    const xExplains = readyFaded && !state.mouseKeyboardMode;
    const yFixes = Boolean(hosted) && !yStarts && playFixable && !state.mouseKeyboardMode;
    const openOwnFix = () => openModeReason(mp.mode);
    const slotStyle = { display: "flex", width: "100%", marginTop: "8px" };
    const slotButtonStyle = { width: "100%", minWidth: 0 };
    const showMapper = inSession && Boolean(local?.dolphinMappings);

    const nonRa = isNonRaGame(mp.gameId);
    const listed = mp.games?.find((game) => game.gameId === mp.gameId);
    const roomSays = nonRa ? (hosted?.title ?? joined?.room.title) || null : null;
    const checkedTitle = nonRa && local?.gameId !== mp.gameId ? null : local?.title;
    const title = shown?.title ?? (nonRa ? listed?.title : null) ?? checkedTitle ?? listed?.title ?? roomSays;
    const consoleName = shown?.consoleName ?? (nonRa ? listed?.system ?? joined?.system : null) ?? null;
    const artKnown = nonRa && (Boolean(shown) || mp.games !== null);
    const expectedArt = {
        icon: !artKnown || Boolean(shown?.imageIcon || listed?.imageIcon),
        ingame: !artKnown || Boolean(shown?.imageIngame)
    };

    const hostHardcore = nonRa || runs3ds ? "" : t(language, joined?.status?.hardcore ? "Host: Hardcore on" : "Host: Hardcore off");
    const hostShares = joined?.room.share && joined.room.emulator === "retroarch" ? t(language, "Controls shared") : "";
    const hostLine = [hostHardcore, hostShares].filter(Boolean).join(" · ");

    function seatGame(sent: string): string {
        const ofRoom = joined === null || joined.room.gameId === mp.gameId;
        const same = sent !== "" && (sent === joined?.local?.title || (ofRoom && sent === roomTitle));
        return nonRa && same && title !== null ? title : sent;
    }

    const settingsOffered = Boolean(listed)
        && !hosted && !joined && !playing && !anyGameRunning();
    const askingSettings = useRef(false);
    async function openGameSettings() {
        if (!settingsOffered || mp.gameId === null || title === null || askingSettings.current) {
            return;
        }
        const gameId = mp.gameId;
        askingSettings.current = true;
        try {
            const info = await multiplayerPlayInfo(gameId, null, "", payloadGameId);
            const launchId = info.launchGameId ?? gameId;
            if (info.launchable || info.versions?.anyLaunchable || isNonRaGame(launchId)) {
                showPerGameSettings({ language, gameId: launchId, title, info });
            }
            else {
                await openFixIt(language, { target: "play", gameId: launchId, title });
            }
        }
        catch (e) {
            logError("play together: couldn't ask about the game before opening its settings", e);
        }
        finally {
            askingSettings.current = false;
        }
    }

    function collectGame(evt: { detail?: { button?: number } }) {
        if (evt.detail?.button !== BUTTON_TRIGGER_LEFT || mp.gameId === null || title === null) {
            return;
        }
        showAddToCollection({
            language,
            showIcons: state.showIcons,
            game: {
                gameId: mp.gameId,
                title,
                imageIcon: shown?.imageIcon ?? listed?.imageIcon ?? "",
                consoleName: consoleName ?? listed?.system ?? "",
                maxPossible: shown?.numAchievements ?? 0
            }
        });
    }

    function pressBack() {
        void page.onBack();
    }

    function pressUpdateStreaming() {
        if (hosted && hosted.mode === "stream") {
            showMultiplayerProblem(language, "Update Streaming Tools", t(language, "Close your Stream Play room before updating."));
            return;
        }
        if (!updating) {
            void updateStreaming();
        }
    }

    function giveOption(index: number): "give" | "take" | null {
        if (hosted === null || !hosted.swapLive || index === 0) {
            return null;
        }
        if (hosted.give === index) {
            return "take";
        }
        const st = hosted.seats[index]?.st;
        return hosted.mode === "stream" && hosted.state === "playing" && (st === "streaming" || st === "relay") ? "give" : null;
    }

    function openSeat(index: number, name: string, game: string, ulid: string, pic: string, land?: "message") {
        const data = friends.state.data;
        const friend = data?.friends.find((row) => row.ulid === ulid);
        const avatars = friends.state.avatars;
        openSeatCard(language, {
            index,
            name,
            game,
            ulid: ulid === data?.me ? "" : ulid,
            avatar: pic ? friends.state.avatars[pic] : undefined,
            relation: friend ? "friend"
                : data?.requests.some((request) => request.ulid === ulid && request.way === "in" && request.accepted) ? "accepted"
                    : data?.requests.some((request) => request.ulid === ulid && request.way === "in") ? "incoming"
                        : data?.requests.some((request) => request.ulid === ulid) ? "outgoing" : "none",
            canDrop: hosted !== null && index > 0,
            give: giveOption(index),
            friendsOn: Boolean(data?.on),
            voice: voice.on,
            land,
            openMessages: friend
                ? () => openMessageCenter(language, {
                    friend,
                    avatars,
                    selfPic: data?.selfPic ?? "",
                    back: () => openSeat(index, name, game, ulid, pic, "message")
                })
                : null
        });
    }

    function pickerRows(games: MultiplayerGuestGame[]): CheevoCheckBrowseRow[] {
        return games.map((game) => ({
            key: `${game.systemId}:${game.gameId}`,
            system: game.system,
            systemId: game.systemId,
            title: game.title,
            detail: "",
            note: "",
            gameId: game.gameId,
            imageIcon: game.imageIcon,
            searchTitle: "",
            tags: game.tags
        }));
    }

    function openGamePicker(pick: (gameId: number) => void) {
        showManagedModal((close) => (
            <CheevoCheckGamesModal
                language={language}
                showIcons={state.showIcons}
                kind="supported"
                recentGames
                rows={pickerRows(mp.games ?? [])}
                onPick={(gameId) => {
                    pick(gameId);
                    close();
                }}
                onWebSearch={(search) => {
                    close();
                    void openExternalUrl(raLookupSearchUrl(search));
                }}
                close={close}
            />
        ));
    }

    function openVotePicker(onDone: (gameIds: number[]) => void) {
        showManagedModal((close) => (
            <CheevoCheckGamesModal
                language={language}
                showIcons={state.showIcons}
                kind="supported"
                recentGames
                rows={pickerRows(mp.games ?? [])}
                onPick={() => undefined}
                onWebSearch={(search) => {
                    close();
                    void openExternalUrl(raLookupSearchUrl(search));
                }}
                close={close}
                multi={{
                    max: 4,
                    onFull: (row) => showMultiplayerProblem(language, row.title, roomGameWhy(language, "vote_four")),
                    onDone
                }}
            />
        ));
    }

    function reasonText(forMode: MultiplayerMode, gate: string, detail: Record<string, string>) {
        if (gate === "not_in_results" && detail.dolphinSkipped && DOLPHIN_CONSOLES.includes(shown?.consoleName ?? "")) {
            return problemText(language, "dolphin_flatpak_needed");
        }
        return gateText(language, forMode, gate, { size: stream.size || "?", ...detail }, Boolean(joined));
    }

    function fixRequest(forMode: MultiplayerMode, more: Record<string, string> = {}): FixItRequest {
        const entry = mp.modes?.modes[forMode];
        const forGame = fixRun?.running ? fixRun.gameId : mp.gameId ?? 0;
        const plan = entry?.plan ?? { outcome: "blocked", stages: [], steps: [], blocker: null };
        const blocker = plan.blocker && plan.blocker.gate === entry?.gate
            ? { ...plan.blocker, detail: { ...plan.blocker.detail, ...more } }
            : plan.blocker;
        return {
            target: forMode,
            gameId: forGame,
            title: fixRun?.running ? fixRun.title : title ?? String(forGame),
            answer: {
                state: entry?.state ?? "setup",
                gate: entry?.gate ?? null,
                detail: { ...entry?.detail ?? {}, ...more },
                plan: { ...plan, blocker }
            },
            tools: mp.modes?.tools ?? null,
            explain: (gate, detail) => reasonText(forMode, gate, detail),
            refresh: () => actions.fixFor(forMode, forGame),
            forget: () => forgetGameFile(forGame)
        };
    }

    function openModeReason(forMode: MultiplayerMode) {
        if (fixRun?.running && fixRun.target !== "play") {
            showFixIt(language, fixRequest(fixRun.target));
            return;
        }
        const entry = mp.modes?.modes[forMode];
        if (!mp.modes || !entry?.gate || entry.state === "ready") {
            return;
        }
        const version = entry.gate === "rom_mismatch" && !entry.detail?.versionName ? entry.detail?.version : "";
        const roomGame = joined?.room.gameId ?? mp.gameId;
        if (version && roomGame !== null) {
            nameVersion(roomGame, version)
                .catch((e) => {
                    logError("versions: couldn't name the host's version", e);
                    return "";
                })
                .then((name) => showFixIt(language, fixRequest(forMode, name ? { versionName: name } : {})));
            return;
        }
        showFixIt(language, fixRequest(forMode));
    }

    async function openGuestGames() {
        let games: MultiplayerGuestGame[] = [];
        try {
            games = (await multiplayerGuestGames()).games ?? [];
        }
        catch (e) {
            logError("multiplayerGuestGames", e);
        }
        showManagedModal((close) => (
            <CheevoCheckGamesModal
                language={language}
                showIcons={state.showIcons}
                kind="supported"
                recentGames
                rows={pickerRows(games)}
                onPick={(gameId) => {
                    actions.changeGame(gameId);
                    close();
                }}
                onWebSearch={(search) => {
                    close();
                    void openExternalUrl(raLookupSearchUrl(search));
                }}
                close={close}
            />
        ));
    }

    function openLinkGames() {
        const titles = (mp.games ?? [])
            .filter((game) => game.systemId === GBA_SYSTEM && game.canLink)
            .map((game) => game.title);
        const text = titles.length > 0
            ? titles.join("\n")
            : t(language, "None of your Game Boy Advance games can link in gpSP.");
        showManagedModal((close) => (
            <TextViewerModal
                language={language}
                mouseKeyboardMode={state.mouseKeyboardMode}
                title={t(language, "Games that can link")}
                text={text}
                close={close}
            />
        ));
    }

    function openCores() {
        if (mp.gameId === null) {
            return;
        }
        openCorePicker({ language, gameId: mp.gameId, onPick: actions.chooseCouchPick });
    }

    function openRunsWith() {
        if (mp.gameId === null) {
            return;
        }
        showPlayWith({ language, gameId: mp.gameId, purpose: "set" });
    }

    function describe(code: string, detail?: Record<string, string>) {
        return problemText(language, code, detail);
    }

    const askingVersion = useRef(false);
    async function withChosenVersion(gameId: number, go: () => void, windowFollows = false) {
        const known = cachedPlayInfo(gameId, payloadGameId);
        if (known && (known.versions?.count ?? 0) < 2) {
            go();
            return;
        }
        if (askingVersion.current) {
            return;
        }
        askingVersion.current = true;
        try {
            const info = await multiplayerPlayInfo(gameId, null, "", payloadGameId);
            if (await chooseVersion(language, gameId, info, !windowFollows) === null) {
                return;
            }
        }
        catch (e) {
            logError("versions: couldn't ask about the game's versions", e);
        }
        finally {
            askingVersion.current = false;
        }
        go();
    }

    function openHost() {
        if (mp.gameId === null) {
            return;
        }
        void withChosenVersion(mp.gameId, hostRoom, true);
    }

    function hostRoom() {
        if (mp.gameId === null) {
            return;
        }
        const request = {
            mode: mp.mode,
            gameId: mp.gameId,
            hardcore: mp.hardcore,
            core: "",
            share: mp.shareControls,
            watch: mp.watchOnly,
            checkFrames: mp.checkFrames
        };
        const place = {
            online: mp.lobby,
            lanOnly: Boolean(mp.check?.lanOnly),
            noInternet: hotspotWithoutInternet(hotspot)
        };
        if (mp.mode === "stream" && !streamScreenWarningOff()) {
            openStreamScreenWarning(language, () => openHostRoom(language, request, place, describe));
            return;
        }
        openHostRoom(language, request, place, describe);
    }

    const buttonStyle = regularButtonSpacingStyle(state.buttonSpacing);
    const coreLabel = local
        ? local.picked && !joined
            ? t(language, "Runs with: {{core}} (your pick)", { core: local.coreName })
            : local.recommended && !joined
            ? t(language, "Runs with: {{core}} (recommended)", { core: local.coreName })
            : local.core === local.shortcutCore
            ? t(language, "Runs with: {{core}} (from your shortcut)", { core: local.coreName })
            : joined
                ? t(language, "Runs with: {{core}} (matches the host)", { core: local.coreName })
                : t(language, "Runs with: {{core}}", { core: local.coreName })
        : "";
    const showCores = !joined && (mp.mode === "link"
        ? local?.emulator === "retroarch" && local.core === "gpsp"
        : mp.mode === "couch" && ((local?.emulator === "retroarch" && choices.length > 0)
            || local?.emulator === "dolphin" || local?.emulator === "rmg"));
    const showRunsWith = Boolean(mp.mode === "stream" && !joined && local?.coreName);
    const linkMissing = !joined && mp.mode === "link" && local === null ? LINK_INSTALLS[shownCheck?.gate ?? ""] : undefined;

    const scopeKey = joined ? "multiplayer:room" : `multiplayer:${mp.mode}`;

    const linkInstallRow = linkMissing && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:linkcore"
                focusFallback={perGameFallback("multiplayer:linkcore", Boolean(joined))}
                onClick={() => void linkInstalls.install(linkMissing.core)}
            >
                <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
                    <span>{t(language, "Core: {{core}}", { core: linkMissing.name })}</span>
                    <CoreInstallLine language={language} state={linkInstalls.states[linkMissing.core]} fontSize={textSize(12)} />
                </div>
            </FocusableItem>
        </PanelSectionRow>
    );

    const coreRows = showCores && (
        <>
            {mp.mode !== "link" && (
                <PanelSectionRow>
                    <FocusableItem
                        bottomSeparator="none"
                        outerStyle={buttonStyle}
                        focusKey="multiplayer:core"
                        focusFallback={perGameFallback("multiplayer:core", Boolean(joined))}
                        disabled={roomLocked}
                        onClick={openCores}
                        help={roomLocked ? t(language, "Close the game to change it") : undefined}
                    >
                        {coreLabel}
                    </FocusableItem>
                </PanelSectionRow>
            )}
            {mp.mode === "link" && local?.core === "gpsp" && (
                <PanelSectionRow>
                    <FocusableItem
                        bottomSeparator="none"
                        outerStyle={buttonStyle}
                        focusKey="multiplayer:linkgames"
                        focusFallback={perGameFallback("multiplayer:linkgames", Boolean(joined))}
                        onClick={openLinkGames}
                    >
                        {t(language, "Games that can link")}
                    </FocusableItem>
                </PanelSectionRow>
            )}
        </>
    );

    const playRows = (
        <>
            <ReadyOffLog line={readyOffLine} back={readyBackLine} />
            <PanelSectionRow>
                {inSession ? (
                    <Focusable key="multiplayer:play" flow-children="row" style={{ ...slotStyle, gap: "2px" }}>
                        <FocusTarget
                            focusKey="multiplayer:play"
                            focusFallback={[`multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                            style={{ display: "flex", flex: 1, minWidth: 0 }}
                        >
                            <DialogButton
                                focusable={canPlay || stopShown || readyFaded || playFixable || Boolean(whyNot) || startBlockedByGame}
                                disabled={!canPlay && !stopShown && !readyFaded && !playFixable && !whyNot && !startBlockedByGame}
                                onClick={canPlay ? pressPlay : stopShown ? pressStop : readyFaded ? explainReady : playFixable ? () => openModeReason(mp.mode) : explainStart}
                                onGamepadFocus={() => setPlayFocused(true)}
                                onGamepadBlur={() => setPlayFocused(false)}
                                style={{
                                    ...slotButtonStyle,
                                    fontWeight: 800,
                                    background: playBackground,
                                    color: playColor,
                                    opacity: canPlay || playGreen ? 1 : 0.45
                                }}
                            >
                                {t(language, playLabel)}
                            </DialogButton>
                        </FocusTarget>
                        {showMapper && (
                            <FocusTarget
                                focusKey="multiplayer:dolphinmapper:open"
                                focusFallback={["multiplayer:play", "multiplayer:pickgame", `multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                                style={{ display: "flex", flex: "0 0 40px" }}
                            >
                                <DialogButton
                                    onClick={page.onOpenDolphinMapper}
                                    onGamepadFocus={() => setMapperFocused(true)}
                                    onGamepadBlur={() => setMapperFocused(false)}
                                    style={{ width: "100%", minWidth: 0, padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}
                                >
                                    <FaGamepad />
                                </DialogButton>
                            </FocusTarget>
                        )}
                    </Focusable>
                ) : (
                    <FocusTarget
                        key="multiplayer:pickgame"
                        focusKey="multiplayer:pickgame"
                        focusFallback={[`multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                        style={slotStyle}
                    >
                        <DialogButton
                            disabled={!pickExplains && (!mp.games || mp.games.length === 0)}
                            onClick={pickExplains
                                ? explainNoGames
                                : () => openGamePicker(actions.pickGame)}
                            onGamepadFocus={() => setPickFocused(true)}
                            onGamepadBlur={() => setPickFocused(false)}
                            style={slotButtonStyle}
                        >
                            <span style={{ opacity: pickExplains && !pickFocused ? 0.45 : 1 }}>{t(language, "Pick Another Game")}</span>
                        </DialogButton>
                    </FocusTarget>
                )}
            </PanelSectionRow>
            {showMapper && mapperFocused && (
                <PanelSectionRow>
                    <div style={bodyTextStyle()}>
                        {t(language, "Opens the Dolphin Mapper. This game's own Dolphin Mapping, if set, is used at launch instead.")}
                    </div>
                </PanelSectionRow>
            )}
        </>
    );


    const hardcoreLocked = (mp.mode === "couch" || mp.mode === "stream") && roomLocked;
    const runsWithRow = showRunsWith && local && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:runswith"
                focusFallback={perGameFallback("multiplayer:runswith", Boolean(joined))}
                disabled={roomLocked}
                onClick={openRunsWith}
                help={roomLocked ? t(language, "Close the game to change it") : undefined}
            >
                {local.picked
                    ? t(language, "Runs with: {{core}} (your pick)", { core: local.coreName })
                    : local.fallback
                        ? t(language, "Runs with: {{core}} (recommended)", { core: local.coreName })
                        : t(language, "Runs with: {{core}} (from your shortcut)", { core: local.coreName })}
            </FocusableItem>
        </PanelSectionRow>
    );
    const bitrateRow = mp.mode === "stream" && !joined && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:streambitrate"
                focusFallback={perGameFallback("multiplayer:streambitrate", Boolean(joined))}
                disabled={roomLocked}
                onClick={() => openStreamBitrate({ language, chosen: mp.streamBitrate, fourK: Boolean(hosted?.uhd), onPick: actions.setStreamBitrate })}
                help={t(language, roomLocked ? "Close the game to change it"
                    : "The most each guest's stream can use for this game. Auto picks the best quality for each guest's connection and screen. Simple games need far less, so a lower setting leaves room for more guests. Guests online may get less if your connection can't carry it.")}
            >
                {t(language, "Stream Bitrate: {{rate}}", { rate: bitrateLabel(language, mp.streamBitrate) })}
            </FocusableItem>
        </PanelSectionRow>
    );
    const hardcoreRow = (mp.mode === "link" || !couchGuest) && (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Hardcore")}
            value={mp.hardcore}
            disabled={hardcoreLocked}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:hardcore"
            focusFallback={[...[...PER_GAME_KEYS].reverse(), joined ? "multiplayer:leave" : "multiplayer:host"]}
            onChange={actions.setHardcore}
            help={t(language, hardcoreLocked ? "Close the game to change it" : "help_multiplayer_hardcore")}
        />
    );

    const shareRow = (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Share Controls")}
            value={mp.shareControls}
            disabled={roomLocked || mp.watchOnly}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:share"
            focusFallback={perGameFallback("multiplayer:toggle:share", Boolean(joined))}
            onChange={actions.setShare}
            help={t(language, roomLocked ? "Close the game to change it"
                : mp.watchOnly ? "Watch Only is on, so nobody else controls the game" : "help_multiplayer_share")}
        />
    );

    const watchRow = (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Watch Only")}
            value={mp.watchOnly}
            disabled={roomLocked}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:watch"
            focusFallback={perGameFallback("multiplayer:toggle:watch", Boolean(joined))}
            onChange={actions.setWatch}
            help={t(language, roomLocked ? "Close the game to change it" : "help_multiplayer_watch")}
        />
    );

    const syncOffRow = (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Disable Sync Check")}
            value={mp.checkFrames === 0}
            disabled={roomLocked}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:synccheck"
            focusFallback={perGameFallback("multiplayer:toggle:synccheck", Boolean(joined))}
            onChange={(next) => actions.setSyncCheck(next ? 0 : 600)}
            help={t(language, roomLocked ? "Close the game to change it"
                : "Fixes audio stutter for some games, but risks desync between players if core versions or settings differ.")}
        />
    );

    const syncFrequencyRow = (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:synccheck"
                focusFallback={perGameFallback("multiplayer:synccheck", Boolean(joined))}
                disabled={roomLocked || mp.checkFrames === 0}
                onClick={() => actions.setSyncCheck(
                    SYNC_FREQUENCIES[(SYNC_FREQUENCIES.indexOf(mp.checkFrames) + 1) % SYNC_FREQUENCIES.length])}
                help={t(language, roomLocked ? "Close the game to change it"
                    : "How often RetroArch checks that players are in sync. If turning the check off causes desyncs, keep it on and make it less frequent: the audio stutter happens less often.")}
            >
                <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                    <span style={{ flex: 1, minWidth: 0 }}>{t(language, "Sync Check Frequency")}</span>
                    <span style={{ flexShrink: 0 }}>{syncFrequencyLabel(language, mp.checkFrames)}</span>
                </div>
            </FocusableItem>
        </PanelSectionRow>
    );

    const adapters = hosted?.adapters ?? [];
    const adapterCycle: MultiplayerAdapter[] = ["auto", ...adapters, "off"];
    const genesisTap = adapters.includes("team");
    const adapterKey = !hosted ? ""
        : hosted.adapter === "auto" ? `auto:${hosted.adapterAuto || (genesisTap ? "off:adapter" : "off")}`
        : hosted.adapter === "off" ? (genesisTap ? "off:adapter" : "off:multitap")
        : hosted.adapter;
    const adapterHelp = genesisTap ? "help_multiplayer_adapter"
        : adapters.length > 0 ? "help_multiplayer_multitap" : "help_multiplayer_multitap_on";
    const adapterRow = hosted && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:adapter"
                focusFallback={perGameFallback("multiplayer:adapter", Boolean(joined))}
                disabled={roomLocked}
                onClick={() => actions.setAdapter(adapterCycle[(adapterCycle.indexOf(hosted.adapter) + 1) % adapterCycle.length])}
                help={t(language, roomLocked ? "Close the game to change it" : adapterHelp)}
            >
                {t(language, ADAPTER_LABELS[adapterKey] ?? ADAPTER_LABELS["auto:4way"])}
            </FocusableItem>
        </PanelSectionRow>
    );

    const voiceRow = hosted && (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Voice Chat")}
            value={hosted.voice}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:voice"
            focusFallback={["multiplayer:toggle:hardcore", "multiplayer:adapter", "multiplayer:synccheck", "multiplayer:toggle:synccheck", "multiplayer:toggle:watch", "multiplayer:toggle:share", "multiplayer:host"]}
            onChange={actions.setVoice}
        />
    );
    const swapRow = hosted && hosted.mode === "stream" && (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Enable swapping your controls with a guest")}
            value={hosted.swap}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:swap"
            focusFallback={["multiplayer:toggle:voice", "multiplayer:toggle:hardcore", "multiplayer:adapter", "multiplayer:synccheck", "multiplayer:toggle:synccheck", "multiplayer:toggle:watch", "multiplayer:toggle:share", "multiplayer:host"]}
            onChange={actions.setSwap}
            help={t(language, "Allows you to select a guest from the table and swap your controls mid-game, giving them control of your character in a one player game or swapping characters in multiplayer games.")}
        />
    );

    async function changeBroadcast(next: boolean) {
        if (next && !await friendsServiceOn()) {
            confirmFriendsService(language, () => actions.setBroadcast(true));
            return;
        }
        actions.setBroadcast(next);
    }
    const broadcastRow = hosted && hosted.where === "online" && !hosted.private && (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "Activity Broadcast")}
            value={hosted.broadcast}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:broadcast"
            focusFallback={["multiplayer:toggle:swap", "multiplayer:toggle:voice", "multiplayer:toggle:chattoasts", "multiplayer:lockroom", "multiplayer:host"]}
            onChange={(next: boolean) => void changeBroadcast(next)}
            help={t(language, "Notifies subscribers when the room opens and each time you switch games.")}
        />
    );

    const sosBlocked = Boolean(hosted && (hosted.locked || !hosted.seats.some((seat) => seat === null)));
    const headerFocus = state.showIcons && mp.gameId !== null && !sosShown ? {
        key: "multiplayer:game",
        fallback: ["multiplayer:play", "multiplayer:back"],
        hints: [
            ...(settingsOffered ? [{ button: "a" as const, label: t(language, "game_card_settings") }] : []),
            { button: "l2" as const, label: t(language, "Add to Collection") }
        ],
        onActivate: () => void openGameSettings(),
        onButtonDown: collectGame
    } : undefined;
    if (!sosShown && sosFocused) {
        setSosFocused(false);
    }
    async function requestHelp() {
        if (sosAsked || sosBlocked) {
            return;
        }
        const serviceOn = await friendsServiceOn();
        const entryId = topEntryId();
        const landOnPlay = () => overrideRecord(entryId, { focusKey: "multiplayer:play", fallbacks: ["multiplayer:back"] });
        confirmRequestHelp(language, () => {
            if (serviceOn) {
                landOnPlay();
                void actions.sendSos();
                return;
            }
            confirmFriendsService(language, () => {
                landOnPlay();
                saveMpFriendsEnabled(true)
                    .then(() => multiplayerSendSos())
                    .catch((e) => logError("multiplayerSendSos", e));
            });
        });
    }
    const sosCaptionSize = textSize(11);
    const sosSide = bannerSize(40);
    const sosFits = sosRoom !== null && sosRoom >= sosSide + 8 && sosWord <= sosRoom + 2 * textSize(8);
    const sosColumn = Math.min(sosCaptionSize * 5.5, sosRoom ?? 0);
    const sosSquare = sosShown && (
        <div ref={setSosBox} style={{ flex: 1, minWidth: 0, alignSelf: "stretch", position: "relative", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div
                ref={sosMeasureRef}
                lang={language}
                aria-hidden
                style={{ position: "absolute", top: 0, left: 0, width: "min-content", visibility: "hidden", pointerEvents: "none", wordBreak: "auto-phrase", fontSize: `${sosCaptionSize}px`, lineHeight: 1.2 } as CSSProperties}
            >
                <div>{t(language, "Help")}</div>
            </div>
            {sosFits && !sosAsked && (
                <>
                    <FocusTarget
                        focusKey="multiplayer:sos"
                        focusFallback={["multiplayer:play", "multiplayer:back"]}
                        style={{ display: "flex", width: `${sosSide}px`, height: `${sosSide}px`, flexShrink: 0 }}
                    >
                        <DialogButton
                            onClick={() => void requestHelp()}
                            onGamepadFocus={() => setSosFocused(true)}
                            onGamepadBlur={() => setSosFocused(false)}
                            style={{ width: "100%", minWidth: 0, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", opacity: sosBlocked ? 0.45 : 1 }}
                        >
                            <FaLifeRing size={bannerSize(16)} />
                        </DialogButton>
                    </FocusTarget>
                    <div
                        lang={language}
                        style={{
                            position: "absolute",
                            top: `calc(50% + ${sosSide / 2 + 2}px)`,
                            left: "50%",
                            transform: "translateX(-50%)",
                            width: "max-content",
                            maxWidth: `${sosColumn}px`,
                            textAlign: "center",
                            textWrap: "balance",
                            wordBreak: "auto-phrase",
                            fontSize: `${sosCaptionSize}px`,
                            lineHeight: 1.2,
                            opacity: 0.85,
                            visibility: sosFocused ? "visible" : "hidden"
                        } as CSSProperties}
                    >
                        {t(language, "Help")}
                    </div>
                </>
            )}
        </div>
    );
    const sosButton = sosShown && sosRoom !== null && !sosFits && !sosAsked && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:sos"
                focusFallback={["multiplayer:play", "multiplayer:back"]}
                onClick={() => void requestHelp()}
            >
                <span style={{ opacity: sosBlocked ? 0.45 : 1 }}>{t(language, "Request Help")}</span>
            </FocusableItem>
        </PanelSectionRow>
    );

    const roomButton = joined ? (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:leave"
                focusFallback={["multiplayer:host", "multiplayer:back"]}
                onClick={actions.leave}
            >
                {t(language, "Leave Room")}
            </FocusableItem>
        </PanelSectionRow>
    ) : (
        <>
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:host"
                    focusFallback={[`multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                    disabled={!hosted && !hostExplains && (mp.gameId === null || !shownCheck || (Boolean(mp.visibleError) && mp.visibleError !== "cap_reached"))}
                    onGamepadFocus={() => setHostFocused(true)}
                    onGamepadBlur={() => setHostFocused(false)}
                    onClick={() => {
                        if (mp.busy) {
                            return;
                        }
                        if (hosted) {
                            void actions.closeRoom();
                        }
                        else if (hostExplains) {
                            explainNoGames();
                        }
                        else if (hostGated) {
                            openModeReason(mp.mode);
                        }
                        else if (gateCheck) {
                            openHost();
                        }
                    }}
                >
                    <span style={{ opacity: (hostGated || hostExplains) && !hostFocused ? 0.45 : 1 }}>
                        {t(language, hosted ? "Close Room" : "Host a Room")}
                    </span>
                </FocusableItem>
            </PanelSectionRow>
            {!hosted && (
                <PanelSectionRow>
                    <FocusableItem
                        bottomSeparator="none"
                        outerStyle={buttonStyle}
                        focusKey="multiplayer:find"
                        focusFallback={["multiplayer:host", `multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                        onClick={() => {
                            if (!mp.busy) {
                                openRooms(language, mp.hardcore, mp.installedCores, describe);
                            }
                        }}
                    >
                        {t(language, "Find a Room")}
                    </FocusableItem>
                </PanelSectionRow>
            )}
        </>
    );

    const ownSeat = hosted ? 0 : joined?.seat ?? -1;
    const tableVoice: RoomTableVoice | undefined = voice.on
        ? { own: ownSeat, mine: voice.mine, available: voice.available, speaking: voice.speaking, seats: voice.seats }
        : undefined;

    const roomHints = (
        <div style={{ opacity: (hosted ? canStartShown : readyShown) ? 1 : 0.45 }}>
            <ButtonHints
                style={getCurrentControllerGlyphStyle()}
                hints={hosted
                    ? [{ button: "y", label: t(language, "Start") }]
                    : [{ button: "x", label: t(language, joined?.ready ? "Unready" : "Ready") }]}
            />
        </div>
    );
    const voiceKey = pushToTalk.working ? pushToTalk.pttButton : pushToTalk.muteButton;
    const bigRoom = (hosted ? hosted.seats.length : joined?.room.max ?? 0) > 4;
    const seatHint = !bigRoom && seatAction.label;
    const voiceGlyphs = voiceKey ? shortcutButtonGlyphs(voiceKey as ShortcutButton) : [];
    const voiceLabels = !voice.on || !voiceKey ? []
        : pushToTalk.working ? ["PTT"] : ["Mute", "Unmute"];
    const voiceLabel = voiceLabels.length === 0 ? "" : pushToTalk.working ? "PTT" : voice.mine === "off" ? "Unmute" : "Mute";
    const sharedHint = !bigRoom && seatAction.own && Boolean(voiceLabel) && !pushToTalk.working;
    const voiceForms: ButtonHint[] = voiceLabels.map((label) => ({ button: voiceGlyphs, label: t(language, label) }));
    const voiceShown = voiceLabel && !sharedHint ? voiceLabels.indexOf(voiceLabel) : -1;
    const voiceOver: ButtonHint | undefined = sharedHint
        ? { button: voiceGlyphs, or: ["a"], label: t(language, voiceLabel) }
        : undefined;
    const seatForms: ButtonHint[] = ["Options", "Mute", "Unmute"].map((label) => ({ button: "a", label: t(language, label) }));
    const seatShown = seatHint && !sharedHint ? seatForms.findIndex((form) => form.label === seatHint) : -1;
    const hintsRow = !state.mouseKeyboardMode && (hosted || joined) && (
        <PanelSectionRow>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "16px" }}>
                {roomHints}
                {voiceForms.length > 0 && <HintSlot forms={voiceForms} shown={voiceShown} over={voiceOver} />}
                {!bigRoom && <HintSlot forms={seatForms} shown={seatShown} />}
            </div>
        </PanelSectionRow>
    );
    const voiceLine = voice.on && !voice.available && (
        <PanelSectionRow>
            <div style={{ ...bodyTextStyle(), color: warnAmber, opacity: 1 }}>
                {t(language, "Voice needs the lobby server's relay, which isn't answering")}
            </div>
        </PanelSectionRow>
    );

    const chat = hosted?.chat ?? joined?.chat ?? [];
    const exitKey = hosted ? "multiplayer:host" : "multiplayer:leave";
    const chatRows = (hosted || joined) && (
        <>
            <BottomFocusAnchor
                focusKey="multiplayer:chat:anchor"
                focusFallback={["multiplayer:say", exitKey, "multiplayer:back"]}
                headroomPx={0}
            />
            <SectionTitle label={t(language, "Chat")} />
            <PanelSectionRow>
                <RoomChatBox language={language} chat={chat} />
            </PanelSectionRow>
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:say"
                    focusFallback={["multiplayer:chathistory", exitKey, "multiplayer:back"]}
                    onClick={() => openChatSay(language)}
                >
                    {t(language, "Say Something")}
                </FocusableItem>
            </PanelSectionRow>
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:chathistory"
                    focusFallback={["multiplayer:say", exitKey, "multiplayer:back"]}
                    disabled={chat.length === 0}
                    onClick={() => {
                        showManagedModal((close) => (
                            <TextViewerModal
                                language={language}
                                mouseKeyboardMode={state.mouseKeyboardMode}
                                title={t(language, "Chat History")}
                                text={chat.map((line) => `${line.name}: ${line.text}`).join("\n")}
                                close={close}
                            />
                        ));
                    }}
                >
                    {t(language, "Chat History")}
                </FocusableItem>
            </PanelSectionRow>
        </>
    );

    const seatFree = hosted
        ? hosted.seats.some((seat) => seat === null)
        : Boolean(joined?.status?.members.some((name) => !name));
    const inviteRow = seatFree && friends.state.data?.on && friends.state.data.friends.length > 0 && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:invite"
                focusFallback={["multiplayer:say", exitKey, "multiplayer:back"]}
                onClick={() => openInviteFriends(language, friends.state.avatars)}
            >
                {t(language, "Invite Friends")}
            </FocusableItem>
        </PanelSectionRow>
    );

    const roomRows = hosted ? (
        <>
            {hosted.where === "online" && (
                <PanelSectionRow>
                    <div style={{ ...bodyTextStyle(), color: hosted.lobby === "down" ? warnAmber : undefined }}>
                        {t(language, hosted.lobby === "down" ? "Reconnecting to the online lobby..." : "Online room")}
                    </div>
                </PanelSectionRow>
            )}
            <RoomTable
                language={language}
                seats={hosted.seats.map((seat, index) => ({
                    name: seat?.name ?? "",
                    game: seatGame(seat?.title ?? ""),
                    tag: index === 0 ? "host" : "",
                    mark: !seat ? "" : index === 0 ? hosted.hostState : seatMark(seat.ready, seat.seatState, seat.can),
                    activity: !seat ? "" : index === 0 ? (hosted.state === "lobby" ? "" : "game")
                        : seat.launched ? (hosted.watch ? "watch" : "game") : "",
                    stream: streamSeat(seat?.st),
                    avatar: seat?.pic ? friends.state.avatars[seat.pic] : undefined,
                    rank: seat?.rank,
                    model: seat?.model,
                    pads: seat?.pads,
                    open: index > 0 && seat !== null
                }))}
                onSeat={(index) => {
                    const seat = hosted.seats[index];
                    if (seat) {
                        openSeat(index, seat.name, seatGame(seat.title), seat.ulid, seat.pic);
                    }
                }}
                exitKey="multiplayer:host"
                voice={tableVoice}
                onMic={() => pressOwnMic(language)}
                prompts={!state.mouseKeyboardMode}
                footer={bigRoom}
                ownPress={voice.on && !pushToTalk.working}
                onFocusAction={(label, own) => setSeatAction({ label, own })}
            />
            {voiceLine}
            {inviteRow}
            {chatRows}
        </>
    ) : joined && (
        <>
            <PanelSectionRow>
                <div style={{ ...bodyTextStyle(), visibility: mp.mode === "couch" && !runsRmg && hostLine ? "visible" : "hidden" }}>
                    {hostLine || "\u00a0"}
                </div>
            </PanelSectionRow>
            <RoomTable
                language={language}
                seats={Array.from({ length: joined.room.max }, (_, index) => {
                    const flags = joined.status?.seats[index];
                    const name = joined.status?.members[index] ?? joined.room.seats[index] ?? "";
                    const pic = joined.status?.ids[index]?.pic ?? "";
                    return {
                        name,
                        game: seatGame(index === 0 ? joined.room.title : flags?.title ?? ""),
                        tag: index === 0 ? "host" : "",
                        mark: !name ? "" : index === 0 ? joined.room.hostState : !flags ? "" : seatMark(flags.ready, flags.seatState, flags.can),
                        activity: !name ? "" : index === 0 ? (roomState === "lobby" ? "" : "game")
                            : (index === joined.seat ? joined.launched : flags?.launched)
                                ? (joined.room.watch ? "watch" : "game") : "",
                        stream: streamSeat(flags?.st),
                        avatar: pic ? friends.state.avatars[pic] : undefined,
                        rank: joined.status?.ids[index]?.rank,
                        model: joined.status?.models[index],
                        pads: joined.status?.pads[index],
                        open: Boolean(name) && index !== joined.seat
                    };
                })}
                onSeat={(index) => {
                    const ids = joined.status?.ids[index];
                    openSeat(index, joined.status?.members[index] ?? "", seatGame(index === 0 ? joined.room.title
                        : joined.status?.seats[index]?.title ?? ""), ids?.ulid ?? "", ids?.pic ?? "");
                }}
                exitKey="multiplayer:leave"
                voice={tableVoice}
                onMic={() => pressOwnMic(language)}
                prompts={!state.mouseKeyboardMode}
                footer={bigRoom}
                ownPress={voice.on && !pushToTalk.working}
                onFocusAction={(label, own) => setSeatAction({ label, own })}
            />
            {voiceLine}
            {inviteRow}
            {chatRows}
        </>
    );

    const noteCount = warnings.length + tips.length;

    function notesList(): ProblemItem[] {
        if (!exitHeadsUp) {
            return [...warnings, ...tips];
        }
        const notes: ProblemItem[] = [...warnings.filter((warning) => warning !== exitHeadsUp), ...tips];
        notes.push({
            node: <RetroArchQuitHotkey language={language} focusKey="problem:raquit" modal divider intro={exitHeadsUp} />
        });
        return notes;
    }
    const chartLocked = joined !== null || (hosted !== null && hosted.state !== "lobby");

    function upIntoChart(evt: { detail?: { button?: number } }) {
        if (evt.detail?.button !== DIR_UP) {
            return false;
        }
        if ((chartLocked && mp.mode !== "stream") || !streamModeNav.current) {
            return false;
        }
        streamModeNav.current.TakeFocus(true);
        playMoveSound();
        return true;
    }

    const notesRow = (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:notes"
                focusFallback={[joined ? "multiplayer:leave" : "multiplayer:host", `multiplayer:mode:${mp.mode}`, "multiplayer:back"]}
                onClick={() => showMultiplayerProblem(language, "Before You Play",
                    noteCount > 0 ? notesList() : t(language, "Nothing to note for this game."))}
            >
                <div style={{ width: "100%", textAlign: "center" }}>
                    {t(language, "Before You Play")}
                    {noteCount > 0 && (
                        <span style={{ position: "absolute", top: "3px", right: "4px", color: warnAmber, fontWeight: 800,
                            fontSize: "0.76em", lineHeight: 1 }}>
                            {noteCount}
                        </span>
                    )}
                </div>
            </FocusableItem>
        </PanelSectionRow>
    );

    const showHardcore = (mp.mode === "link" || !couchGuest) && !runsRmg && !runs3ds && !nonRa && mp.mode !== "stream";
    const showShare = mp.mode === "couch" && !joined && (hosted?.emulator ?? local?.emulator) === "retroarch";
    const showWatch = showShare || (mp.mode === "stream" && !joined);
    const showChangeGame = hosted !== null || (joined !== null && mp.mode === "link");
    const showAdapter = Boolean(hosted?.adapterShown);
    const showControls = Boolean(local && (["retroarch", "azahar", "eden"].includes(local.emulator)
        || local.dolphinMappings || local.builtInLastShown))
        && !(mp.mode === "stream" && joined);
    const controlsRow = showControls && local && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:controls"
                focusFallback={perGameFallback("multiplayer:controls", Boolean(joined))}
                onClick={() => showRoomControls({
                    language,
                    gameId: local.gameId,
                    title: title ?? "",
                    context: { mode: mp.mode, role: hosted ? "host" : joined ? "guest" : "none" }
                })}
            >
                {t(language, "Controls")}
            </FocusableItem>
        </PanelSectionRow>
    );
    const roomHasOptions = showCores || Boolean(linkMissing) || showHardcore || showWatch || hosted !== null;
    const roomKeys = [inSession && !roomHasOptions ? "multiplayer:hostoptions" : "", showControls ? "multiplayer:controls" : "",
        showShare ? "multiplayer:toggle:share" : "", showWatch ? "multiplayer:toggle:watch" : "",
        showAdapter ? "multiplayer:adapter" : "",
        showCores && mp.mode !== "link" ? "multiplayer:core" : "",
        showRunsWith ? "multiplayer:runswith" : "",
        showShare ? "multiplayer:toggle:synccheck" : "", showShare ? "multiplayer:synccheck" : "",
        showHardcore ? "multiplayer:toggle:hardcore" : "",
        hosted ? "multiplayer:toggle:voice" : "",
        joined ? "multiplayer:leave" : "multiplayer:host", "multiplayer:back"].filter(Boolean);
    const afterSliders = ["multiplayer:roomtab:audio", ...roomKeys];
    const duckShown = gameVolume.output === "speaker" || gameVolume.output === "external";
    const voiceSliders = roomVoice && (
        <>
            {voice.micLevel !== null && (
                <SectionTitle label={t(language, "Global")} />
            )}
            {voice.micLevel !== null && (
                <PanelSectionRow>
                    <FocusTarget focusKey="multiplayer:voice:mic"
                        focusFallback={["multiplayer:voice:output", "multiplayer:voice:game", "multiplayer:voice:volume", ...afterSliders]}
                        style={buttonStyle}>
                        <SliderField
                            label={t(language, "Outgoing Chat Volume")}
                            description={t(language, "Volume for what they hear.")}
                            value={Math.round(voice.micLevel * 100)}
                            min={0}
                            max={100}
                            step={5}
                            showValue
                            valueSuffix="%"
                            layout="below"
                            bottomSeparator="none"
                            onChange={changeMicLevel}
                        />
                    </FocusTarget>
                </PanelSectionRow>
            )}
            <OutputVolumeRow
                language={language}
                heading={voice.micLevel === null}
                style={buttonStyle}
                focusFallback={["multiplayer:voice:mic", "multiplayer:voice:game", "multiplayer:voice:volume", ...afterSliders]}
            />
            <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "Push to Talk")}
                value={pushToTalk.on}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:ptt"
                focusFallback={["multiplayer:voice:output", "multiplayer:voice:mic", "multiplayer:voice:game", ...afterSliders]}
                onChange={changePushToTalk}
                help={t(language, "help_mp_push_to_talk")}
            />
            <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "PTT: Toggleable")}
                value={pushToTalk.toggle}
                disabled={!pushToTalk.on}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:ptttoggle"
                focusFallback={["multiplayer:toggle:ptt", "multiplayer:voice:output", "multiplayer:voice:game", ...afterSliders]}
                onChange={changePttToggle}
                help={t(language, "help_mp_ptt_toggle")}
            />
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:pttsetup"
                    focusFallback={["multiplayer:toggle:ptttoggle", "multiplayer:toggle:ptt", "multiplayer:voice:output", ...afterSliders]}
                    onClick={page.onSetUpVoiceShortcuts}
                    help={t(language, "help_mp_ptt_setup")}
                >
                    {t(language, "Set Up PTT/Mute")}
                </FocusableItem>
            </PanelSectionRow>
            <PanelSectionRow>
                <FocusTarget focusKey="multiplayer:voice:sensitivity"
                    focusFallback={["multiplayer:pttsetup", "multiplayer:toggle:ptttoggle", "multiplayer:toggle:ptt", ...afterSliders]}
                    style={buttonStyle}>
                    <SliderField
                        label={t(language, "Mic Sensitivity")}
                        description={t(language, pushToTalk.working ? "Not used while Push to Talk is on." : "help_mic_sensitivity")}
                        value={pushToTalk.sensitivity}
                        min={1}
                        max={3}
                        step={1}
                        notchCount={3}
                        notchLabels={[
                            { notchIndex: 0, label: t(language, "Low") },
                            { notchIndex: 1, label: t(language, "Medium") },
                            { notchIndex: 2, label: t(language, "High") }
                        ]}
                        notchTicksVisible
                        layout="below"
                        bottomSeparator="none"
                        disabled={pushToTalk.working}
                        onChange={changeSensitivity}
                    />
                </FocusTarget>
            </PanelSectionRow>
            <SectionTitle label={t(language, "Per-Game")} />
            <PanelSectionRow>
                <FocusTarget focusKey="multiplayer:voice:game"
                    focusFallback={["multiplayer:voice:volume", "multiplayer:voice:output", "multiplayer:voice:mic", ...afterSliders]}
                    style={buttonStyle}>
                    <SliderField
                        label={t(language, "Game Volume")}
                        description={t(language, "Remembered per-game volume levels.")}
                        value={gameVolume.level}
                        min={0}
                        max={100}
                        step={5}
                        showValue
                        valueSuffix="%"
                        layout="below"
                        bottomSeparator="none"
                        onChange={changeGameVolume}
                    />
                </FocusTarget>
            </PanelSectionRow>
            <PanelSectionRow>
                <FocusTarget focusKey="multiplayer:voice:volume" focusFallback={["multiplayer:voice:game", ...afterSliders]}
                    style={buttonStyle}>
                    <SliderField
                        label={t(language, "Incoming Chat Volume")}
                        description={t(language, "Per-game: Volume for what you hear.")}
                        value={voice.volume}
                        min={0}
                        max={100}
                        step={5}
                        showValue
                        valueSuffix="%"
                        layout="below"
                        bottomSeparator="none"
                        onChange={changeIncomingVolume}
                    />
                </FocusTarget>
            </PanelSectionRow>
            {duckShown && (
                <ToggleRow
                    bottomSeparator="none"
                    controlled
                    label={t(language, "Duck Game While Talking")}
                    value={gameVolume.duck}
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:toggle:duck"
                    focusFallback={["multiplayer:voice:volume", "multiplayer:voice:game", ...afterSliders]}
                    onChange={changeDuck}
                    help={t(language, "Lowers your game audio while you speak, so the receiving person does not hear audio through your speakers.")}
                />
            )}
            {duckShown && (
                <PanelSectionRow>
                    <FocusTarget focusKey="multiplayer:voice:duckstrength"
                        focusFallback={["multiplayer:toggle:duck", "multiplayer:voice:volume", ...afterSliders]} style={buttonStyle}>
                        <SliderField
                            label={t(language, "Duck Strength")}
                            description={t(language, "How much quieter the game gets while you talk.")}
                            value={gameVolume.duckStrength}
                            min={1}
                            max={4}
                            step={1}
                            notchCount={4}
                            notchLabels={[
                                { notchIndex: 0, label: t(language, "Low") },
                                { notchIndex: 1, label: t(language, "Mid") },
                                { notchIndex: 2, label: t(language, "High") },
                                { notchIndex: 3, label: t(language, "Max") }
                            ]}
                            notchTicksVisible
                            layout="below"
                            bottomSeparator="none"
                            disabled={!gameVolume.duck}
                            onChange={changeDuckStrength}
                        />
                    </FocusTarget>
                </PanelSectionRow>
            )}
        </>
    );
    const vote = hosted?.vote ?? joined?.status?.vote ?? null;
    const lounge = hosted?.lounge ?? joined?.status?.lounge ?? null;
    const shownLoungeGame = lounge ? loungeGame : null;
    function explainTab(tab: MultiplayerRoomTab) {
        const text = tab === "audio"
            ? t(language, "Voice chat is off in this room. The host can turn it on in the Room tab.")
            : t(language, "Stream Options are for Stream Play rooms. This room uses {{mode}}.",
                { mode: t(language, mp.mode === "link" ? "Link Play" : "Couch Play") });
        showMultiplayerProblem(language, tab === "audio" ? "Audio" : "Stream Options", text);
    }
    const roomTabs = inSession && (
        <RoomTabs
            language={language}
            active={roomTab}
            disabled={tabOff}
            dot={{
                vote: Boolean(vote?.open && vote.mine < 0),
                lounge: lounge !== null && Object.values(lounge).some((board) => board.players.length > 0 && !board.end)
            }}
            onPick={showRoomTab}
            onDisabled={explainTab}
            focusFallback={roomKeys}
        />
    );
    const voteBody = inSession && (
        <GameVoteTab
            language={language}
            showIcons={state.showIcons}
            host={hosted !== null}
            inLobby={inLobby}
            vote={vote}
            games={mp.games}
            buttonStyle={buttonStyle}
            exitKey={exitKey}
            onPickGames={openVotePicker}
        />
    );
    const loungeBody = inSession && lounge !== null && (
        <>
            <PanelSectionRow>
                <RoomChatBox language={language} chat={chat} />
            </PanelSectionRow>
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:lounge:say"
                    focusFallback={["multiplayer:roomtab:lounge", exitKey, "multiplayer:back"]}
                    onClick={() => openChatSay(language)}
                >
                    {t(language, "Say Something")}
                </FocusableItem>
            </PanelSectionRow>
            {shownLoungeGame && <LoungeTab
                language={language}
                lounge={lounge}
                ownSeat={hosted ? 0 : joined?.seat ?? -1}
                game={shownLoungeGame}
                avatars={friends.state.avatars}
                self={hosted
                    ? { name: hosted.seats[0]?.name ?? "", pic: hosted.seats[0]?.pic ?? "" }
                    : { name: joined?.status?.members[joined.seat] ?? "", pic: joined?.status?.ids[joined.seat]?.pic ?? "" }}
                buttonStyle={buttonStyle}
                exitKey={exitKey}
                onGame={showLoungeGame}
            />}
        </>
    );
    const miscRows = streamRoom && (
        <>
            {joined && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "Slow Connection")}
                value={slowConnection}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:slowconnection"
                focusFallback={["multiplayer:roomtab:stream", ...roomKeys]}
                onChange={(next) => void changeSlowConnection(next)}
                help={t(language, "Halves your stream's quality, for a slow internet connection. Only affects rooms you join.")}
            />}
            {joined && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "V-Sync")}
                value={vsync}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:vsync"
                focusFallback={["multiplayer:toggle:slowconnection", "multiplayer:roomtab:stream", ...roomKeys]}
                onChange={(next) => void changeVsync(next)}
                help={t(language, "help_mp_stream_vsync")}
            />}
            {joined && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "Frame Pacing")}
                value={framePacing}
                disabled={!vsync}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:framepacing"
                focusFallback={["multiplayer:toggle:vsync", "multiplayer:toggle:slowconnection", "multiplayer:roomtab:stream", ...roomKeys]}
                onChange={(next) => void changeFramePacing(next)}
                help={t(language, "help_mp_stream_frame_pacing")}
            />}
            {(joined?.status?.uhd || joined?.bigScreen) && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "Accept 4K Stream")}
                value={Boolean(joined.acceptUhd)}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:acceptuhd"
                focusFallback={["multiplayer:toggle:framepacing", "multiplayer:toggle:vsync", "multiplayer:toggle:slowconnection", "multiplayer:roomtab:stream", ...roomKeys]}
                onChange={actions.setStreamUhd}
                help={t(language, "Lets a host that offers 4K stream to you above 1080p, up to your screen's size. Turn this on if your device can play high-quality 4K video smoothly. It's remembered for the rooms you join. Recommended to keep off if your screen is less than 4K.")}
            />}
            {hosted && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "4K Support")}
                value={hosted.uhd}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:uhd"
                focusFallback={["multiplayer:roomtab:stream", ...roomKeys]}
                onChange={actions.setStreamUhd}
                help={t(language, "Lets guests stream above 1080p, up to 4K, when your screen and theirs allow it and they accept. Needs a fast connection. Only for this session.")}
            />}
            <PanelSectionRow>
                <FocusableItem
                    bottomSeparator="none"
                    outerStyle={buttonStyle}
                    focusKey="multiplayer:updatestreaming"
                    focusFallback={["multiplayer:toggle:acceptuhd", "multiplayer:toggle:framepacing", "multiplayer:toggle:vsync", "multiplayer:toggle:slowconnection", "multiplayer:toggle:uhd", "multiplayer:roomtab:stream", ...roomKeys]}
                    onClick={pressUpdateStreaming}
                    help={t(language, "Updates Sunshine and Moonlight to their latest versions.")}
                >
                    <div style={{ opacity: updating ? 0.45 : 1 }}>{t(language, "Update Streaming Tools")}</div>
                </FocusableItem>
            </PanelSectionRow>
            <PanelSectionRow>
                <div style={{ width: "100%" }}>
                    {updating && <ProgressBar fraction={stream.progress >= 0 ? stream.progress / 100 : null} />}
                    <div style={{ ...bodyTextStyle(), minHeight: "1.4em", opacity: 1, color: updateLine?.color,
                        marginTop: updating ? "6px" : 0 }}>
                        {updateLine ? t(language, updateLine.key) : ""}
                        {updating && updateLine && stream.progress >= 0 ? ` ${stream.progress}%` : ""}
                    </div>
                </div>
            </PanelSectionRow>
            <PanelSectionRow>
                <ConfirmRow
                    buttonSpacing={state.buttonSpacing}
                    bottomSeparator="none"
                    focusKey="multiplayer:removestreaming"
                    focusFallback={["multiplayer:updatestreaming", "multiplayer:roomtab:stream", ...roomKeys]}
                    idleLabel={t(language, "Remove Stream Tools")}
                    armedLabel={t(language, "Press again to confirm")}
                    disabled={false}
                    labelStyle={{ fontWeight: "inherit" }}
                    onConfirm={() => pressRemoveStreaming(language)}
                    help={t(language, "Removes the streaming tools needed for Stream Play. If you host or join a Stream Play room again, CheevoDeck will offer to download them again.")}
                />
            </PanelSectionRow>
            {joined && state.showDeveloperOptions && <ToggleRow
                bottomSeparator="none"
                controlled
                label={t(language, "Performance Overlay")}
                value={streamOverlay}
                outerStyle={buttonStyle}
                focusKey="multiplayer:toggle:overlay"
                focusFallback={["multiplayer:removestreaming", "multiplayer:updatestreaming", "multiplayer:roomtab:stream", ...roomKeys]}
                onChange={(next) => void changeStreamOverlay(next)}
                help={t(language, "help_mp_stream_overlay")}
            />}
        </>
    );
    const changeGameRow = showChangeGame && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:changegame"
                focusFallback={["multiplayer:notes", "multiplayer:leave", "multiplayer:back"]}
                disabled={!inLobby || Boolean(joined?.ready)}
                onClick={() => {
                    if (!mp.busy) {
                        void (hosted
                            ? openGamePicker((gameId) => void withChosenVersion(gameId, () => actions.changeGame(gameId)))
                            : openGuestGames());
                    }
                }}
            >
                {t(language, "Change Game")}
            </FocusableItem>
        </PanelSectionRow>
    );
    const chatToastRow = inSession && (
        <ToggleRow
            bottomSeparator="none"
            controlled
            label={t(language, "In-Game Chat Toasts")}
            value={chatToastsInGame}
            outerStyle={buttonStyle}
            focusKey="multiplayer:toggle:chattoasts"
            focusFallback={["multiplayer:toggle:voice", "multiplayer:toggle:hardcore", "multiplayer:adapter", "multiplayer:synccheck", "multiplayer:toggle:synccheck", "multiplayer:toggle:watch", "multiplayer:toggle:share", exitKey]}
            onChange={(next) => void changeChatToastsInGame(next)}
            help={t(language, "If enabled, whenever someone sends a chat message in the room, it will be pushed as a toast while you are playing your game.")}
        />
    );
    const lockRow = hosted && (
        <PanelSectionRow>
            <FocusableItem
                bottomSeparator="none"
                outerStyle={buttonStyle}
                focusKey="multiplayer:lockroom"
                focusFallback={["multiplayer:toggle:chattoasts", "multiplayer:toggle:voice", exitKey]}
                onClick={() => {
                    if (!mp.busy) {
                        actions.setLocked(!hosted.locked);
                    }
                }}
                help={t(language, "Locks/Unlocks the current room. Once locked, no one else may enter, unless personally invited.")}
            >
                {t(language, hosted.locked ? "Unlock Room" : "Lock Room")}
            </FocusableItem>
        </PanelSectionRow>
    );
    const perGameShown = !joined && (showControls || showCores || Boolean(linkMissing) || showRunsWith || showWatch || showAdapter);
    const optionRows = (roomHasOptions || showControls || inSession) && (
        <>
            {(joined || perGameShown) && (
                <SectionTitle label={t(language, joined ? "Options" : "Per-Game Options")} />
            )}
            {inSession && !roomHasOptions && joined && (
                <HostOptionsNote
                    language={language}
                    room={joined.room}
                    status={joined.status}
                    focusFallback={["multiplayer:controls", "multiplayer:toggle:chattoasts", "multiplayer:leave", "multiplayer:back"]}
                />
            )}
            {controlsRow}
            {showShare && shareRow}
            {showWatch && watchRow}
            {showAdapter && adapterRow}
            {coreRows}
            {linkInstallRow}
            {runsWithRow}
            {bitrateRow}
            {showShare && syncOffRow}
            {showShare && syncFrequencyRow}
            {!joined && (showHardcore || voiceRow || chatToastRow || lockRow) && <SectionTitle label={t(language, "Options")} />}
            {showHardcore && hardcoreRow}
            {voiceRow}
            {swapRow}
            {broadcastRow}
            {chatToastRow}
            {lockRow}
        </>
    );

    return (
        <Focusable
            key="multiplayer:view"
            flow-children="column"
            onGamepadFocus={(evt) => {
                const target = evt.target as Element;
                const key = target.closest?.("[data-focus-key]")?.getAttribute("data-focus-key") ?? "";
                cursorTab.current = tabBodyRef.current?.contains(target) || key === "multiplayer:bottom:anchor" ? roomTab : null;
                cursorOnChart.current = key.startsWith("multiplayer:mode:");
            }}
            onCancelButton={() => {
                playOkSound();
                pressBack();
            }}
            onOptionsButton={onPlay && yStarts ? pressPlay : onPlay && yFixes ? openOwnFix : onPlay && yExplains ? explainStart : undefined}
            onOptionsActionDescription={onPlay && (yStarts || yFixes || yExplains) ? t(language, "mp_footer_start") : undefined}
            onSecondaryButton={onPlay && xReadies ? pressPlay : onPlay && xExplains ? explainReady : undefined}
            onSecondaryActionDescription={onPlay && (xReadies || xExplains)
                ? t(language, joined?.ready ? "mp_footer_unready" : "mp_footer_ready") : undefined}
        >
            <PanelSection>
                <PageNavStrip
                    title={t(language, "Play Together")}
                    buttonSpacing={state.buttonSpacing}
                    onHome={page.onHome}
                    help={<PageHelpButton focusKey="multiplayer:help" guide="play-together" />}
                />

                <BackButton
                    label={t(language, "Back")}
                    focusKey="multiplayer:back"
                    navAutoFocus
                    buttonSpacing={state.buttonSpacing}
                    onClick={pressBack}
                    scrollMarginTop={BACK_BUTTON_SCROLL_MARGIN_PX}
                />

                <Focusable
                    flow-children="row"
                    style={{ width: "100%", display: "flex", gap: "6px", margin: "6px 0 4px 0" }}
                >
                    {TABS.map((entry) => (
                        <SubTabButton
                            key={entry.tab}
                            label={t(language, entry.labelKey)}
                            active={tabs.tab === entry.tab}
                            onClick={() => tabs.show(entry.tab)}
                            focusKey={entry.focusKey}
                        />
                    ))}
                </Focusable>

                {!onPlay && (
                    <Focusable key="multiplayer:friends" flow-children="column">
                        <FriendsTab
                            language={language}
                            knobs={{
                                dynamicLoading: state.dynamicAllGames,
                                initialRows: state.dynamicInitialRows,
                                rowStep: state.dynamicRowStep,
                                prefetchDistance: state.dynamicPrefetchDistance,
                                sentinelRootMarginPx: state.dynamicSentinelRootMargin
                            }}
                            landingWindows={landingWindows}
                        />
                    </Focusable>
                )}

                {onPlay && (
                    <Focusable key="multiplayer:play" flow-children="column">
                        <PanelSectionRow>
                            <div style={{ width: "100%", paddingTop: "8px" }}>
                                <GameHeaderCard
                                    {...art}
                                    language={language}
                                    title={title}
                                    consoleName={consoleName}
                                    completion={shown?.userCompletion ?? null}
                                    nonRa={nonRa}
                                    expected={expectedArt}
                                    highestAwardKind={shown?.highestAwardKind}
                                    aside={sosSquare || undefined}
                                    focus={headerFocus}
                                />
                            </div>
                        </PanelSectionRow>
                        {sosButton}
                        {playRows}
                        {drawLower && (
                            <>
                                <ModeChart
                                    language={language}
                                    mode={mp.mode}
                                    locked={chartLocked}
                                    states={mp.modes?.modes ?? {}}
                                    onChoose={actions.setTab}
                                    onStatus={openModeReason}
                                    streamNav={streamModeNav}
                                />
                                {fixHere !== null && (fixHere.running || fixHere.failed) && (
                                    <PanelSectionRow>
                                        <FixRunLine language={language} run={fixHere} streamProgress={stream.progress} />
                                    </PanelSectionRow>
                                )}
                                {gameFilePick !== null && gameFilePick.gameId === mp.gameId && gameFilePick.state !== "done" && (
                                    <PanelSectionRow>
                                        <div style={{ width: "100%", paddingTop: "4px" }}>
                                            {gameFilePick.state === "running" ? (
                                                <>
                                                    <div style={bodyTextStyle()}>
                                                        {isNonRaGame(gameFilePick.gameId)
                                                            ? t(language, "Checking...")
                                                            : t(language, "Checking {{file}} with RetroAchievements...", { file: gameFilePick.fileName })}
                                                    </div>
                                                    <div style={{ marginTop: "6px" }}>
                                                        <ProgressBar fraction={null} />
                                                    </div>
                                                </>
                                            ) : (
                                                <div style={{ ...bodyTextStyle(), color: errorRed, opacity: 1 }}>
                                                    {gameFilePickFailure(language, gameFilePick)}
                                                </div>
                                            )}
                                        </div>
                                    </PanelSectionRow>
                                )}
                                <PanelSectionRow>
                                    <ModeSummaryCard language={language} mode={mp.mode} onDirection={upIntoChart} />
                                </PanelSectionRow>
                                {problemLines.map((line) => (
                                    <PanelSectionRow key={line.text}>
                                        <div style={{ ...bodyTextStyle(), color: line.color, opacity: 1, display: "flex", gap: "6px" }}>
                                            {problemLines.length > 1 && <span>•</span>}
                                            <span style={{ flex: 1 }}>{line.text}</span>
                                        </div>
                                    </PanelSectionRow>
                                ))}
                                {needsSetup && (
                                    <PanelSectionRow>
                                        <FocusableItem
                                            bottomSeparator="none"
                                            outerStyle={buttonStyle}
                                            focusKey="multiplayer:stream:setup"
                                            focusFallback={["multiplayer:mode:stream", "multiplayer:notes", "multiplayer:back"]}
                                            onClick={() => {
                                                if (!installing) {
                                                    openStreamSetup(language, stream.size || "?");
                                                }
                                            }}
                                        >
                                            <div style={{ width: "100%", textAlign: "center", opacity: installing ? 0.45 : 1 }}>
                                                {t(language, "Set Up Streaming")}
                                            </div>
                                        </FocusableItem>
                                    </PanelSectionRow>
                                )}
                                {needsSetup && installing && !fixRun?.running && (
                                    <PanelSectionRow>
                                        <div style={{ width: "100%", paddingTop: "4px" }}>
                                            <ProgressBar fraction={stream.progress >= 0 ? stream.progress / 100 : null} />
                                            <div style={{ ...bodyTextStyle(), marginTop: "6px" }}>
                                                {setupLine ? t(language, setupLine.key) : ""}
                                                {setupLine && stream.progress >= 0 ? ` ${stream.progress}%` : ""}
                                            </div>
                                        </div>
                                    </PanelSectionRow>
                                )}

                                <Focusable key={scopeKey} flow-children="column" resetNavOnEntry>
                                    {notesRow}
                                    {changeGameRow}
                                    {roomButton}
                                    {roomTabs}
                                    <Focusable key={`multiplayer:roomtab:${inSession ? roomTab : "room"}`} ref={tabBodyRef} flow-children="column"
                                        resetNavOnEntry navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}>
                                        {!inSession ? optionRows
                                            : roomTab === "audio" ? voiceSliders
                                                : roomTab === "stream" ? miscRows
                                                    : roomTab === "vote" ? voteBody
                                                        : roomTab === "lounge" ? loungeBody
                                                            : <>{hintsRow}{roomRows}{optionRows}</>}
                                    </Focusable>
                                    <BottomFocusAnchor focusKey="multiplayer:bottom:anchor" />
                                </Focusable>
                            </>
                        )}
                    </Focusable>
                )}
            </PanelSection>
        </Focusable>
    );
}

export default skipWhileHidden(MultiplayerPage, (props) => props.state.view === "multiplayer");
