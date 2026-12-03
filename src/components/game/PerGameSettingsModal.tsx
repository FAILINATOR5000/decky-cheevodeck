import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { multiplayerPlayChoices, multiplayerPlayInfo, saveBackupsInfo } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type {
    ControlsOption,
    FaceSwap,
    MultiplayerAdapter,
    MultiplayerMode,
    PlayChoices,
    PlayInfo,
    PlayPick,
    SaveBackupsInfo,
    StickDpad
} from "../../types";
import { logError } from "../../utils/errors";
import { useFixPlan } from "../../utils/fixPlan";
import { useGameFilePick } from "../../utils/gameFilePick";
import { BUTTON_BUMPER_LEFT, BUTTON_BUMPER_RIGHT } from "../../utils/gamepadButtons";
import { showManagedModal } from "../../utils/modalRegistry";
import { problemText } from "../../utils/multiplayerProblems";
import { useMultiplayerRoomMarker } from "../../utils/multiplayerRoomState";
import { anyGameRunning, launchInFlight, runningAppSnapshot, subscribeRunningApp } from "../../utils/multiplayerSession";
import { playOkSound } from "../../utils/navSound";
import { rememberControlsOption, rememberPlayAdapter, rememberPlayInfo } from "../../utils/playInfoCache";
import { launchPick } from "../../utils/playLaunch";
import { modalSize } from "../../utils/scale";
import { modalBodyStyle } from "../../utils/style";
import { RetroArchQuitHotkey } from "../multiplayer/RetroArchQuitHotkey";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { SubTabButton } from "../ui/SubTabButton";
import { ControlsBody, ControlsSection, ControlsTitle, FaceButtonsSection, StickSection, type ControlsRows } from "./ControlsModal";
import { DolphinMappingsBody } from "./DolphinMappingsModal";
import { PlayWithBody } from "./PlayWithModal";
import { SaveBackupsBody } from "./SaveBackupsModal";

type SettingsTab = "controls" | "backups" | "emulator";

const TABS: SettingsTab[] = ["controls", "backups", "emulator"];

const TAB_LABELS: Record<SettingsTab, string> = {
    controls: "Controls",
    backups: "Game Save Backups",
    emulator: "Emulator/Core Config"
};

type PerGameRoomContext = {
    mode: MultiplayerMode;
    role: "none" | "host" | "guest";
};

type PerGameSettingsProps = {
    language: LanguageCode;
    gameId: number;
    title: string;
    info: PlayInfo;
    onLaunching?: () => void;
    context?: PerGameRoomContext;
};

