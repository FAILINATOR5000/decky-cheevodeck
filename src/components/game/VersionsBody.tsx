import { Focusable } from "@decky/ui";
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
import { SlidingWindowRows } from "../ui/SlidingWindowRows";

const ROWS_INITIAL = 30;
const ROWS_STEP = 30;
const NAV_ENTER_MAINTAIN_Y = 3;

type VersionRow = GameVersions["rows"][number];

export function useVersionLabels(gameId: number, current: GameVersions, onNamed?: (info: PlayInfo) => void): GameVersions {
    const [named, setNamed] = useState<GameVersions | null>(null);
    useEffect(() => {
        if (current.labelsKnown) {
            return;
        }
        let alive = true;
        fetchVersionNames(gameId)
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
    versions: GameVersions;
    onNamed: (info: PlayInfo) => void;
    allowTemporary: boolean;
    onTabButtons: (evt: { detail?: { button?: number } }) => void;
    onChosen: (hash: string) => void;
    onLaunchNow: (hash: string) => void;
};

export function VersionsBody(props: VersionsBodyProps) {
    const { language, gameId, allowTemporary } = props;
    const versions = useVersionLabels(gameId, props.versions, props.onNamed);
    const chosen = versions.how === "chosen" ? versions.active : null;

    function pressButton(row: VersionRow, evt: { detail?: { button?: number } }) {
        if (evt?.detail?.button === BUTTON_OPTIONS) {
            if (allowTemporary) {
                props.onLaunchNow(row.hash);
            }
            return;
        }
        props.onTabButtons(evt);
    }

    const hints: ButtonHint[] = allowTemporary
        ? [{ button: "a", label: t(language, "Make Default") }, { button: "y", label: t(language, "Launch Now") }]
        : [{ button: "a", label: t(language, "Make Default") }];

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>{t(language, "Choose a version to launch by default")}</div>
            <VersionList
                language={language}
                gameId={gameId}
                rows={versions.rows}
                keyPrefix="versions"
                chosen={chosen}
                hints={hints}
                onPress={(row) => props.onChosen(row.hash)}
                onButtonDown={pressButton}
                fallbackTail={["pgs:tab:versions", "pgs:title"]}
            />
        </div>
    );
}
