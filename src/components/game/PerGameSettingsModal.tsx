import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import {
    dolphinGameMappings, getOwnGameInfo, multiplayerPlayChoices, multiplayerPlayInfo, multiplayerSetDisc, multiplayerSetSkipBootLogo,
    multiplayerSetVersion, saveBackupsInfo, type PlayInstallRow
} from "../../api";
import { useModalBack } from "../../hooks/useModalBack";
import { useModalFloor } from "../../hooks/useModalFloor";
import { useTabsScrollToTop } from "../../hooks/useTabsScrollToTop";
import { t, type LanguageCode } from "../../locales";
import type {
    ControlsOption,
    DolphinGameMappings,
    DolphinOption,
    FakeHdr,
    MultiplayerAdapter,
    MultiplayerMode,
    OwnGameInfo,
    PlayChoices,
    PlayInfo,
    PlayPick,
    SaveBackupsInfo,
    ShadersInfo
} from "../../types";
import { logError } from "../../utils/errors";
import { useFixPlan } from "../../utils/fixPlan";
import { noteGameFilesChanged, useGameFilePick } from "../../utils/gameFilePick";
import { BUTTON_BUMPER_LEFT, BUTTON_BUMPER_RIGHT } from "../../utils/gamepadButtons";
import { showManagedModal } from "../../utils/modalRegistry";
import { problemText } from "../../utils/multiplayerProblems";
import { anyGameRunning, launchInFlight, runningAppSnapshot, subscribeRunningApp } from "../../utils/multiplayerSession";
import { playOkSound } from "../../utils/navSound";
import { rememberControlsOption, rememberFakeHdr, rememberForAllGames, rememberPlayAdapter, rememberPlayInfo, rememberShaders, rememberSkipBootLogo } from "../../utils/playInfoCache";
import { chooseVersion, launchPick } from "../../utils/playLaunch";
import { isNonRaGame } from "../../utils/raGame";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { modalBodyStyle } from "../../utils/style";
import { RetroArchMenuHotkey } from "../multiplayer/RetroArchMenuHotkey";
import { RetroArchQuitHotkey } from "../multiplayer/RetroArchQuitHotkey";
import { RoomCloser } from "../multiplayer/RoomCloser";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { SubTabButton } from "../ui/SubTabButton";
import { ToggleRow } from "../ui/ToggleRow";
import { ControlsBody, ControlsSection, EdenProfileRows, FaceButtonsSection, saveOption, StickSection, XboxWideRows, type ControlsRows } from "./ControlsModal";
import { DolphinMappingsBody } from "./DolphinMappingsModal";
import { EffectsBody } from "./EffectsBody";
import { InfoBody } from "./InfoBody";
import { PlayWithBody } from "./PlayWithModal";
import { SaveBackupsBody } from "./SaveBackupsModal";
import { hasDiscSet, VersionsBody } from "./VersionsBody";

type SettingsTab = "controls" | "backups" | "emulator" | "effects" | "versions" | "info";

const TABS: SettingsTab[] = ["controls", "backups", "emulator", "effects"];

const TAB_LABELS: Record<SettingsTab, string> = {
    controls: "Controls",
    backups: "pgs_tab_backups",
    emulator: "pgs_tab_emulator",
    effects: "Effects",
    versions: "Versions",
    info: "Info"
};