function PerGameSettingsModal(props: PerGameSettingsProps & { launching: () => void; close: () => void }) {
    const { language, gameId, title, close, context } = props;
    const tabs: SettingsTab[] = context ? ["controls"] : TABS;
    const [info, setInfo] = useState(props.info);
    const [tab, setTab] = useState<SettingsTab>("controls");
    const [asked, setAsked] = useState(0);
    const fixPlan = useFixPlan();
    const gameFilesChanged = useGameFilePick().changed;
    useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const titleRef = useRef<HTMLDivElement | null>(null);

    const loaded = useRef<{ choices?: PlayChoices; backups?: SaveBackupsInfo }>({});
    useEffect(() => {
        if (context) {
            return;
        }
        multiplayerPlayChoices(gameId)
            .then((found) => {
                if (found.ok && !loaded.current.choices) {
                    loaded.current.choices = found;
                }
            })
            .catch((e) => logError("per-game settings: couldn't list what can play this game", e));
        if (info.backups) {
            saveBackupsInfo(gameId)
                .then((found) => {
                    if (found.ok && !loaded.current.backups) {
                        loaded.current.backups = found;
                    }
                })
                .catch((e) => logError("per-game settings: couldn't list this game's backups", e));
        }
    }, []);

    const skipFirstAsk = useRef(true);
    useEffect(() => {
        if (skipFirstAsk.current) {
            skipFirstAsk.current = false;
            return;
        }
        let alive = true;
        multiplayerPlayInfo(gameId, null, context?.mode ?? "")
            .then((next) => {
                if (!context) {
                    rememberPlayInfo(gameId, next);
                }
                if (alive) {
                    setInfo(next);
                }
            })
            .catch((e) => logError("per-game settings: couldn't ask what this game can do", e));
        return () => {
            alive = false;
        };
    }, [gameId, fixPlan.finished, gameFilesChanged, asked]);

    const allowTemporary = !anyGameRunning() && !launchInFlight();

    function goToTab(next: SettingsTab) {
        if (next === tab) {
            return;
        }
        playOkSound();
        setTab(next);
    }

    function handleTabButtons(evt: { detail?: { button?: number } }) {
        const at = tabs.indexOf(tab);
        const button = evt?.detail?.button;
        if (button === BUTTON_BUMPER_LEFT && at > 0) {
            goToTab(tabs[at - 1]);
        }
        else if (button === BUTTON_BUMPER_RIGHT && at < tabs.length - 1) {
            goToTab(tabs[at + 1]);
        }
    }

    const tabLegend = {
        [BUTTON_BUMPER_LEFT]: <></>,
        [BUTTON_BUMPER_RIGHT]: t(language, "Change Tabs")
    };

    const tabFocusArmed = useRef(false);
    useEffect(() => {
        if (!tabFocusArmed.current) {
            tabFocusArmed.current = true;
            return;
        }
        const doc = titleRef.current?.ownerDocument;
        if (!doc) {
            return;
        }
        const pill = doc.querySelector(`[data-focus-key="pgs:tab:${tab}"]`);
        const target = (pill?.querySelector("button, [tabindex]") ?? pill) as HTMLElement | null;
        target?.focus();
    }, [tab]);

    function launchTemporarily(pick: PlayPick | null) {
        if (anyGameRunning() || launchInFlight()) {
            return;
        }
        props.launching();
        close();
        props.onLaunching?.();
        void launchPick(language, gameId, pick, false);
    }

    function savedAdapter(chosen: MultiplayerAdapter) {
        rememberPlayAdapter(gameId, chosen);
        setInfo((was) => ({ ...was, playAdapter: chosen }));
    }

    function savedControls(key: ControlsOption, value: StickDpad | FaceSwap) {
        rememberControlsOption(gameId, key, value);
        setInfo((was) => ({ ...was, [key]: value }));
    }

    let body: ReactNode;
    if (tab === "controls") {
        if (info.dolphinMappings) {
            const slot = !context ? undefined : context.mode === "stream" ? "stream" : "play";
            body = <DolphinMappingsBody language={language} gameId={gameId} slot={slot} />;
        }
        else {
            const sections: ReactNode[] = [];
            const playToo = info.launchable && info.kind === "retroarch";
            const rows: ControlsRows = !context ? "both" : context.mode === "stream" ? "stream" : "device";
            if (info.stickShown) {
                sections.push(
                    <StickSection
                        key="stick"
                        language={language}
                        gameId={gameId}
                        play={info.stickDpad ?? "on"}
                        stream={info.streamStickDpad ?? "on"}
                        playToo={playToo}
                        rows={rows}
                        onSaved={savedControls}
                    />
                );
            }
            if (info.swapShown) {
                sections.push(
                    <FaceButtonsSection
                        key="swap"
                        language={language}
                        gameId={gameId}
                        play={info.faceSwap ?? ""}
                        stream={info.streamFaceSwap ?? ""}
                        playToo={playToo}
                        rows={rows}
                        onSaved={savedControls}
                    />
                );
            }
            if (info.quitShown) {
                sections.push(
                    <RetroArchQuitHotkey
                        key="quit"
                        language={language}
                        focusKey="controls:quit"
                        modal
                        size={12}
                        heading={<ControlsTitle>{t(language, "Quit Combo (For All Games)")}</ControlsTitle>}
                        intro={t(language, "retroarch_exit_heads_up")}
                    />
                );
            }
            if (info.taps?.length) {
                sections.push(
                    <ControlsSection
                        key="taps"
                        title={t(language, info.taps.includes("team") ? "Multiplayer Adapter" : "Multitap")}
                        note={t(language, "Used for launching this game with the Play button. Couch Play and Stream Play rooms have their own adapter setting when you host.")}
                    >
                        <ControlsBody
                            language={language}
                            gameId={gameId}
                            choices={info.taps}
                            tapAuto={info.tapAuto ?? ""}
                            chosen={info.playAdapter ?? "auto"}
                            onSaved={savedAdapter}
                        />
                    </ControlsSection>
                );
            }
            body = sections.length
                ? <div style={{ display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>{sections}</div>
                : <div style={modalBodyStyle()}>{t(language, "No control options for this game.")}</div>;
        }
    }
    else if (tab === "backups") {
        body = info.backups
            ? (
                <SaveBackupsBody
                    language={language}
                    gameId={gameId}
                    initial={loaded.current.backups}
                    onLoaded={(found) => { loaded.current.backups = found; }}
                />
            )
            : <div style={modalBodyStyle()}>{t(language, "Save backups aren't available for this game.")}</div>;
    }
    else if (!info.launchable) {
        body = <div style={modalBodyStyle()}>{problemText(language, info.gate ?? "launch_failed", info.detail)}</div>;
    }
    else {
        body = (
            <PlayWithBody
                language={language}
                gameId={gameId}
                purpose="launch"
                onUnavailable={() => setAsked((was) => was + 1)}
                allowTemporary={allowTemporary}
                onTabButtons={handleTabButtons}
                autoFocusChosen={false}
                onLaunchTemporarily={launchTemporarily}
                initial={loaded.current.choices}
                onLoaded={(found) => { loaded.current.choices = found; }}
            />
        );
    }

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            {context && <RoomCloser role={context.role} close={close} />}
            <Focusable
                flow-children="column"
                onButtonDown={context ? undefined : handleTabButtons}
                actionDescriptionMap={context ? undefined : tabLegend}
                style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}
            >
                <HeadingStop focusKey="pgs:title" autoFocus={Boolean(context)} style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, context ? "Controls" : "Per-Game Settings")}
                </HeadingStop>
                <div ref={titleRef} style={{ ...modalBodyStyle(), overflowWrap: "anywhere" }}>{title}</div>
                {!context && (
                    <Focusable flow-children="row" style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                        {TABS.map((each) => (
                            <SubTabButton
                                key={each}
                                focusKey={`pgs:tab:${each}`}
                                label={t(language, TAB_LABELS[each])}
                                active={tab === each}
                                onClick={() => goToTab(each)}
                                autoFocus={each === "controls"}
                            />
                        ))}
                    </Focusable>
                )}
                <Focusable key={tab} flow-children="column" style={{ display: "flex", flexDirection: "column", minWidth: 0, marginTop: "4px" }}>
                    {body}
                </Focusable>
                <Focusable flow-children="row" style={{ display: "flex", marginTop: "6px" }}>
                    <FocusTarget focusKey="pgs:close" style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={close} style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

