import { DialogButton, Focusable } from "@decky/ui";
import { useEffect, useMemo, useState } from "react";

import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import type { GameVersions, PlayInfo } from "../../types";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { logError } from "../../utils/errors";
import { BUTTON_OPTIONS } from "../../utils/gamepadButtons";
import { fetchVersionNames } from "../../utils/playInfoCache";
import { modalSize } from "../../utils/scale";
import { achievementGreen, modalBodyStyle } from "../../utils/style";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { FocusableItem } from "../ui/FocusableItem";
import { FocusTarget } from "../ui/FocusTarget";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";

const ROWS_INITIAL = 30;
const ROWS_STEP = 30;
const NAV_ENTER_MAINTAIN_Y = 3;

type VersionRow = GameVersions["rows"][number];

export function hasDiscSet(versions: GameVersions): boolean {
    return versions.rows.some((row) => (row.discs?.length ?? 0) >= 2);
}

function discName(language: LanguageCode, optical: boolean, disc: string): string {
    return optical ? t(language, "Disc {{disc}}", { disc }) : t(language, "Disk {{disc}}", { disc });
}

function DiscLine(props: { language: LanguageCode; optical: boolean; discs: { label: string; have: boolean }[] }) {
    const { language, optical } = props;
    return (
        <div style={{ ...modalBodyStyle(), marginTop: "2px", display: "flex", flexWrap: "wrap", columnGap: "12px" }}>
            {props.discs.map((disc) => (
                <span key={disc.label} style={disc.have ? undefined : { opacity: 0.6 }}>
                    {disc.have
                        ? `${discName(language, optical, disc.label)} ✓`
                        : `${optical
                            ? t(language, "Disc {{disc}} missing", { disc: disc.label })
                            : t(language, "Disk {{disc}} missing", { disc: disc.label })} ✗`}
                </span>
            ))}
        </div>
    );
}

export function useVersionLabels(gameId: number, current: GameVersions, onNamed?: (info: PlayInfo) => void,
    baseId: number | null = null): GameVersions {
    const [named, setNamed] = useState<GameVersions | null>(null);
    useEffect(() => {
        if (current.labelsKnown || current.count < 2) {
            return;
        }
        let alive = true;
        fetchVersionNames(gameId, baseId)
            .then((found) => {
                if (alive && found?.versions) {
                    setNamed(found.versions);
                    onNamed?.(found);
                }
            })
            .catch((e) => logError("versions: couldn't read RetroAchievements' names", e));
        return () => {
            alive = false;
        };
    }, [gameId]);
    return useMemo(() => {
        if (named === null || current.labelsKnown) {
            return current;
        }
        const byHash = new Map(named.rows.map((row) => [row.hash, row]));
        return {
            ...current,
            labelsKnown: named.labelsKnown,
            rows: current.rows.map((row) => byHash.get(row.hash) ?? row)
        };
    }, [current, named]);
}

type VersionListProps = {
    language: LanguageCode;
    gameId: number;
    rows: VersionRow[];
    keyPrefix: string;
    optical: boolean;
    chosen: string | null;
    hints: ButtonHint[];
    onPress: (row: VersionRow) => void;
    onButtonDown?: (row: VersionRow, evt: { detail?: { button?: number } }) => void;
    fallbackTail: string[];
};

export function VersionList(props: VersionListProps) {
    const { language, gameId, rows, keyPrefix, chosen, hints } = props;
    const list = useSlidingWindow({
        items: rows,
        itemKey: (row) => row.hash,
        focusKeyFor: (row) => `${keyPrefix}:${row.hash}`,
        windowId: `${keyPrefix}:list`,
        heightScope: [`${keyPrefix}:list`, language].join("|"),
        dynamicLoading: true,
        initialRows: ROWS_INITIAL,
        rowStep: ROWS_STEP,
        fullSteps: true,
        prefetchDistance: 4,
        sentinelRootMarginPx: 600,
        resetKey: String(gameId)
    });
    const glyphs = getCurrentControllerGlyphStyle();

    return (
        <Focusable
            flow-children="column"
            resetNavOnEntry
            navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
            style={{ display: "flex", flexDirection: "column", gap: "6px" }}
        >
            <SlidingWindowRows list={list}>
                {list.mountedItems.map((row, index) => {
                    const at = list.start + index;
                    const picked = row.hash === chosen;
                    const notes = [
                        row.patched ? t(language, "RA Patched") : "",
                        picked ? t(language, "Default") : "",
                        row.launchable === false ? t(language, "Won't work") : ""
                    ].filter(Boolean);
                    const next = rows[at + 1];
                    const previous = rows[at - 1];
                    return (
                        <FocusableItem
                            key={row.hash}
                            outerStyle={{ width: "100%", minWidth: 0 }}
                            focusKey={`${keyPrefix}:${row.hash}`}
                            focusFallback={[
                                ...(next ? [`${keyPrefix}:${next.hash}`] : []),
                                ...(previous ? [`${keyPrefix}:${previous.hash}`] : []),
                                ...props.fallbackTail
                            ]}
                            onClick={() => props.onPress(row)}
                            onButtonDown={props.onButtonDown ? (evt) => props.onButtonDown?.(row, evt) : undefined}
                            onGamepadFocus={() => list.onItemFocus(at)}
                            onGamepadDirection={list.guardTopRow(at)}
                        >
                            <div style={{ width: "100%", display: "flex", flexDirection: "column", textAlign: "left" }}>
                                <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                                    <span style={{ fontSize: `${modalSize(15)}px`, fontWeight: picked ? 700 : 500, minWidth: 0, flex: 1, overflowWrap: "anywhere" }}>
                                        {row.name}
                                    </span>
                                    {picked && <span style={{ color: achievementGreen, flexShrink: 0 }}>{"✔"}</span>}
                                </div>
                                {(row.discs?.length ?? 0) >= 2 && (
                                    <DiscLine language={language} optical={props.optical} discs={row.discs ?? []} />
                                )}
                                {notes.length > 0 && (
                                    <div style={{ ...modalBodyStyle(), marginTop: "2px" }}>{notes.join(" • ")}</div>
                                )}
                                {hints.length > 0 && (
                                    <div style={{ marginTop: "4px" }}>
                                        <ButtonHints style={glyphs} hints={hints} dense />
                                    </div>
                                )}
                            </div>
                        </FocusableItem>
                    );
                })}
            </SlidingWindowRows>
        </Focusable>
    );
}

