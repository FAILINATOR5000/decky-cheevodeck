import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DialogButton, Focusable, ModalRoot, TextField } from "@decky/ui";
import {
    getCheevoCheckLastSystemId,
    getSetConsoleList,
    prefetchGameIcons,
    saveCheevoCheckLastSystemId
} from "../../api";
import { useResilientGameIcon } from "../../hooks/useResilientGameIcon";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { useModalBack } from "../../hooks/useModalBack";
import { useModalFloor } from "../../hooks/useModalFloor";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { SetMosaicSquare, type SetMosaicEntry } from "../mastery/SetMosaicBanner";
import { allNonRa, KindFilterButton, rowsOfKind } from "./KindFilterButton";
import { AllSystemsIcon } from "./PickerConsoleRow";
import { consolesWithoutRecent, RecentConsoleSection, resolveRecentConsole } from "./RecentConsoleSection";
import { FadeImage } from "../ui/FadeImage";
import { FocusableItem } from "../ui/FocusableItem";
import { NonRaTag } from "../ui/NonRaTag";
import { t, type LanguageCode } from "../../locales";
import type { CheevoCheckBrowseRow, CheevoCheckListKind, GameKindFilter } from "../../types";
import { MOSAIC_TILES, todaysAllSystemsGames } from "../../utils/allSystemsMosaic";
import { logError } from "../../utils/errors";
import { isGameId, isNonRaGame } from "../../utils/raGame";
import { readMyGames, useMyGames } from "../../utils/myGames";
import { modalBodyStyle, smallTextStyle, compactButtonStyle, FADE_IN_KEYFRAMES } from "../../utils/style";
import { getCurrentModalScale, modalSize } from "../../utils/scale";
import { searchKey } from "../../utils/searchText";
import { OWN_SYSTEM_ICONS } from "../../utils/systemIcons";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { SaveOnStart } from "../ui/SaveOnStart";

export type CheevoCheckGamesModalProps = {
    language: LanguageCode;
    showIcons: boolean;
    kind: CheevoCheckListKind;
    rows: CheevoCheckBrowseRow[];
    onPick: (gameId: number) => void;
    onWebSearch: (title: string) => void;
    close: () => void;
    multi?: {
        max: number;
        onFull: (row: CheevoCheckBrowseRow) => void;
        onDone: (gameIds: number[]) => void;
    };
    recentGames?: boolean;
};

type Step = "console" | "games";

type SystemGroup = {
    id: number;
    name: string;
    count: number;
};

const ALL_CONSOLES_ID = -1;
const RECENT_ID = -2;

const NO_IDS: number[] = [];
const NO_ENTRIES: SetMosaicEntry[] = [];

type Mosaics = { recent: SetMosaicEntry[]; all: SetMosaicEntry[] };

function mosaicEntry(game: { gameId: number; imageIcon: string }): SetMosaicEntry {
    return { gameId: game.gameId, imageIcon: game.imageIcon || null };
}

const INITIAL_ROWS = 40;
const ROW_STEP = 40;
const ROW_LOAD_AHEAD = 12;
const SENTINEL_ROOT_MARGIN_PX = 600;
const NAV_ENTER_MAINTAIN_Y = 3;

const VERIFY_HEADINGS: Record<string, string> = {
    verified: "Verified",
    raFull: "Recognized — Full Hash",
    raPartial: "Recognized — Partial Hash",
    mismatch: "Doesn't Match Its Name",
    unrecognised: "Not Recognized",
    unverifiable: "Can't Verify"
};

function headingKey(kind: CheevoCheckListKind): string {
    if (kind === "supported") {
        return "Supported Games";
    }
    if (kind === "noAchievements") {
        return "No Achievements";
    }
    if (kind === "unsupported") {
        return "Unsupported Files";
    }
    if (kind === "failed") {
        return "Couldn't Scan";
    }
    if (kind === "archiveMismatch") {
        return "Archive Name Mismatches";
    }
    return VERIFY_HEADINGS[kind] ?? "Verified";
}

