import { useLayoutEffect, useRef } from "react";

import { t, type LanguageCode } from "../../locales";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { FocusableItem } from "../ui/FocusableItem";
import { ProgressBar } from "../ui/ProgressBar";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { showPatchCopy } from "./PatchCopyModal";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { achievementBodySize } from "../../utils/scale";
import { achievementUiMetrics } from "../../utils/style";
import { cachedConsoles, loadConsoles } from "../../utils/consoleCatalog";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { showToastAfter } from "../../utils/delayedToast";
import { logError } from "../../utils/errors";
import { BUTTON_SECONDARY } from "../../utils/gamepadButtons";
import { PRESS_TOAST_DELAY_MS } from "../../utils/navSound";
import { usePatchJobs } from "../../utils/patchJobs";
import { type GameHashRow } from "../../api";
import { gameHashRows } from "../../hooks/useGameHashesController";
import type { UiSize } from "../../types";

const KNOWN_LABELS: Record<string, string> = {
    nointro: "NO-INTRO",
    redump: "REDUMP",
    rapatches: "RAPATCHES"
};

const ROWS_INITIAL = 30;
const ROWS_STEP = 30;

function prettyLabel(label: string): string {
    const key = label.trim().toLowerCase();
    return KNOWN_LABELS[key] ?? label.trim().toUpperCase();
}

const BUSY_TEXT: Record<string, string> = {
    download: "Downloading…",
    unpack: "Unpacking…",
    extract: "Unpacking…",
    apply: "Making copy…",
    check: "Checking…",
    check_chd: "Checking…",
    check_rvz: "Checking…",
    convert_chd: "Compressing…",
    convert_rvz: "Compressing…",
    save: "Saving…"
};

type HashesListProps = {
    results: GameHashRow[];
    language: LanguageCode;
    downloadingMd5: string | null;
    onDownloadPatch: (row: GameHashRow) => void;
    gameId: number | null;
    coreGameId: number | null;
    title: string;
    consoleName: string;
    uiSize: UiSize;
    blockPadding: number;
    openFirstKey?: string;
    openAtKey?: string;
    onOpenAtHeld?: () => void;
};

function hashKey(row: GameHashRow): string {
    return `gameoverview:hash:${row.md5}`;
}

async function consoleIdFor(name: string): Promise<number> {
    const consoles = cachedConsoles() ?? await loadConsoles();
    return consoles.find((console) => console.name === name)?.id ?? 0;
}