type VersionsBodyProps = {
    language: LanguageCode;
    gameId: number;
    baseId: number | null;
    versions: GameVersions;
    onNamed: (info: PlayInfo) => void;
    allowTemporary: boolean;
    onTabButtons: (evt: { detail?: { button?: number } }) => void;
    onChosen: (hash: string) => void;
    onLaunchNow: (hash: string) => void;
    onLaunchDisc: (disc: string) => void;
    onSetDisc: (disc: string) => void;
};

export function VersionsBody(props: VersionsBodyProps) {
    const { language, gameId, allowTemporary } = props;
    const versions = useVersionLabels(gameId, props.versions, props.onNamed, props.baseId);
    const choosing = versions.count >= 2;
    const chosen = versions.how === "chosen" || !choosing ? versions.active : null;
    const optical = versions.optical ?? true;
    const startRow = choosing && versions.how !== "chosen" ? undefined : versions.rows.find((row) => row.hash === versions.active);
    const starts = startRow?.starts ?? [];
    const startDisc = versions.disc && starts.includes(versions.disc) ? versions.disc : starts[0];
    const lastRow = versions.rows[versions.rows.length - 1];

    function pressButton(row: VersionRow, evt: { detail?: { button?: number } }) {
        if (evt?.detail?.button === BUTTON_OPTIONS) {
            if (!choosing) {
                return;
            }
            if (allowTemporary) {
                props.onLaunchNow(row.hash);
            }
            return;
        }
        props.onTabButtons(evt);
    }

    function pressDisc(disc: string, evt: { detail?: { button?: number } }) {
        if (evt?.detail?.button === BUTTON_OPTIONS) {
            if (allowTemporary) {
                props.onLaunchDisc(disc);
            }
            return;
        }
        props.onTabButtons(evt);
    }

    const glyphs = getCurrentControllerGlyphStyle();
    const discHints: ButtonHint[] = allowTemporary
        ? [{ button: "a", label: t(language, "Make Default") }, { button: "y", label: t(language, "Launch Now") }]
        : [{ button: "a", label: t(language, "Make Default") }];

    let hints: ButtonHint[] = [];
    if (choosing) {
        hints = allowTemporary
            ? [{ button: "a", label: t(language, "Make Default") }, { button: "y", label: t(language, "Launch Now") }]
            : [{ button: "a", label: t(language, "Make Default") }];
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            {choosing && (
                <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>{t(language, "Choose a version to launch by default")}</div>
            )}
            <VersionList
                language={language}
                gameId={gameId}
                rows={versions.rows}
                keyPrefix="versions"
                optical={optical}
                chosen={chosen}
                hints={hints}
                onPress={(row) => {
                    if (choosing) {
                        props.onChosen(row.hash);
                    }
                }}
                onButtonDown={pressButton}
                fallbackTail={["pgs:tab:versions", "pgs:title"]}
            />
            {startRow?.playlist && (startRow.discs?.length ?? 0) >= 2 && (
                <div style={modalBodyStyle()}>
                    {optical
                        ? t(language, "This game's discs are organized by an m3u playlist, so switching discs is managed in the emulator. You switch discs here only when the game does not have an m3u playlist.")
                        : t(language, "This game's disks are organized by an m3u playlist, so switching disks is managed in the emulator. You switch disks here only when the game does not have an m3u playlist.")}
                </div>
            )}
            {starts.length >= 2 && (
                <>
                    <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>
                        {optical
                            ? t(language, "Select which disc you would like the Play button to launch, as well as for Play Together multiplayer modes.")
                            : t(language, "Select which disk you would like the Play button to launch, as well as for Play Together multiplayer modes.")}
                    </div>
                    <Focusable flow-children="row" style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        {starts.map((disc, at) => (
                            <FocusTarget
                                key={disc}
                                focusKey={`versions:disc:${disc}`}
                                focusFallback={[
                                    ...(starts[at + 1] ? [`versions:disc:${starts[at + 1]}`] : []),
                                    ...(starts[at - 1] ? [`versions:disc:${starts[at - 1]}`] : []),
                                    ...(lastRow ? [`versions:${lastRow.hash}`] : []),
                                    "pgs:tab:versions"
                                ]}
                            >
                                <DialogButton
                                    style={{ width: "auto", minWidth: 0, padding: "6px 14px" }}
                                    onClick={() => props.onSetDisc(disc)}
                                    onButtonDown={(evt: { detail?: { button?: number } }) => pressDisc(disc, evt)}
                                >
                                    {discName(language, optical, disc)}
                                    <span style={{ display: "inline-block", width: "1.4em", textAlign: "right", color: achievementGreen }}>
                                        {disc === startDisc ? "✔" : ""}
                                    </span>
                                </DialogButton>
                            </FocusTarget>
                        ))}
                    </Focusable>
                    <ButtonHints style={glyphs} hints={discHints} dense />
                </>
            )}
        </div>
    );
}