export function CheevoCheckGamesModal(props: CheevoCheckGamesModalProps) {
    const { language, showIcons, kind, rows, onPick, onWebSearch, multi } = props;
    const [picked, setPicked] = useState<number[]>([]);
    const pickedRef = useRef(picked);
    pickedRef.current = picked;
    const pickedIds = useMemo(() => new Set(picked), [picked]);
    function close() {
        props.close();
        multi?.onDone(pickedRef.current);
    }

    const [step, setStep] = useState<Step>("console");
    const [selectedSystem, setSelectedSystem] = useState<SystemGroup | null>(null);

    const [query, setQuery] = useState("");

    const [recentSystemId, setRecentSystemId] = useState(0);

    const myGames = useMyGames();
    const listing = props.recentGames ? myGames.listing : null;
    const recentIds = Array.isArray(listing?.recentGameIds) ? listing.recentGameIds : NO_IDS;

    const [listingRead, setListingRead] = useState(!props.recentGames || myGames.listing !== null);
    useEffect(function readRecentGames() {
        if (props.recentGames) {
            void readMyGames().finally(() => setListingRead(true));
        }
    }, [props.recentGames]);

    const recentRows = useMemo(() => {
        const byId = new Map(rows.filter((row) => isGameId(row.gameId)).map((row) => [row.gameId, row]));
        const found: CheevoCheckBrowseRow[] = [];
        for (const gameId of recentIds) {
            const row = byId.get(gameId);
            if (row) {
                found.push(row);
            }
        }
        return found;
    }, [rows, recentIds]);

    const allGames = listing?.games;
    const mosaics = useMemo<Mosaics>(() => {
        const recentTiles = recentRows.filter((row) => row.imageIcon).slice(0, MOSAIC_TILES);
        return {
            recent: recentTiles.map(mosaicEntry),
            all: allGames ? todaysAllSystemsGames(allGames, recentTiles.map((row) => row.gameId)).map(mosaicEntry) : NO_ENTRIES
        };
    }, [recentRows, allGames]);

    useEffect(function warmMosaicIcons() {
        if (showIcons) {
            void prefetchGameIcons([...mosaics.recent, ...mosaics.all]);
        }
    }, [mosaics, showIcons]);

    const recentGroup = useMemo<SystemGroup | null>(() => (recentRows.length > 0
        ? { id: RECENT_ID, name: t(language, "Recent Games"), count: recentRows.length }
        : null), [recentRows, language]);

    const [catalogIconsById, setCatalogIconsById] = useState(OWN_SYSTEM_ICONS);

    useEffect(() => {
        if (!showIcons) {
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const result = await getSetConsoleList();
                if (cancelled) {
                    return;
                }
                const map = { ...OWN_SYSTEM_ICONS };
                for (const item of result.consoles ?? []) {
                    if (item.iconUrl) {
                        map[item.id] = item.iconUrl;
                    }
                }
                setCatalogIconsById(map);
            } catch (e) {
                logError("getSetConsoleList (cheevo check browse)", e);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [showIcons]);

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            try {
                const result = await getCheevoCheckLastSystemId();
                if (!cancelled) {
                    setRecentSystemId(result?.cheevoCheckLastSystemId ?? 0);
                }
            } catch (e) {
                logError("getCheevoCheckLastSystemId", e);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const frameRef = useRef<HTMLDivElement | null>(null);
    const floor = useModalFloor(frameRef, props.recentGames === true);
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const focusedTopForStepRef = useRef<Step | null>(null);
    const returnKeyRef = useRef<string | null>(null);

    const systemGroups = useMemo(() => {
        const byId = new Map<number, SystemGroup>();
        for (const row of rows) {
            const id = row.systemId ?? 0;
            const existing = byId.get(id);
            if (existing) {
                existing.count += 1;
            } else {
                byId.set(id, {
                    id,
                    name: row.system || t(language, "Unknown console"),
                    count: 1
                });
            }
        }
        const sorted = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
        if (sorted.length === 0) {
            return sorted;
        }
        const allEntry: SystemGroup = {
            id: ALL_CONSOLES_ID,
            name: t(language, "All systems"),
            count: rows.length
        };
        return [allEntry, ...sorted];
    }, [rows, language]);

    const systemRows = useMemo(() => {
        if (!selectedSystem) {
            return [];
        }
        if (selectedSystem.id === ALL_CONSOLES_ID) {
            return rows;
        }
        if (selectedSystem.id === RECENT_ID) {
            return recentRows;
        }
        return rows.filter((row) => (row.systemId ?? 0) === selectedSystem.id);
    }, [rows, recentRows, selectedSystem]);
    const noRaGames = selectedSystem !== null && selectedSystem.id > 0 && allNonRa(systemRows);
    const kindFilter = noRaGames ? null : listing?.kindFilter ?? null;

    useLayoutEffect(function focusTopOfListWhenReady() {
        if (focusedTopForStepRef.current === step) {
            return;
        }
        const root = bodyRef.current;
        if (!root) {
            return;
        }
        const prefix = step === "console" ? "searchconsole:" : "searchgame:";
        const back = step === "console" ? returnKeyRef.current : null;
        const firstRow = ((back && root.querySelector(`[data-focus-key="${back}"] button, [data-focus-key="${back}"] [tabindex]`))
            || root.querySelector(`[data-focus-key^="${prefix}"] button, [data-focus-key^="${prefix}"] [tabindex]`)) as HTMLElement | null;
        if (!firstRow) {
            return;
        }
        focusedTopForStepRef.current = step;
        returnKeyRef.current = null;
        firstRow.focus();
    }, [step, systemGroups, systemRows, listingRead]);

    function handlePickSystem(item: SystemGroup) {
        if (item.id !== ALL_CONSOLES_ID && item.id !== RECENT_ID) {
            void saveCheevoCheckLastSystemId(item.id).catch((e) => {
                logError("saveCheevoCheckLastSystemId", e);
            });
        }
        setSelectedSystem(item);
        setStep("games");
        setQuery("");
    }

    function handleBackToSystems() {
        returnKeyRef.current = selectedSystem ? `searchconsole:${selectedSystem.id}` : null;
        if (selectedSystem && selectedSystem.id !== ALL_CONSOLES_ID && selectedSystem.id !== RECENT_ID) {
            setRecentSystemId(selectedSystem.id);
        }
        focusedTopForStepRef.current = null;
        setStep("console");
        setSelectedSystem(null);
        setQuery("");
    }

    function stepBack(): boolean {
        if (step !== "games") {
            return false;
        }
        handleBackToSystems();
        return true;
    }

    const handleCancel = useModalBack(stepBack, close);

    function handlePickRow(row: CheevoCheckBrowseRow) {
        if (multi && isGameId(row.gameId)) {
            if (pickedRef.current.includes(row.gameId)) {
                setPicked(pickedRef.current.filter((gameId) => gameId !== row.gameId));
            }
            else if (pickedRef.current.length >= multi.max) {
                multi.onFull(row);
            }
            else {
                setPicked([...pickedRef.current, row.gameId]);
            }
            return;
        }
        if (isGameId(row.gameId)) {
            if (selectedSystem && selectedSystem.id < 0 && row.systemId > 0) {
                void saveCheevoCheckLastSystemId(row.systemId).catch((e) => {
                    logError("saveCheevoCheckLastSystemId", e);
                });
            }
            onPick(row.gameId);
            return;
        }
        onWebSearch(row.searchTitle);
    }

    const kindRows = useMemo(() => (kindFilter === null ? systemRows : rowsOfKind(systemRows, kindFilter)), [systemRows, kindFilter]);
    const titleKeys = useMemo(() => kindRows.map((row) => searchKey(row.title)), [kindRows]);

    const filteredRows = useMemo(() => {
        const trimmed = searchKey(query.trim());
        if (!trimmed) {
            return kindRows;
        }
        return kindRows.filter((_row, index) => titleKeys[index].includes(trimmed));
    }, [kindRows, titleKeys, query]);

    return (
        <ModalRoot onCancel={handleCancel} onEscKeypress={handleCancel}>
            <SnapshotHotkey language={language} />
            <style>{FADE_IN_KEYFRAMES}</style>
            <SaveOnStart canSave={multi !== undefined} label={t(language, "Done")} onSave={close}>
                <div ref={frameRef} style={{ display: "flex", flexDirection: "column", minHeight: floor }}>
                    <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                        {t(language, props.recentGames ? "Pick a Game" : headingKey(kind))}
                        {multi ? ` (${picked.length}/${multi.max})` : ""}
                    </div>

                    <div ref={bodyRef} style={{ flex: 1 }}>
                        {step === "console" && listingRead && (
                            <Focusable key="step:console">
                                <ConsoleStep
                                    systems={systemGroups}
                                    recentGroup={recentGroup}
                                    mosaics={mosaics}
                                    categories={props.recentGames === true}
                                    recentSystemId={recentSystemId}
                                    consoleIcons={catalogIconsById}
                                    language={language}
                                    showIcons={showIcons}
                                    onPick={handlePickSystem}
                                />
                            </Focusable>
                        )}

                        {step === "games" && selectedSystem && (
                            <Focusable key="step:games">
                                <GameStep
                                    systemName={selectedSystem.name}
                                    rows={filteredRows}
                                    query={query}
                                    onQueryChange={setQuery}
                                    kindFilter={kindFilter}
                                    consoleIcons={catalogIconsById}
                                    language={language}
                                    showIcons={showIcons}
                                    onPickRow={handlePickRow}
                                    onBack={handleBackToSystems}
                                    pickedIds={multi ? pickedIds : null}
                                />
                            </Focusable>
                        )}
                    </div>

                    <Focusable
                        style={{
                            display: "flex",
                            justifyContent: "flex-start",
                            gap: "8px",
                            marginTop: "16px"
                        }}
                        flow-children="row"
                    >
                        <DialogButton onClick={close} focusable={listingRead}>
                            {t(language, multi ? "Done" : "Cancel")}
                        </DialogButton>
                    </Focusable>
                </div>
            </SaveOnStart>
        </ModalRoot>
    );
}

type ConsoleStepProps = {
    systems: SystemGroup[];
    recentGroup: SystemGroup | null;
    mosaics: Mosaics;
    categories: boolean;
    recentSystemId: number;
    consoleIcons: Record<number, string>;
    language: LanguageCode;
    showIcons: boolean;
    onPick: (item: SystemGroup) => void;
};

function ConsoleStep(props: ConsoleStepProps) {
    const { systems, recentGroup, mosaics, recentSystemId, consoleIcons, language, showIcons, onPick } = props;

    const realSystems = useMemo(() => systems.slice(1), [systems]);
    const recentSystem = resolveRecentConsole(realSystems, recentSystemId);
    const listedSystems = useMemo(() => consolesWithoutRecent(realSystems, recentSystem), [realSystems, recentSystem]);

    const systemWindow = useSlidingWindow({
        items: listedSystems,
        itemKey: (item) => String(item.id),
        focusKeyFor: (item) => `searchconsole:${item.id}`,
        windowId: "cheevocheck:browse:systems",
        heightScope: ["cheevocheck:browse:systems", getCurrentModalScale(), showIcons, language].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `cheevocheck:browse:systems:${listedSystems.length > 0}`
    });

    const systemPickRef = useRef(onPick);
    systemPickRef.current = onPick;
    const systemFocusRef = useRef(systemWindow.onItemFocus);
    systemFocusRef.current = systemWindow.onItemFocus;

    const rowList = useMemo<ConsoleRowListProps>(() => ({
        language,
        showIcons,
        metrics: pickerRowMetrics(),
        onPick: (item) => {
            systemPickRef.current(item);
        },
        onRowFocus: (index) => {
            systemFocusRef.current(index);
        }
    }), [language, showIcons]);

    if (systems.length === 0) {
        return (
            <div style={modalBodyStyle()}>{t(language, "No consoles available.")}</div>
        );
    }

    const allSystems = systems[0];

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>
                {t(language, props.categories ? "Pick a category" : "Pick a system")}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {recentGroup && (
                    <Focusable autoFocus>
                        <ConsoleRow
                            key={`searchconsole:${recentGroup.id}`}
                            item={recentGroup}
                            iconUrl={null}
                            list={rowList}
                            mosaic={mosaics.recent}
                        />
                    </Focusable>
                )}
                <Focusable autoFocus={!recentGroup}>
                    <ConsoleRow
                        key={`searchconsole:${allSystems.id}`}
                        item={allSystems}
                        iconUrl={null}
                        list={rowList}
                        mosaic={mosaics.all}
                    />
                </Focusable>
                {recentSystem && (
                    <RecentConsoleSection>
                        <ConsoleRow
                            key={`searchconsole:recent:${recentSystem.id}`}
                            item={recentSystem}
                            iconUrl={consoleIcons[recentSystem.id] ?? null}
                            list={rowList}
                            recent
                        />
                    </RecentConsoleSection>
                )}
                <Focusable
                    flow-children="column"
                    resetNavOnEntry
                    navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                    style={{ display: "flex", flexDirection: "column" }}
                >
                    <SlidingWindowRows list={systemWindow}>
                        {systemWindow.mountedItems.map((item, i) => (
                            <div key={`searchconsole:${item.id}`} style={{ paddingBottom: "4px" }}>
                                <ConsoleRow
                                    item={item}
                                    iconUrl={consoleIcons[item.id] ?? null}
                                    list={rowList}
                                    index={systemWindow.start + i}
                                    onGamepadDirection={systemWindow.guardTopRow(systemWindow.start + i)}
                                />
                            </div>
                        ))}
                    </SlidingWindowRows>
                </Focusable>
            </div>
        </div>
    );
}

function pickerRowMetrics() {
    return {
        iconSize: modalSize(44),
        iconGap: modalSize(7),
        rowPaddingY: modalSize(2),
        contentGap: modalSize(3),
        titleFontSize: modalSize(15.5),
        titleLineHeight: 1.2,
        bodyFontSize: modalSize(11.5),
        bodyLineHeight: 1.31
    };
}

type PickerRowMetrics = ReturnType<typeof pickerRowMetrics>;

type ConsoleRowListProps = {
    language: LanguageCode;
    showIcons: boolean;
    metrics: PickerRowMetrics;
    onPick: (item: SystemGroup) => void;
    onRowFocus: (index: number) => void;
};

type ConsoleRowProps = {
    item: SystemGroup;
    iconUrl: string | null;
    list: ConsoleRowListProps;
    mosaic?: SetMosaicEntry[];
    recent?: boolean;
    index?: number;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

const ConsoleRow = React.memo(function ConsoleRow(props: ConsoleRowProps) {
    const { item, iconUrl, list } = props;
    const { language, showIcons, metrics } = list;

    const fallbackLetter = item.name.trim().charAt(0).toUpperCase() || "?";
    const name = item.name || t(language, "Unknown console");
    const mosaic = props.mosaic ?? NO_ENTRIES;

    function handleClick() {
        list.onPick(item);
    }

    function handleFocus() {
        if (props.index !== undefined) {
            list.onRowFocus(props.index);
        }
    }

    return (
        <FocusableItem
            focusKey={`searchconsole:${item.id}`}
            onClick={handleClick}
            onGamepadFocus={props.index !== undefined ? handleFocus : undefined}
            onGamepadDirection={props.onGamepadDirection}
            outerStyle={{ width: "100%", minWidth: 0 }}
        >
            <div
                style={{
                    width: "100%",
                    display: "flex",
                    gap: `${Math.max(8, metrics.iconGap - 2)}px`,
                    alignItems: "center",
                    padding: `${Math.max(3, Math.round(metrics.rowPaddingY * 0.42))}px 0`,
                    minWidth: 0
                }}
            >
                {showIcons && mosaic.length > 0 && (
                    <SetMosaicSquare entries={mosaic} size={metrics.iconSize} />
                )}
                {showIcons && mosaic.length === 0 && (
                    <div
                        style={{
                            width: `${metrics.iconSize}px`,
                            height: `${metrics.iconSize}px`,
                            borderRadius: "7px",
                            overflow: "hidden",
                            flexShrink: 0,
                            background: "rgba(255,255,255,0.10)",
                            border: "1px solid rgba(255,255,255,0.12)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: `${Math.max(16, metrics.iconSize * 0.42)}px`,
                            fontWeight: 800
                        }}
                    >
                        {item.id === ALL_CONSOLES_ID ? (
                            <AllSystemsIcon size={Math.round(metrics.iconSize * 0.55)} />
                        ) : iconUrl ? (
                            <img
                                src={iconUrl}
                                alt=""
                                decoding="async"
                                style={{
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "contain",
                                    display: "block"
                                }}
                            />
                        ) : (
                            fallbackLetter
                        )}
                    </div>
                )}
                <div
                    style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: `${Math.max(2, metrics.contentGap - 1)}px`,
                        textAlign: "left"
                    }}
                >
                    <div
                        style={{
                            fontSize: `${metrics.titleFontSize}px`,
                            lineHeight: metrics.titleLineHeight,
                            fontWeight: 800,
                            minWidth: 0,
                            wordBreak: "break-word"
                        }}
                    >
                        {props.recent ? t(language, "{{system}} · Recent", { system: name }) : name}
                    </div>
                    {item.id !== RECENT_ID && (
                        <div
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 1,
                                minWidth: 0
                            }}
                        >
                            {t(language, "{{count}} games", { count: item.count })}
                        </div>
                    )}
                </div>
            </div>
        </FocusableItem>
    );
});