export function HashesList(props: HashesListProps) {
    const { results, language, downloadingMd5, onDownloadPatch, gameId, coreGameId, title, consoleName, uiSize, blockPadding } = props;
    const jobs = usePatchJobs();
    const openingRef = useRef(false);
    const metrics = achievementUiMetrics(uiSize);
    const bodySize = achievementBodySize(metrics.bodyFontSize);

    const list = useSlidingWindow({
        items: results,
        itemKey: (row) => row.md5,
        focusKeyFor: hashKey,
        windowId: "gameoverview:hashes",
        heightScope: ["gameoverview:hashes", uiSize, bodySize, blockPadding, language].join("|"),
        dynamicLoading: true,
        initialRows: ROWS_INITIAL,
        rowStep: ROWS_STEP,
        prefetchDistance: 4,
        sentinelRootMarginPx: 600,
        resetKey: String(gameId ?? ""),
        openFirst: props.openFirstKey
    });

    const openRequestedRef = useRef<string | undefined>(undefined);
    useLayoutEffect(function openForCaller() {
        const key = props.openAtKey;
        if (!key || openRequestedRef.current === key) {
            return;
        }
        openRequestedRef.current = key;
        list.openAt(key);
    }, [props.openAtKey]);

    const openHeldRef = useRef<string | undefined>(undefined);
    useLayoutEffect(function reportOpenAtHeld() {
        const key = props.openAtKey;
        if (!key || openHeldRef.current === key || !list.mountedItems.some((row) => hashKey(row) === key)) {
            return;
        }
        openHeldRef.current = key;
        props.onOpenAtHeld?.();
    }, [props.openAtKey, list.mountedItems]);

    function openPatchCopy(row: GameHashRow) {
        if (gameId == null || !row.patchUrl) {
            return;
        }
        if (jobs.job && jobs.job.targetMd5 !== row.md5) {
            showToastAfter({ title: t(language, "Make Patched Copy"), body: t(language, "Another patch is still running.") }, PRESS_TOAST_DELAY_MS);
            return;
        }
        if (openingRef.current) {
            return;
        }
        openingRef.current = true;
        const own = results.filter((entry) => !entry.patchUrl);
        const baseRows = own.length > 0 || coreGameId == null || coreGameId === gameId
            ? Promise.resolve(own)
            : gameHashRows(coreGameId)
                .then((core) => core.filter((entry) => !entry.patchUrl))
                .catch((e) => {
                    logError("patch: reading the base game's hashes", e);
                    return [];
                });
        void consoleIdFor(consoleName)
            .then((consoleId) => {
                if (consoleId <= 0) {
                    showToastAfter({ title: t(language, "Make Patched Copy"), body: t(language, "This patch can't be opened here.") }, PRESS_TOAST_DELAY_MS);
                    return;
                }
                const discSet = results.filter((entry) => entry.patchUrl && entry.patchUrl === row.patchUrl).map((entry) => entry.name);
                showPatchCopy({
                    language, gameId, consoleId, title, row,
                    discSet,
                    bases: baseRows.then((rows) => rows.map((entry) => ({ md5: entry.md5, name: entry.name })))
                });
            })
            .catch((e) => logError("patch: opening Make Patched Copy", e))
            .finally(() => {
                openingRef.current = false;
            });
    }

    const glyphs = getCurrentControllerGlyphStyle();
    const hints: ButtonHint[] = [
        { button: "a", label: t(language, "Download") },
        { button: "x", label: t(language, "Make Patched Copy") }
    ];

    return (
        <SlidingWindowRows list={list}>
            {list.mountedItems.map((row, index) => {
                const at = list.start + index;
                const job = jobs.job && jobs.job.targetMd5 === row.md5 ? jobs.job : null;
                const downloading = downloadingMd5 === row.md5;
                const busyText = job
                    ? t(language, BUSY_TEXT[job.step] ?? "Saving…")
                    : downloading ? t(language, "Downloading…") : null;
                const chips = row.labels.map(prettyLabel);
                if (row.patchUrl && !row.labels.some((label) => label.trim().toLowerCase() === "rapatches")) {
                    chips.push(t(language, "Patch"));
                }
                return (
                    <FocusableItem
                        key={row.md5}
                        focusKey={hashKey(row)}
                        focusFallback={[
                            ...(results[at + 1] ? [hashKey(results[at + 1])] : []),
                            ...(results[at - 1] ? [hashKey(results[at - 1])] : []),
                            "gameoverview:subtab:hashes"
                        ]}
                        bottomSeparator="none"
                        outerStyle={{ width: "100%", minWidth: 0 }}
                        onClick={row.patchUrl ? () => onDownloadPatch(row) : undefined}
                        onButtonDown={row.patchUrl
                            ? (evt) => {
                                if (evt?.detail?.button === BUTTON_SECONDARY) {
                                    openPatchCopy(row);
                                }
                            }
                            : undefined}
                        onGamepadFocus={() => list.onItemFocus(at)}
                        onGamepadDirection={list.guardTopRow(at)}
                    >
                        <div
                            style={{
                                width: "100%",
                                boxSizing: "border-box",
                                display: "flex",
                                flexDirection: "column",
                                gap: `${metrics.contentGap}px`,
                                padding: `${blockPadding}px 0`,
                                minWidth: 0,
                                textAlign: "left"
                            }}
                        >
                            <div
                                style={{
                                    fontWeight: 700,
                                    fontSize: `${metrics.titleFontSize}px`,
                                    lineHeight: metrics.titleLineHeight,
                                    wordBreak: row.name ? "break-word" : "break-all",
                                    fontFamily: row.name ? undefined : "monospace"
                                }}
                            >
                                {row.name || row.md5}
                            </div>
                            <div
                                style={{
                                    display: "flex",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    gap: "6px",
                                    fontSize: `${bodySize}px`,
                                    lineHeight: metrics.bodyLineHeight,
                                    minWidth: 0
                                }}
                            >
                                {row.name && (
                                    <span style={{ fontFamily: "monospace", opacity: 0.82, wordBreak: "break-all" }}>{row.md5}</span>
                                )}
                                {busyText === null && chips.map((chip, at) => (
                                    <span
                                        key={`${chip}:${at}`}
                                        style={{
                                            fontSize: `${Math.round(bodySize * 0.85)}px`,
                                            lineHeight: 1,
                                            fontWeight: 800,
                                            padding: "2px 6px",
                                            borderRadius: "8px",
                                            background: "rgba(56, 189, 248, 0.18)",
                                            border: "1px solid rgba(56, 189, 248, 0.45)",
                                            color: "#38bdf8"
                                        }}
                                    >
                                        {chip}
                                    </span>
                                ))}
                                {busyText !== null && <span style={{ color: "#7dd3fc", fontWeight: 600 }}>{busyText}</span>}
                            </div>
                            {busyText !== null && (
                                <ProgressBar fraction={job && job.pct != null && job.step !== "check" ? job.pct / 100 : null} />
                            )}
                            {row.patchUrl && <ButtonHints style={glyphs} hints={hints} dense />}
                        </div>
                    </FocusableItem>
                );
            })}
        </SlidingWindowRows>
    );
}
