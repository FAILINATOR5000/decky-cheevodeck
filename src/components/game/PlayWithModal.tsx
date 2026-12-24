import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { multiplayerPlayChoices, multiplayerSavePlayPick, type PlayInstallRow } from "../../api";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import type { PlayChoices, PlayPick } from "../../types";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { BUTTON_OPTIONS } from "../../utils/gamepadButtons";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { achievementGreen, modalBodyStyle, warnAmber } from "../../utils/style";
import { CoreInstallLine, useCoreInstalls } from "../emulators/CoreInstall";
import { InstallRowLine, useInstallRows } from "../emulators/InstallRows";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { FocusableItem } from "../ui/FocusableItem";
import { InlineSpinner } from "../ui/InlineSpinner";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const ROWS_INITIAL = 30;
const ROWS_STEP = 30;
const NAV_ENTER_MAINTAIN_Y = 3;

type PlayWithProps = {
    language: LanguageCode;
    gameId: number;
    purpose: "launch" | "set";
    close: () => void;
};

type PlayWithBodyProps = {
    language: LanguageCode;
    gameId: number;
    purpose: "launch" | "set";
    onUnavailable: () => void;
    allowTemporary: boolean;
    onTabButtons?: (evt: { detail?: { button?: number } }) => void;
    autoFocusChosen: boolean;
    onLaunchTemporarily?: (pick: PlayPick | null) => void;
    footer?: ReactNode;
    initial?: PlayChoices;
    onLoaded?: (choices: PlayChoices) => void;
    initialInstalls?: PlayInstallRow[];
    onInstallsLoaded?: (installs: PlayInstallRow[]) => void;
    onBusyChange?: (busy: boolean) => void;
    onPicked?: () => void;
};

type Row =
    | { kind: "heading"; key: string; label: string }
    | { kind: "choice"; key: string; label: string; pick: PlayPick | null; mark?: string; note?: string; warn?: string; needs?: PlayInstallRow }
    | { kind: "missing"; key: string; label: string; core: string; mark?: string }
    | { kind: "install"; key: string; label: string; entry: PlayInstallRow; mark?: string; note?: string };

function samePick(a: PlayPick | null, b: PlayPick | null): boolean {
    if (a === null) {
        return b === null;
    }
    return b !== null && a.appid === b.appid && a.core === b.core;
}

function rowsOf(language: LanguageCode, choices: PlayChoices, installs: PlayInstallRow[]): Row[] {
    const own = choices.shortcuts;
    const rows: Row[] = [];
    if (own.length === 1) {
        rows.push({ kind: "choice", key: "own", pick: null,
            label: t(language, "Your shortcut ({{emulator}})", { emulator: own[0].detail }) });
    }
    else if (own.length > 1) {
        rows.push({ kind: "heading", key: "heading:shortcuts", label: t(language, "Your shortcuts") });
        for (const row of own) {
            rows.push({
                kind: "choice",
                key: `own:${row.appid}`,
                label: `${row.name} (${row.detail})`,
                pick: row.default ? null : { appid: row.appid, kind: row.kind, core: "" },
                mark: row.default ? t(language, "Default") : undefined
            });
        }
    }
    else if (choices.recommended) {
        rows.push({ kind: "choice", key: "recommended", pick: null,
            label: t(language, "{{emulator}} (Recommended)", { emulator: choices.recommended }) });
    }
    const retroArch = choices.retroArch && (installs.find((row) => row.kind === "retroarch") ?? choices.retroArch);
    if (retroArch || choices.cores.length > 0 || choices.missing.length > 0) {
        const recommended = choices.recommendedCore;
        const onCore = choices.saved !== null && choices.saved.kind === "retroarch" && choices.saved.core !== "";
        const mark = (core: string) => (core === recommended && onCore ? t(language, "Recommended") : undefined);
        const installed: Row[] = choices.cores.map((row) => ({
            kind: "choice",
            key: `core:${row.core}`,
            label: row.label,
            pick: { appid: row.appid, kind: row.kind, core: row.core },
            mark: mark(row.core),
            needs: retroArch ?? undefined
        }));
        const missing: Row[] = choices.missing.map((row) => ({
            kind: "missing", key: `core:${row.core}`, label: row.name, core: row.core, mark: mark(row.core)
        }));
        const first = (row: Row) => row.key === `core:${recommended}`;
        rows.push({ kind: "heading", key: "heading:retroarch", label: "RetroArch" });
        if (retroArch) {
            rows.push({ kind: "install", key: "retroarch:install", label: retroArch.label, entry: retroArch });
        }
        const rest = [...installed, ...missing].filter((row) => !first(row))
            .sort((a, b) => a.label.localeCompare(b.label));
        rows.push(...installed.filter(first), ...missing.filter(first), ...rest);
    }
    const standaloneInstalls = installs.filter((row) => row.kind !== "retroarch");
    if (choices.standalones.length > 0 || standaloneInstalls.length > 0) {
        rows.push({ kind: "heading", key: "heading:standalone", label: t(language, "Standalone") });
        for (const row of choices.standalones) {
            rows.push({
                kind: "choice",
                key: `standalone:${row.appid}`,
                label: row.label,
                pick: { appid: row.appid, kind: row.kind, core: "" },
                note: row.noAchievements ? t(language, "No achievements") : undefined,
                warn: row.gone ? t(language, "{{emulator}} isn't installed", { emulator: row.label }) : undefined
            });
        }
        for (const row of standaloneInstalls) {
            rows.push({
                kind: "install",
                key: `standalone:install:${row.kind}:${row.via}`,
                label: row.label,
                entry: row,
                note: row.noAchievements ? t(language, "No achievements") : undefined
            });
        }
    }
    return rows;
}