const OWN_SETTINGS_NOTES: Record<string, string> = {
    azahar: "These apply only to games you launch from CheevoDeck, and only while your game is running. The button swap is never written to your Azahar settings.",
    eden: "These apply only to games you launch from CheevoDeck, and only while your game is running. The button swap is never written to your Eden settings."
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
    const { language, gameId, close, context } = props;
    const [title, setTitle] = useState(props.title);
    const [info, setInfo] = useState(props.info);
    const baseId = props.info.coreGameId ?? null;
    const versions = info.versions && (info.versions.count >= 2 || hasDiscSet(info.versions)) ? info.versions : null;
    const withInfo = !context && isNonRaGame(gameId);
    const gameTabs: SettingsTab[] = versions ? [...TABS, "versions"] : TABS;
    const tabs: SettingsTab[] = context ? ["controls"] : withInfo ? [...gameTabs, "info"] : gameTabs;
    const canLaunch = props.info.launchable || props.info.versions?.anyLaunchable;
    const firstTab: SettingsTab = withInfo && !canLaunch ? "info" : "controls";
    const [openTab, setTab] = useState<SettingsTab>(firstTab);
    const tab: SettingsTab = tabs.includes(openTab) ? openTab : "controls";
    const [asked, setAsked] = useState(0);
    const fixPlan = useFixPlan();
    const gameFilesChanged = useGameFilePick().changed;
    useSyncExternalStore(subscribeRunningApp, runningAppSnapshot);
    const titleRef = useRef<HTMLDivElement | null>(null);

    const frameRef = useRef<HTMLDivElement | null>(null);
    const floor = useModalFloor(frameRef, !context);

    const loaded = useRef<{ choices?: PlayChoices; installs?: PlayInstallRow[]; backups?: SaveBackupsInfo; dolphin?: DolphinGameMappings; own?: OwnGameInfo }>({});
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
        if (withInfo) {
            getOwnGameInfo(gameId)
                .then((found) => {
                    if (found.ok && !loaded.current.own) {
                        loaded.current.own = found;
                    }
                })
                .catch((e) => logError("per-game settings: couldn't read this game's own name and details", e));
        }
        if (info.dolphinMappings) {
            dolphinGameMappings(gameId)
                .then((found) => {
                    if (found.ok && !loaded.current.dolphin) {
                        loaded.current.dolphin = found;
                    }
                })
                .catch((e) => logError("per-game settings: couldn't read this game's Dolphin mappings", e));
        }
    }, []);

    const skipFirstAsk = useRef(true);
    useEffect(() => {
        if (skipFirstAsk.current) {
            skipFirstAsk.current = false;
            return;
        }
        let alive = true;
        multiplayerPlayInfo(gameId, null, context?.mode ?? "", baseId)
            .then((next) => {
                if (!context) {
                    rememberPlayInfo(gameId, next, baseId);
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

    const back = useModalBack(() => false, close);

    const allowTemporary = !anyGameRunning() && !launchInFlight();

    const [playWithBusy, setPlayWithBusy] = useState(false);

    function goToTab(next: SettingsTab) {
        if (next === tab || playWithBusy) {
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

    useTabsScrollToTop(frameRef, "pgs:tab:", [language, title, tabs.length].join("|"));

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

    const asking = useRef(false);
    async function launchTemporarily(pick: PlayPick | null | "saved", version = "", disc = "") {
        if (anyGameRunning() || launchInFlight() || asking.current) {
            return;
        }
        let run = version;
        if (!run) {
            asking.current = true;
            const chosen = await chooseVersion(language, gameId, info);
            asking.current = false;
            if (chosen === null) {
                return;
            }
            run = chosen ?? "";
        }
        props.launching();
        close();
        props.onLaunching?.();
        void launchPick(language, gameId, pick, false, run, disc, baseId);
    }

    function makeVersionDefault(hash: string) {
        setInfo((was) => (was.versions ? { ...was, versions: { ...was.versions, how: "chosen", active: hash } } : was));
        loaded.current.choices = undefined;
        loaded.current.installs = undefined;
        loaded.current.dolphin = undefined;
        multiplayerSetVersion(gameId, hash)
            .then((saved) => {
                if (!saved.ok) {
                    logError("versions: the version wasn't saved as the default", new Error(hash));
                }
                noteGameFilesChanged();
            })
            .catch((e) => logError("versions: couldn't make the version the default", e));
    }

    function setDefaultDisc(disc: string) {
        setInfo((was) => (was.versions ? { ...was, versions: { ...was.versions, disc } } : was));
        multiplayerSetDisc(gameId, disc)
            .then((saved) => {
                if (!saved.ok) {
                    logError("versions: the default disc wasn't saved", new Error(disc));
                }
                noteGameFilesChanged();
            })
            .catch((e) => logError("versions: couldn't save the default disc", e));
    }

    function namedVersions(found: PlayInfo) {
        rememberPlayInfo(gameId, found, baseId);
        setInfo((was) => (was.versions && found.versions
            ? {
                ...was,
                labelsNeeded: false,
                versions: { ...found.versions, how: was.versions.how, active: was.versions.active, disc: was.versions.disc }
            }
            : was));
    }

    const chosenVersion = versions?.how === "chosen" ? versions.rows.find((row) => row.hash === versions.active) : undefined;
    const versionLine = chosenVersion && (
        <div style={{ ...modalBodyStyle(), marginBottom: "6px", overflowWrap: "anywhere" }}>
            {t(language, "Version: {{name}}", { name: chosenVersion.name })}
        </div>
    );

    function savedAdapter(chosen: MultiplayerAdapter) {
        rememberPlayAdapter(gameId, chosen);
        setInfo((was) => ({ ...was, playAdapter: chosen }));
    }

    function savedControls(key: ControlsOption, value: string) {
        if (key === "edenProfileAll" || key === "xboxWideAll") {
            rememberForAllGames(key, value);
        }
        else {
            rememberControlsOption(gameId, key, value);
        }
        setInfo((was) => ({ ...was, [key]: value }));
    }

    function savedFakeHdr(key: DolphinOption, value: FakeHdr) {
        rememberFakeHdr(gameId, key, value);
        const field = key === "dolphinFakeHdr" ? "current" : "stream";
        setInfo((was) => (was.fakeHdr ? { ...was, fakeHdr: { ...was.fakeHdr, [field]: value } } : was));
    }

    function setSkipBootLogo(on: boolean) {
        const next: FakeHdr = on ? "on" : "";
        multiplayerSetSkipBootLogo(gameId, next)
            .then((saved) => {
                if (saved.ok) {
                    rememberSkipBootLogo(gameId, next);
                    setInfo((was) => ({ ...was, skipBootLogo: next }));
                }
            })
            .catch((e) => logError("per-game settings: couldn't save Skip Boot Screen", e));
    }

    function savedShaders(shaders: ShadersInfo) {
        rememberShaders(gameId, shaders);
        setInfo((was) => ({ ...was, shaders }));
    }

    let body: ReactNode;
    if (tab === "controls") {
        const builtInLast = info.builtInLastShown && (
            <ToggleRow
                key="builtInLast"
                label={t(language, "Built-In Controller Last")}
                value={info.builtInLast === "on"}
                onChange={(on) => saveOption(gameId, "builtInLast", on ? "on" : "", savedControls)}
                controlled
                focusKey="controls:builtinlast"
                focusFallback={["pgs:tab:controls", "pgs:title"]}
                help={t(language, "help_built_in_last")}
                modalHelp
            />
        );
        if (info.dolphinMappings) {
            const slot = !context ? undefined : context.mode === "stream" ? "stream" : "play";
            body = (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
                    <DolphinMappingsBody
                        language={language}
                        gameId={gameId}
                        slot={slot}
                        initial={context ? undefined : loaded.current.dolphin}
                        onLoaded={context ? undefined : (found) => { loaded.current.dolphin = found; }}
                        onSync={() => {
                            props.launching();
                            close();
                        }}
                    />
                    {builtInLast}
                </div>
            );
        }
        else {
            const sections: ReactNode[] = [];
            const playToo = info.launchable && info.kind === "retroarch";
            const own = OWN_SETTINGS_NOTES[info.swapEmulator ?? ""];
            const rows: ControlsRows = !context ? "both" : context.mode === "stream" ? "stream" : "device";
            if (info.stickShown) {
                sections.push(
                    <StickSection
                        key="stick"
                        language={language}
                        gameId={gameId}
                        play={info.stickDpad ?? ""}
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
                        playToo={playToo || Boolean(own)}
                        ownSettings={Boolean(own)}
                        hasMotion={Boolean(info.motionShown)}
                        rows={rows}
                        onSaved={savedControls}
                    />
                );
            }
            if (info.motionShown && rows !== "stream") {
                sections.push(
                    <ToggleRow
                        key="motion"
                        label={t(language, "Motion Controls")}
                        value={info.motionControls === "on"}
                        onChange={(on) => saveOption(gameId, "motionControls", on ? "on" : "", savedControls)}
                        controlled
                        focusKey="controls:motion"
                        focusFallback={["controls:builtinlast", "pgs:tab:controls", "pgs:title"]}
                        help={t(language, "help_motion_controls")}
                        modalHelp
                    />
                );
            }
            if (builtInLast) {
                sections.push(builtInLast);
            }
            if (info.quitShown) {
                sections.push(
                    <RetroArchQuitHotkey
                        key="quit"
                        language={language}
                        focusKey="controls:quit"
                        modal
                        size={12}
                    />,
                    <RetroArchMenuHotkey
                        key="menu"
                        language={language}
                        focusKey="controls:menu"
                        focusFallback={["controls:quit:confirm", "controls:quit", "pgs:tab:controls", "pgs:title"]}
                        modal
                        size={12}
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
            const overrides = Boolean(info.stickShown || info.swapShown || info.quitShown
                || ((info.taps?.length ?? 0) > 0 && info.kind === "retroarch"));
            body = (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
                    {overrides && (
                        <ControlsSection
                            title={t(language, "Session Overrides")}
                            note={t(language, info.quitShown
                                ? "These apply only to games you launch from CheevoDeck, and only while the game runs. Your RetroArch settings are never changed, except by Quit Combo and Menu Combo, which change RetroArch's own settings for all games."
                                : own ?? "These apply only to games you launch from CheevoDeck, and only while the game runs. Your RetroArch settings are never changed.")}
                        />
                    )}
                    {sections.length ? sections : <div style={modalBodyStyle()}>{t(language, "No control options for this game.")}</div>}
                </div>
            );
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
    else if (tab === "effects") {
        body = (
            <EffectsBody
                language={language}
                gameId={gameId}
                fakeHdr={info.fakeHdr}
                shaders={info.shaders}
                onSaved={savedFakeHdr}
                onShaders={savedShaders}
            />
        );
    }
    else if (tab === "versions" && versions) {
        body = (
            <VersionsBody
                language={language}
                gameId={gameId}
                baseId={baseId}
                versions={versions}
                onNamed={namedVersions}
                allowTemporary={allowTemporary}
                onTabButtons={handleTabButtons}
                onChosen={makeVersionDefault}
                onLaunchNow={(hash) => void launchTemporarily("saved", hash)}
                onLaunchDisc={(disc) => void launchTemporarily("saved", versions.active, disc)}
                onSetDisc={setDefaultDisc}
            />
        );
    }
    else if (tab === "info") {
        body = (
            <InfoBody
                language={language}
                gameId={gameId}
                title={title}
                initial={loaded.current.own}
                onLoaded={(found) => {
                    loaded.current.own = found;
                    setTitle(found.title || props.title);
                }}
            />
        );
    }
    else if (!info.launchable) {
        body = (
            <>
                {versionLine}
                <div style={modalBodyStyle()}>{problemText(language, info.gate ?? "launch_failed", info.detail)}</div>
            </>
        );
    }
    else {
        body = (
            <>
                {info.skipBootLogo !== undefined && (
                    <ToggleRow
                        label={t(language, "Skip Boot Screen")}
                        value={info.skipBootLogo === "on"}
                        onChange={setSkipBootLogo}
                        disabled={!info.bootLogoUsable}
                        controlled
                        focusKey="pgs:toggle:skipBootLogo"
                        focusFallback={["pgs:tab:emulator", "pgs:title"]}
                        help={`${t(language, "help_skip_boot_screen")} ${t(language, "Works with these RetroArch cores: {{cores}}.", { cores: (info.bootLogoCores ?? []).join(", ") })}`}
                        modalHelp
                    />
                )}
                {info.edenProfiles && (
                    <EdenProfileRows
                        language={language}
                        gameId={gameId}
                        profiles={info.edenProfiles}
                        all={info.edenProfileAll ?? ""}
                        own={info.edenProfile ?? ""}
                        onSaved={savedControls}
                    />
                )}
                {info.xboxWideAll !== undefined && (
                    <XboxWideRows
                        language={language}
                        gameId={gameId}
                        all={info.xboxWideAll}
                        own={info.xboxWide ?? ""}
                        stretch={info.xboxStretch === "on"}
                        onSaved={savedControls}
                    />
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px" }}>
                    <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700 }}>{t(language, "Emulators")}</div>
                    <div style={modalBodyStyle()}>
                        {t(language, "Choose which emulators or cores you'd like to use to launch this game.")}
                    </div>
                </div>
                {versionLine}
                <PlayWithBody
                    key={versions?.active ?? ""}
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
                    initialInstalls={loaded.current.installs}
                    onInstallsLoaded={(found) => { loaded.current.installs = found; }}
                    onBusyChange={setPlayWithBusy}
                    onPicked={() => setAsked((was) => was + 1)}
                />
            </>
        );
    }

    return (
        <ModalRoot onCancel={back} onEscKeypress={back}>
            <SnapshotHotkey language={language} />
            {context && <RoomCloser role={context.role} close={close} />}
            <Focusable
                ref={frameRef}
                flow-children="column"
                onButtonDown={context ? undefined : handleTabButtons}
                actionDescriptionMap={context ? undefined : tabLegend}
                scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}
                style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0, minHeight: floor }}
            >
                <HeadingStop focusKey="pgs:title" autoFocus={Boolean(context)} style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, context ? "Controls" : "Per-Game Settings")}
                </HeadingStop>
                <div ref={titleRef} style={{ ...modalBodyStyle(), overflowWrap: "anywhere" }}>{title}</div>
                {!context && (
                    <Focusable flow-children="row" style={{ display: "flex", gap: "6px", marginTop: "4px" }}>
                        {tabs.map((each) => (
                            <SubTabButton
                                key={each}
                                focusKey={`pgs:tab:${each}`}
                                label={t(language, TAB_LABELS[each])}
                                active={tab === each}
                                compact={tabs.length > TABS.length}
                                onClick={() => goToTab(each)}
                                autoFocus={each === firstTab}
                            />
                        ))}
                    </Focusable>
                )}
                <Focusable key={tab} flow-children="column" style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, marginTop: "4px" }}>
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