export function showPerGameSettings(options: PerGameSettingsProps) {
    let launching = false;
    showManagedModal((close) => <PerGameSettingsModal {...options} launching={() => { launching = true; }} close={close} />,
        { returnToQam: () => !launching });
}

function RoomCloser(props: { role: PerGameRoomContext["role"]; close: () => void }) {
    const marker = useMultiplayerRoomMarker();
    const opened = useRef(marker);
    const game = useRef(marker.gameId);
    const { role, close } = props;
    useEffect(() => {
        const was = opened.current;
        if (!game.current) {
            game.current = marker.gameId;
        }
        const gameChanged = marker.gameId !== 0 && marker.gameId !== game.current;
        const ended = role !== "none" && marker.role === null;
        const guest = role === "guest";
        const roundStarted = guest && (marker.round > was.round || (was.state === "lobby" && marker.state !== "lobby"));
        if (gameChanged || ended || roundStarted || (guest && marker.rev !== was.rev)) {
            close();
        }
    }, [marker, role, close]);
    return null;
}

let roomAsking = false;

export function showRoomControls(options: { language: LanguageCode; gameId: number; title: string; context: PerGameRoomContext }) {
    if (roomAsking) {
        return;
    }
    roomAsking = true;
    multiplayerPlayInfo(options.gameId, null, options.context.mode)
        .then((info) => showPerGameSettings({ ...options, info }))
        .catch((e) => logError("room controls: couldn't ask what this room's controls are", e))
        .finally(() => {
            roomAsking = false;
        });
}