type GameStepProps = {
    systemName: string;
    rows: CheevoCheckBrowseRow[];
    query: string;
    onQueryChange: (next: string) => void;
    kindFilter: GameKindFilter | null;
    consoleIcons: Record<number, string>;
    language: LanguageCode;
    showIcons: boolean;
    onPickRow: (row: CheevoCheckBrowseRow) => void;
    onBack: () => void;
    pickedIds: Set<number> | null;
};

function GameStep(props: GameStepProps) {
    const {
        systemName,
        rows,
        query,
        onQueryChange,
        kindFilter,
        consoleIcons,
        language,
        showIcons,
        onPickRow,
        onBack,
        pickedIds
    } = props;

    const rowWindow = useSlidingWindow({
        items: rows,
        itemKey: (row) => row.key,
        focusKeyFor: (row) => `searchgame:${row.key}`,
        windowId: "cheevocheck:games",
        heightScope: ["cheevocheck:games", getCurrentModalScale(), showIcons, language].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `${systemName}|${query}|${kindFilter}|${rows.length > 0}`,
        debugLabel: "cheevocheck:games"
    });
    const mountedRows = rowWindow.mountedItems;

    const warmedGameIdsRef = useRef<Set<number>>(new Set());

    const iconFetchInFlightRef = useRef(false);
    const desiredIconRowsRef = useRef<CheevoCheckBrowseRow[] | null>(null);

    const kickIconPrefetch = useCallback(async function kickIconPrefetch() {
        if (iconFetchInFlightRef.current) {
            return;
        }
        iconFetchInFlightRef.current = true;
        try {
            while (desiredIconRowsRef.current) {
                const target = desiredIconRowsRef.current;
                desiredIconRowsRef.current = null;
                const warmed = warmedGameIdsRef.current;
                const freshRows: Array<{ gameId: number; imageIcon: string | null }> = [];
                for (const row of target) {
                    if (!row.gameId || warmed.has(row.gameId)) {
                        continue;
                    }
                    warmed.add(row.gameId);
                    freshRows.push({ gameId: row.gameId, imageIcon: row.imageIcon || null });
                }
                if (freshRows.length === 0) {
                    continue;
                }
                await prefetchGameIcons(freshRows);
            }
        } finally {
            iconFetchInFlightRef.current = false;
        }
    }, []);

    useEffect(function prefetchMountedWindowIcons() {
        if (!showIcons || mountedRows.length === 0) {
            return;
        }
        desiredIconRowsRef.current = mountedRows;
        void kickIconPrefetch();
    }, [mountedRows, showIcons, kickIconPrefetch]);

    const rowPickRef = useRef(onPickRow);
    rowPickRef.current = onPickRow;
    const rowFocusRef = useRef(rowWindow.onItemFocus);
    rowFocusRef.current = rowWindow.onItemFocus;

    const resultRowList = useMemo<ResultRowListProps>(() => ({
        language,
        showIcons,
        metrics: pickerRowMetrics(),
        onPick: (row) => {
            rowPickRef.current(row);
        },
        onRowFocus: (index) => {
            rowFocusRef.current(index);
        }
    }), [language, showIcons]);

    const searchField = (
        <TextField
            value={query}
            onChange={(e: any) => onQueryChange(e?.target?.value ?? "")}
        />
    );

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <Focusable
                style={{
                    display: "flex",
                    flexDirection: "row",
                    gap: "8px",
                    alignItems: "center"
                }}
                flow-children="row"
            >
                <div data-focus-key="searchgame:back-to-consoles">
                    <DialogButton
                        onClick={onBack}
                        style={compactButtonStyle}
                        autoFocus
                    >
                        {t(language, "← Consoles")}
                    </DialogButton>
                </div>
                <div style={{ fontWeight: 700, minWidth: 0, wordBreak: "break-word" }}>
                    {systemName}
                </div>
            </Focusable>

            {kindFilter === null ? searchField : (
                <Focusable
                    style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}
                    flow-children="row"
                >
                    <div style={{ flex: 1, minWidth: 0 }}>{searchField}</div>
                    <KindFilterButton language={language} kind={kindFilter} focusKey="searchgame:kind" />
                </Focusable>
            )}

            {rows.length === 0 && (
                <div style={modalBodyStyle()}>
                    {t(language, kindFilter !== null && !query.trim()
                        ? "No games match this filter."
                        : "Nothing here matches what you typed.")}
                </div>
            )}

            {rows.length > 0 && (
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <SlidingWindowRows list={rowWindow}>
                        {mountedRows.map((row, index) => (
                            <div key={row.key} style={{ paddingBottom: "4px" }}>
                                <ResultRow
                                    row={row}
                                    consoleIconUrl={consoleIcons[row.systemId] ?? null}
                                    index={rowWindow.start + index}
                                    list={resultRowList}
                                    added={pickedIds === null ? null : pickedIds.has(row.gameId)}
                                    onGamepadDirection={rowWindow.guardTopRow(rowWindow.start + index)}
                                />
                            </div>
                        ))}
                    </SlidingWindowRows>
                </div>
            )}
        </div>
    );
}