const NO_ROWS: Row[] = [];
const NO_INSTALLS: PlayInstallRow[] = [];

export function PlayWithBody(props: PlayWithBodyProps) {
    const { language, gameId, purpose, allowTemporary, autoFocusChosen } = props;
    const [choices, setChoices] = useState<PlayChoices | null>(props.initial ?? null);
    const current = choices === null ? null : choices.saved;

    function load(closeOnFailure: boolean) {
        multiplayerPlayChoices(gameId)
            .then((found) => {
                if (found.ok) {
                    setChoices(found);
                }
                else if (closeOnFailure) {
                    props.onUnavailable();
                }
            })
            .catch((e) => logError("play: listing what can play this game", e));
    }

    const [slow, setSlow] = useState(false);
    useEffect(() => {
        load(true);
        const timer = window.setTimeout(() => setSlow(true), 500);
        return () => window.clearTimeout(timer);
    }, []);

    const [settled, setSettled] = useState(props.initial !== undefined);
    useEffect(() => {
        if (choices === null || settled) {
            return;
        }
        const frame = window.requestAnimationFrame(() => setSettled(true));
        return () => window.cancelAnimationFrame(frame);
    }, [choices]);

    useEffect(() => {
        if (choices !== null) {
            props.onLoaded?.(choices);
        }
    }, [choices]);

    const installs = useCoreInstalls(() => load(false));
    const emulatorInstalls = useInstallRows({
        language,
        mode: "play",
        gameId,
        ready: choices !== null,
        initial: props.initialInstalls,
        onLoaded: props.onInstallsLoaded
    });

    useEffect(() => {
        props.onBusyChange?.(emulatorInstalls.adding);
    }, [emulatorInstalls.adding]);
    useEffect(() => () => props.onBusyChange?.(false), []);

    const [landKey, setLandKey] = useState<string | null>(null);
    const [pressedInstall, setPressedInstall] = useState(false);

    const rows = useMemo(() => (choices === null ? NO_ROWS : rowsOf(language, choices, emulatorInstalls.rows)),
        [language, choices, emulatorInstalls.rows]);
    const list = useSlidingWindow({
        items: rows,
        itemKey: (row) => row.key,
        focusKeyFor: (row) => `playwith:${row.key}`,
        windowId: "playwith:list",
        heightScope: ["playwith:list", language].join("|"),
        dynamicLoading: true,
        initialRows: ROWS_INITIAL,
        rowStep: ROWS_STEP,
        fullSteps: true,
        prefetchDistance: 4,
        sentinelRootMarginPx: 600,
        resetKey: String(gameId)
    });

    function makeDefault(pick: PlayPick | null) {
        multiplayerSavePlayPick(gameId, "play", pick)
            .then(() => props.onPicked?.())
            .catch((e) => logError("play: making the default", e));
        setChoices((was) => (was === null ? was : { ...was, saved: pick, savedMissing: false }));
    }

    async function added(pick: PlayPick | null) {
        if (pick !== null) {
            await multiplayerSavePlayPick(gameId, "play", pick);
        }
        props.onPicked?.();
        const answer = await multiplayerPlayChoices(gameId);
        if (!answer.ok) {
            return undefined;
        }
        const found = pick === null || pick.kind === "retroarch" ? { ...answer, retroArch: null } : answer;
        const choiceRows = rowsOf(language, found, NO_INSTALLS).filter((row) => row.kind === "choice");
        const landing = choiceRows.find((row) => row.kind === "choice" && samePick(found.saved, row.pick)) ?? choiceRows[0];
        return () => {
            setChoices(found);
            setLandKey(landing ? landing.key : null);
        };
    }

    function pressRow(row: Row) {
        if (row.kind === "install") {
            if (emulatorInstalls.adding) {
                return;
            }
            setPressedInstall(true);
            setLandKey(null);
            emulatorInstalls.press(row.entry, (appid) => added(row.entry.kind === "retroarch" ? null
                : { appid, kind: row.entry.kind, core: "" }));
        }
        else if (emulatorInstalls.adding) {
            return;
        }
        else if (row.kind === "choice" && row.needs && row.pick) {
            const { kind, core } = row.pick;
            setPressedInstall(true);
            setLandKey(null);
            emulatorInstalls.press(row.needs, (appid) => added({ appid, kind, core }));
        }
        else if (row.kind === "choice") {
            makeDefault(row.pick);
        }
        else if (row.kind === "missing") {
            void installs.install(row.core);
        }
    }

    function pressButton(row: Row, evt: { detail?: { button?: number } }) {
        if (emulatorInstalls.adding) {
            return;
        }
        if (evt?.detail?.button === BUTTON_OPTIONS && row.kind === "choice" && purpose === "launch") {
            if (allowTemporary && !row.needs) {
                props.onLaunchTemporarily?.(row.pick);
            }
            return;
        }
        props.onTabButtons?.(evt);
    }

    const hints: ButtonHint[] = purpose === "launch" && allowTemporary
        ? [{ button: "a", label: t(language, "Make Default") }, { button: "y", label: t(language, "Launch As (Temporarily)") }]
        : [{ button: "a", label: t(language, "Make Default") }];
    const glyphs = getCurrentControllerGlyphStyle();

    return (
        <>
            {choices === null && slow && (
                <div style={{ marginBottom: "8px" }}>
                    <InlineSpinner label={t(language, "Loading...")} />
                </div>
            )}
            {choices?.savedMissing && !(choices.saved && emulatorInstalls.wasAdded(choices.saved.appid)) && (
                <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1, marginBottom: "6px" }}>
                    {t(language, "Your saved pick is missing, so the usual choice runs.")}
                </div>
            )}
            <Focusable
                flow-children="column"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                style={{ display: "flex", flexDirection: "column", gap: "6px" }}
            >
                <SlidingWindowRows list={list}>
                    {list.mountedItems.map((row, index) => {
                        const at = list.start + index;
                        if (row.kind === "heading") {
                            return (
                                <div key={row.key} style={{ ...modalBodyStyle(), fontWeight: 700, marginTop: "6px" }}>
                                    {row.label}
                                </div>
                            );
                        }
                        const chosen = row.kind === "choice" && samePick(current, row.pick);
                        return (
                            <FocusableItem
                                key={row.key}
                                outerStyle={{ width: "100%", minWidth: 0 }}
                                focusKey={`playwith:${row.key}`}
                                onClick={() => pressRow(row)}
                                onButtonDown={props.onTabButtons || (row.kind === "choice" && purpose === "launch")
                                    ? (evt) => pressButton(row, evt)
                                    : undefined}
                                onGamepadFocus={() => list.onItemFocus(at)}
                                onGamepadDirection={list.guardTopRow(at)}
                                autoFocus={emulatorInstalls.adding ? false
                                    : landKey !== null ? row.key === landKey : autoFocusChosen && chosen && !pressedInstall}
                            >
                                <div style={{ width: "100%", display: "flex", flexDirection: "column", textAlign: "left" }}>
                                    <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                                        <span style={{ fontSize: `${modalSize(15)}px`, fontWeight: chosen ? 700 : 500, minWidth: 0, flex: 1 }}>
                                            {row.label}
                                        </span>
                                        {(row.kind === "choice" || row.kind === "install") && row.note && <span style={{ ...modalBodyStyle(), flexShrink: 0 }}>{row.note}</span>}
                                        {row.mark && <span style={{ ...modalBodyStyle(), flexShrink: 0 }}>{row.mark}</span>}
                                        {chosen && <span style={{ color: achievementGreen, flexShrink: 0 }}>{"✔"}</span>}
                                    </div>
                                    {row.kind === "choice" && row.warn && (
                                        <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1, marginTop: "4px" }}>{row.warn}</div>
                                    )}
                                    {row.kind === "choice" && (
                                        <div style={{ marginTop: "4px" }}>
                                            <ButtonHints style={glyphs} hints={row.needs ? hints.slice(0, 1) : hints} dense />
                                        </div>
                                    )}
                                    {row.kind === "missing" && (
                                        <CoreInstallLine language={language} state={installs.states[row.core]} fontSize={modalSize(12)} />
                                    )}
                                    {row.kind === "install" && (
                                        <InstallRowLine
                                            language={language}
                                            row={row.entry}
                                            state={emulatorInstalls.stateOf(row.entry)}
                                            fontSize={modalSize(12)}
                                        />
                                    )}
                                </div>
                            </FocusableItem>
                        );
                    })}
                </SlidingWindowRows>
            </Focusable>
            {choices !== null && settled && (
                <>
                    <div style={{ ...modalBodyStyle(), marginTop: "10px" }}>
                        {t(language, "Saves don't carry over between emulators, and RetroArch may keep a separate save for each core, although most RetroArch cores work perfectly fine with the same save.")}
                    </div>
                    {choices?.clockSwitchSafe && (
                        <div style={{ ...modalBodyStyle(), marginTop: "6px" }}>
                            {t(language, "Switching between Gambatte and SameBoy is safe for this game: CheevoDeck converts its clock when it launches it. Launching it outside CheevoDeck doesn't.")}
                        </div>
                    )}
                    {props.footer}
                </>
            )}
        </>
    );
}

function PlayWithModal(props: PlayWithProps) {
    const { language, gameId, purpose, close } = props;
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: purpose === "set" ? "4px" : "8px" }}>
                    {t(language, "Play With…")}
                </div>
                {purpose === "set" && (
                    <div style={{ ...modalBodyStyle(), marginBottom: "8px" }}>
                        {t(language, "Stream Play launches your game the same way the Play button does, so the default you make here is the Play button's default too.")}
                    </div>
                )}
                <PlayWithBody
                    language={language}
                    gameId={gameId}
                    purpose={purpose}
                    onUnavailable={close}
                    allowTemporary={false}
                    autoFocusChosen
                    footer={(
                        <Focusable style={{ display: "flex", justifyContent: "flex-end", marginTop: "12px" }} flow-children="row">
                            <DialogButton onClick={close}>{t(language, "Close")}</DialogButton>
                        </Focusable>
                    )}
                />
            </Focusable>
        </ModalRoot>
    );
}

export function showPlayWith(options: Omit<PlayWithProps, "close">) {
    showManagedModal((close) => <PlayWithModal {...options} close={close} />);
}