type ResultRowListProps = {
    language: LanguageCode;
    showIcons: boolean;
    metrics: PickerRowMetrics;
    onPick: (row: CheevoCheckBrowseRow) => void;
    onRowFocus: (index: number) => void;
};

type ResultRowProps = {
    row: CheevoCheckBrowseRow;
    consoleIconUrl: string | null;
    index: number;
    list: ResultRowListProps;
    added: boolean | null;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

const ResultRow = React.memo(function ResultRow(props: ResultRowProps) {
    const { row, consoleIconUrl, list, added } = props;
    const { language, showIcons, metrics } = list;

    const openable = isGameId(row.gameId);
    const searchable = !openable && row.searchTitle.length > 0;
    const nonRa = isNonRaGame(row.gameId);
    const { iconDataUri, cold } = useResilientGameIcon(
        openable && (!nonRa || row.imageIcon) ? row.gameId : null,
        row.imageIcon || null,
        "getGameIconCached (cheevo check browse row)"
    );

    const fallbackLetter = row.title.trim().charAt(0).toUpperCase() || "?";

    function handleClick() {
        if (!openable && !searchable) {
            return;
        }
        list.onPick(row);
    }

    function handleFocus() {
        list.onRowFocus(props.index);
    }

    const systemLine = (
        <div
            style={{
                ...smallTextStyle(),
                fontSize: `${metrics.bodyFontSize}px`,
                lineHeight: metrics.bodyLineHeight,
                opacity: 1,
                minWidth: 0,
                wordBreak: "break-word"
            }}
        >
            {nonRa ? `• ${[row.system, ...(row.tags ?? [])].join(" • ")}` : row.system}
        </div>
    );

    return (
        <FocusableItem
            focusKey={`searchgame:${row.key}`}
            onClick={handleClick}
            onFocus={handleFocus}
            onGamepadFocus={handleFocus}
            onGamepadDirection={props.onGamepadDirection}
            outerStyle={{ width: "100%", minWidth: 0 }}
        >
            <div
                style={{
                    width: "100%",
                    display: "flex",
                    gap: `${Math.max(8, metrics.iconGap - 2)}px`,
                    alignItems: "flex-start",
                    padding: `${Math.max(3, Math.round(metrics.rowPaddingY * 0.42))}px 0`,
                    minWidth: 0,
                    opacity: added ? 0.6 : 1
                }}
            >
                {showIcons && (
                    <div
                        style={{
                            width: `${metrics.iconSize}px`,
                            height: `${metrics.iconSize}px`,
                            borderRadius: "7px",
                            overflow: "hidden",
                            flexShrink: 0,
                            background: "rgba(255,255,255,0.10)",
                            border: "1px solid rgba(255,255,255,0.12)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: `${Math.max(16, metrics.iconSize * 0.42)}px`,
                            fontWeight: 800,
                            position: "relative"
                        }}
                    >
                        {iconDataUri ? null : !openable && consoleIconUrl ? (
                            <img
                                src={consoleIconUrl}
                                alt=""
                                decoding="async"
                                style={{
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "contain",
                                    display: "block"
                                }}
                            />
                        ) : (
                            fallbackLetter
                        )}
                        {openable && (
                            <FadeImage
                                src={iconDataUri}
                                fadeOnLoad={cold}
                                decoding="async"
                                style={{
                                    position: "absolute",
                                    inset: 0,
                                    width: "100%",
                                    height: "100%",
                                    objectFit: "cover",
                                    display: "block"
                                }}
                            />
                        )}
                    </div>
                )}
                <div
                    style={{
                        flex: 1,
                        minWidth: 0,
                        display: "flex",
                        flexDirection: "column",
                        gap: `${Math.max(2, metrics.contentGap - 1)}px`,
                        textAlign: "left"
                    }}
                >
                    <div
                        style={{
                            fontSize: `${metrics.titleFontSize}px`,
                            lineHeight: metrics.titleLineHeight,
                            fontWeight: 800,
                            minWidth: 0,
                            wordBreak: "break-word"
                        }}
                    >
                        {row.title}
                    </div>
                    {nonRa ? (
                        <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: "6px", minWidth: 0 }}>
                            <NonRaTag language={language} fontSize={metrics.bodyFontSize * 0.85} style={{ flexShrink: 0 }} />
                            {systemLine}
                        </div>
                    ) : systemLine}
                    {row.detail && (
                        <div
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 1,
                                minWidth: 0,
                                wordBreak: "break-word"
                            }}
                        >
                            {row.detail}
                        </div>
                    )}
                    {row.note && (
                        <div
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 1,
                                minWidth: 0,
                                wordBreak: "break-word"
                            }}
                        >
                            {row.note}
                        </div>
                    )}
                    {
}
                    {(row.extra ?? []).map((line, index) => (
                        <div
                            key={`${row.key}:extra:${index}`}
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 0.75,
                                minWidth: 0,
                                wordBreak: "break-word"
                            }}
                        >
                            {line}
                        </div>
                    ))}
                    {
}
                    {added === null ? (openable || searchable) && (
                        <div
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 0.6,
                                minWidth: 0
                            }}
                        >
                            {t(language, openable ? "Open game details" : "Search the web for this game")}
                        </div>
                    ) : (
                        <div
                            style={{
                                ...smallTextStyle(),
                                fontSize: `${metrics.bodyFontSize}px`,
                                lineHeight: metrics.bodyLineHeight,
                                opacity: 1,
                                fontWeight: 800,
                                minWidth: 0,
                                visibility: added ? "visible" : "hidden"
                            }}
                        >
                            {t(language, "Added")}
                        </div>
                    )}
                </div>
            </div>
        </FocusableItem>
    );
});
