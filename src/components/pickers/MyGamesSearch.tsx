import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { DialogButton, Focusable, TextField } from "@decky/ui";

import type { SearchGameActions } from "../../hooks/useSearchGameActions";
import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import { highestAwardLabel } from "../../pages/AllGamesPage";
import type { GameKindFilter, MyGame, TrackedSetConsole, TrackedSetPickerGame } from "../../types";
import { MOSAIC_TILES, todaysAllSystemsGames } from "../../utils/allSystemsMosaic";
import { formatInteger } from "../../utils/format";
import { fetchMyGames, myGamesLoading, rememberMyGamesSystem, setGameKindFilter, useMyGames } from "../../utils/myGames";
import { requestRoute } from "../../utils/pendingPanelEntry";
import { isNonRaGame } from "../../utils/raGame";
import { getCurrentModalScale } from "../../utils/scale";
import { searchKey } from "../../utils/searchText";
import { compactButtonStyle, modalBodyStyle } from "../../utils/style";
import type { SetMosaicEntry } from "../mastery/SetMosaicBanner";
import { ErrorText } from "../ui/ErrorText";
import { FocusTarget } from "../ui/FocusTarget";
import { InlineSpinner } from "../ui/InlineSpinner";
import { NonRaTag } from "../ui/NonRaTag";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { ConsoleRow, type ConsoleRowListProps } from "./PickerConsoleRow";
import {
    PickerGameRow,
    pickerDetailStyle,
    pickerRowMetrics,
    pickerStrongStyle,
    useWarmWindowIcons,
    type PickerGameRowListProps
} from "./PickerGameRow";
import { RecentConsoleSection } from "./RecentConsoleSection";

const ALL = "all";
const ALL_ID = -1;
const RECENT = "recent";
const RECENT_ID = -2;
const NAV_ENTER_MAINTAIN_Y = 3;
const INITIAL_ROWS = 40;
const ROW_STEP = 40;
const ROW_LOAD_AHEAD = 12;
const SENTINEL_ROOT_MARGIN_PX = 600;

const KIND_BUTTON_WIDTH = "100px";
const NEXT_KIND: Record<GameKindFilter, GameKindFilter> = { ra: "nonRa", nonRa: "all", all: "ra" };

const NO_GAMES: MyGame[] = [];
const NO_ROWS: TrackedSetPickerGame[] = [];
const NO_IDS: number[] = [];

type SystemEntry = { key: string; id: number; name: string; count: number };

type MyGamesIndex = {
    systems: SystemEntry[];
    rowsBySystem: Map<string, TrackedSetPickerGame[]>;
    titleKeys: Map<number, string>;
    progress: Map<number, NonNullable<MyGame["progress"]>>;
    elsewhere: Set<number>;
    versions: Map<number, number>;
    tags: Map<number, string>;
    recentMosaic: SetMosaicEntry[];
    allMosaic: SetMosaicEntry[];
    mosaicGames: TrackedSetPickerGame[];
};

export function systemLine(language: LanguageCode, system: string, versions: number | undefined): string {
    if (!versions || versions < 2) {
        return system;
    }
    const count = t(language, "{{count}} versions", { count: versions });
    return system ? `${system} • ${count}` : count;
}

export function tagLine(tags: string[]): string {
    return tags.join(" • ");
}

function systemKeyOf(game: MyGame): string {
    return game.systemId > 0 ? String(game.systemId) : `name:${game.system}`;
}

function kindLabel(language: LanguageCode, kind: GameKindFilter): string {
    if (kind === "ra") {
        return "RA";
    }
    return t(language, kind === "nonRa" ? "Non-RA" : "All");
}

function mosaicEntry(row: TrackedSetPickerGame): SetMosaicEntry {
    return { gameId: row.gameId, imageIcon: row.imageIcon };
}

function indexMyGames(games: MyGame[], recentIds: number[]): MyGamesIndex {
    const all: TrackedSetPickerGame[] = [];
    const rowsBySystem = new Map<string, TrackedSetPickerGame[]>();
    const names = new Map<string, { id: number; name: string }>();
    const titleKeys = new Map<number, string>();
    const progress = new Map<number, NonNullable<MyGame["progress"]>>();
    const elsewhere = new Set<number>();
    const versions = new Map<number, number>();
    const tags = new Map<number, string>();
    for (const game of games) {
        const row = {
            gameId: game.gameId,
            title: game.title,
            imageIcon: game.imageIcon,
            consoleName: game.system,
            maxPossible: game.progress?.maxPossible ?? game.achievements ?? 0
        };
        all.push(row);
        const key = systemKeyOf(game);
        const list = rowsBySystem.get(key);
        if (list) {
            list.push(row);
        }
        else {
            rowsBySystem.set(key, [row]);
            names.set(key, { id: Math.max(0, game.systemId), name: game.system });
        }
        titleKeys.set(game.gameId, searchKey(game.title));
        if (game.progress) {
            progress.set(game.gameId, game.progress);
        }
        if (!game.onDevice) {
            elsewhere.add(game.gameId);
        }
        if (game.versions && game.versions >= 2) {
            versions.set(game.gameId, game.versions);
        }
        if (game.tags?.length) {
            tags.set(game.gameId, tagLine(game.tags));
        }
    }
    const systems: SystemEntry[] = [];
    for (const [key, system] of names) {
        systems.push({ key, id: system.id, name: system.name, count: rowsBySystem.get(key)?.length ?? 0 });
    }
    rowsBySystem.set(ALL, all);

    const byId = new Map(all.map((row) => [row.gameId, row]));
    const recent: TrackedSetPickerGame[] = [];
    for (const gameId of recentIds) {
        const row = byId.get(gameId);
        if (row) {
            recent.push(row);
        }
    }
    rowsBySystem.set(RECENT, recent);
    const recentTiles = recent.filter((row) => row.imageIcon).slice(0, MOSAIC_TILES);
    const allTiles = todaysAllSystemsGames(all, recentTiles.map((row) => row.gameId));

    return { systems: [{ key: ALL, id: ALL_ID, name: "", count: all.length }, ...systems], rowsBySystem, titleKeys, progress, elsewhere,
        versions, tags, recentMosaic: recentTiles.map(mosaicEntry), allMosaic: allTiles.map(mosaicEntry),
        mosaicGames: [...recentTiles, ...allTiles] };
}

type MyGamesSearchProps = {
    language: LanguageCode;
    showIcons: boolean;
    canLoad: boolean;
    consoles: TrackedSetConsole[];
    stepBackRef: MutableRefObject<() => boolean>;
    refreshRef: MutableRefObject<() => void>;
    onSystemsShown: (shown: boolean) => void;
    onPick: (game: TrackedSetPickerGame) => void;
    actions?: SearchGameActions;
    close: () => void;
};

export function MyGamesSearch(props: MyGamesSearchProps) {
    const { language, showIcons, onPick, close } = props;
    const myGames = useMyGames();
    const { listing, fetching, failure } = myGames;

    const [systemKey, setSystemKey] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [refreshNote, setRefreshNote] = useState<"" | "asked" | "done">("");
    const [recentSystemId, setRecentSystemId] = useState<number | null>(null);

    const rootRef = useRef<HTMLDivElement | null>(null);
    const pendingFocusRef = useRef<string | null>(null);

    const games = listing?.games ?? NO_GAMES;
    const recentIds = Array.isArray(listing?.recentGameIds) ? listing.recentGameIds : NO_IDS;
    const index = useMemo(() => indexMyGames(games, recentIds), [games, recentIds]);

    const nothingToShow = listing !== null && !listing.scanned && !listing.cached;
    useEffect(function loadWithNothingToShow() {
        if (nothingToShow && props.canLoad) {
            fetchMyGames(true);
        }
    }, [nothingToShow, props.canLoad]);

    useEffect(function noteRefreshAnswered() {
        if (refreshNote === "asked" && fetching === "") {
            setRefreshNote("done");
        }
    }, [refreshNote, fetching]);

    useLayoutEffect(function focusPendingRow() {
        const key = pendingFocusRef.current;
        const root = rootRef.current;
        if (!key || !root) {
            return;
        }
        const target = root.querySelector(
            `[data-focus-key="${key}"] button, [data-focus-key="${key}"] [tabindex]`
        ) as HTMLElement | null;
        if (!target) {
            return;
        }
        pendingFocusRef.current = null;
        target.focus();
    });

    function openSystem(key: string) {
        const id = index.systems.find((entry) => entry.key === key)?.id ?? 0;
        if (id > 0) {
            rememberMyGamesSystem(id);
        }
        pendingFocusRef.current = "mygames:back";
        setQuery("");
        setRefreshNote("");
        setSystemKey(key);
    }

    function backToSystems() {
        const id = index.systems.find((entry) => entry.key === systemKey)?.id ?? 0;
        if (id > 0) {
            setRecentSystemId(id);
        }
        pendingFocusRef.current = `mygames:system:${systemKey !== null && index.rowsBySystem.has(systemKey) ? systemKey : ALL}`;
        setQuery("");
        setRefreshNote("");
        setSystemKey(null);
    }

    props.stepBackRef.current = () => {
        if (systemKey === null) {
            return false;
        }
        backToSystems();
        return true;
    };

    function refresh() {
        if (fetching === "loud") {
            return;
        }
        setRefreshNote("asked");
        fetchMyGames(true);
    }

    props.refreshRef.current = refresh;

    useEffect(function reportLevel() {
        props.onSystemsShown(systemKey === null);
    }, [systemKey]);

    function runCheevoCheck() {
        requestRoute({ kind: "cheevoCheck" });
        close();
    }

    if (listing === null) {
        return <div ref={rootRef} />;
    }

    const failureText = failure === "needsSettings"
        ? t(language, "Please enter your RetroAchievements username and Web API key.")
        : t(language, "Couldn't load your games.");
    const waiting = myGamesLoading(myGames);
    const failedFirst = nothingToShow && failure !== "";

    const refreshButton = (
        <FocusTarget focusKey="mygames:refresh">
            <DialogButton onClick={refresh} disabled={fetching === "loud"} style={compactButtonStyle}>
                {fetching === "loud" ? t(language, "Refreshing...") : t(language, "Refresh list")}
            </DialogButton>
        </FocusTarget>
    );
    const refreshStatus = fetching === "" && refreshNote === "done" && failure
        ? <ErrorText modal>{failureText}</ErrorText>
        : null;

    const selectedRows = systemKey !== null ? index.rowsBySystem.get(systemKey) ?? NO_ROWS : NO_ROWS;
    const selectedEntry = index.systems.find((entry) => entry.key === systemKey);
    const selectedName = systemKey === ALL
        ? t(language, "All Systems")
        : systemKey === RECENT
        ? t(language, "Recent Games")
        : props.consoles.find((item) => item.id === selectedEntry?.id)?.name || selectedEntry?.name || t(language, "Unknown console");

    return (
        <div ref={rootRef} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {!listing.scanned && (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div style={modalBodyStyle()}>
                        {t(language, "Currently showing games that RetroAchievements reports you have played. To populate this with your other RA-supported games in your local library, run a Cheevo Check scan.")}
                    </div>
                    <FocusTarget focusKey="mygames:scan">
                        <DialogButton onClick={runCheevoCheck} style={compactButtonStyle}>
                            {t(language, "Run Cheevo Check Scan")}
                        </DialogButton>
                    </FocusTarget>
                </div>
            )}

            {waiting && (
                <div style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}>
                    <InlineSpinner />
                    <span style={modalBodyStyle()}>{t(language, "Loading games...")}</span>
                </div>
            )}

            {failedFirst && <ErrorText modal>{failureText}</ErrorText>}

            {!waiting && !failedFirst && systemKey === null && (
                <Focusable key="mygames:systems">
                    <MyGamesSystems
                        systems={index.systems}
                        consoles={props.consoles}
                        recentSystemId={recentSystemId ?? listing.recentSystemId ?? 0}
                        hasRecent={(index.rowsBySystem.get(RECENT) ?? NO_ROWS).length > 0}
                        recentMosaic={index.recentMosaic}
                        allMosaic={index.allMosaic}
                        mosaicGames={index.mosaicGames}
                        language={language}
                        showIcons={showIcons}
                        openFirst={pendingFocusRef.current ?? undefined}
                        refreshStatus={refreshStatus}
                        onOpen={openSystem}
                    />
                </Focusable>
            )}

            {!waiting && !failedFirst && systemKey !== null && (
                <Focusable key={`mygames:games:${systemKey}`}>
                    <MyGamesGameList
                        systemKey={systemKey}
                        systemName={selectedName}
                        rows={selectedRows}
                        titleKeys={index.titleKeys}
                        progress={index.progress}
                        elsewhere={index.elsewhere}
                        versions={index.versions}
                        tags={index.tags}
                        query={query}
                        onQueryChange={setQuery}
                        language={language}
                        showIcons={showIcons}
                        refresh={refreshButton}
                        refreshStatus={refreshStatus}
                        onPick={onPick}
                        actions={props.actions}
                        onBack={backToSystems}
                    />
                </Focusable>
            )}
        </div>
    );
}

type MyGamesSystemsProps = {
    systems: SystemEntry[];
    consoles: TrackedSetConsole[];
    recentSystemId: number;
    hasRecent: boolean;
    recentMosaic: SetMosaicEntry[];
    allMosaic: SetMosaicEntry[];
    mosaicGames: TrackedSetPickerGame[];
    language: LanguageCode;
    showIcons: boolean;
    openFirst?: string;
    refreshStatus: ReactNode;
    onOpen: (key: string) => void;
};

type SystemRow = { entry: SystemEntry; item: TrackedSetConsole };

function MyGamesSystems(props: MyGamesSystemsProps) {
    const { systems, consoles, recentSystemId, language, showIcons, onOpen } = props;

    const rows = useMemo(() => {
        const catalog = new Map(consoles.map((item) => [item.id, item]));
        const built: SystemRow[] = systems.map((entry) => {
            const known = entry.id > 0 ? catalog.get(entry.id) : undefined;
            const name = entry.key === ALL ? t(language, "All Systems") : known?.name || entry.name;
            return { entry, item: { id: entry.id, name, iconUrl: known?.iconUrl ?? "", active: true } };
        });
        const [all, ...rest] = built;
        rest.sort((a, b) => a.item.name.localeCompare(b.item.name));
        const recentGames: SystemRow = {
            entry: { key: RECENT, id: RECENT_ID, name: "", count: 0 },
            item: { id: RECENT_ID, name: t(language, "Recent Games"), iconUrl: "", active: true }
        };
        return { recentGames, all, rest };
    }, [systems, consoles, language]);

    useWarmWindowIcons(props.mosaicGames, showIcons);

    const recent = recentSystemId > 0 ? rows.rest.find((row) => row.entry.id === recentSystemId) ?? null : null;
    const listed = useMemo(() => (recent ? rows.rest.filter((row) => row !== recent) : rows.rest), [rows, recent]);

    const systemWindow = useSlidingWindow({
        items: listed,
        itemKey: (row) => row.entry.key,
        focusKeyFor: (row) => `mygames:system:${row.entry.key}`,
        windowId: "mygames:systems",
        heightScope: ["mygames:systems", getCurrentModalScale(), showIcons, language].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `mygames:systems:${listed.length > 0}`,
        openFirst: props.openFirst
    });

    const openRef = useRef(onOpen);
    openRef.current = onOpen;
    const focusRef = useRef(systemWindow.onItemFocus);
    focusRef.current = systemWindow.onItemFocus;
    const keysRef = useRef(new Map<TrackedSetConsole, string>());
    keysRef.current = new Map([rows.recentGames, rows.all, ...rows.rest].map((row) => [row.item, row.entry.key]));

    const rowList = useMemo<ConsoleRowListProps>(() => ({
        language,
        showIcons,
        metrics: pickerRowMetrics(),
        onPick: (item) => {
            const key = keysRef.current.get(item);
            if (key) {
                openRef.current(key);
            }
        },
        keyPrefix: "mygames:system:",
        onRowFocus: (index) => {
            focusRef.current(index);
        }
    }), [language, showIcons]);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "10px" }}>
            <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>
                {t(language, "Pick a category")}
            </div>
            {props.refreshStatus}
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {props.hasRecent && (
                    <ConsoleRow
                        item={rows.recentGames.item}
                        dimmed={false}
                        list={rowList}
                        rowKey={RECENT}
                        mosaic={props.recentMosaic}
                    />
                )}
                <ConsoleRow
                    item={rows.all.item}
                    dimmed={false}
                    list={rowList}
                    rowKey={ALL}
                    count={rows.all.entry.count}
                    mosaic={props.allMosaic}
                    allSystems
                />
                {recent && (
                    <RecentConsoleSection>
                        <ConsoleRow
                            item={recent.item}
                            dimmed={false}
                            list={rowList}
                            rowKey={recent.entry.key}
                            count={recent.entry.count}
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
                        {systemWindow.mountedItems.map((row, i) => (
                            <div key={row.entry.key} style={{ paddingBottom: "4px" }}>
                                <ConsoleRow
                                    item={row.item}
                                    dimmed={false}
                                    list={rowList}
                                    rowKey={row.entry.key}
                                    count={row.entry.count}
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

type MyGamesGameListProps = {
    systemKey: string;
    systemName: string;
    rows: TrackedSetPickerGame[];
    titleKeys: Map<number, string>;
    progress: MyGamesIndex["progress"];
    elsewhere: Set<number>;
    versions: Map<number, number>;
    tags: Map<number, string>;
    query: string;
    onQueryChange: (next: string) => void;
    language: LanguageCode;
    showIcons: boolean;
    refresh: ReactNode;
    refreshStatus: ReactNode;
    onPick: (game: TrackedSetPickerGame) => void;
    actions?: SearchGameActions;
    onBack: () => void;
    keyPrefix?: string;
    backLabel?: string;
    emptyText?: string;
    onRemove?: (game: TrackedSetPickerGame, landKey: string) => void;
};

export function MyGamesGameList(props: MyGamesGameListProps) {
    const { systemKey, systemName, rows, titleKeys, progress, elsewhere, versions, tags, query, onQueryChange, language, showIcons, onPick, actions,
        onBack } = props;
    const prefix = props.keyPrefix ?? "mygames";
    const kindFilter = useMyGames().listing?.kindFilter ?? null;
    const { filtered, hidden } = useMemo(() => {
        const ofKind = kindFilter === "all" ? rows : rows.filter((row) => isNonRaGame(row.gameId) === (kindFilter === "nonRa"));
        const wanted = searchKey(query.trim());
        return {
            filtered: wanted ? ofKind.filter((row) => (titleKeys.get(row.gameId) ?? "").includes(wanted)) : ofKind,
            hidden: rows.length - ofKind.length
        };
    }, [rows, titleKeys, query, kindFilter]);

    const gameWindow = useSlidingWindow({
        items: filtered,
        itemKey: (game) => String(game.gameId),
        focusKeyFor: (game) => `${prefix}:game:${game.gameId}`,
        windowId: `${prefix}:games:${systemKey}`,
        heightScope: [`${prefix}:games`, getCurrentModalScale(), showIcons, language, Boolean(actions)].join("|"),
        dynamicLoading: true,
        initialRows: INITIAL_ROWS,
        rowStep: ROW_STEP,
        fullSteps: true,
        prefetchDistance: ROW_LOAD_AHEAD,
        sentinelRootMarginPx: SENTINEL_ROOT_MARGIN_PX,
        resetKey: `${prefix}:${systemKey}:${query}:${kindFilter}:${filtered.length > 0}`
    });
    const mountedGames = gameWindow.mountedItems;

    useWarmWindowIcons(mountedGames, showIcons);

    const pickRef = useRef(onPick);
    pickRef.current = onPick;
    const focusRef = useRef(gameWindow.onItemFocus);
    focusRef.current = gameWindow.onItemFocus;
    const removeRef = useRef(props.onRemove);
    removeRef.current = props.onRemove;
    const filteredRef = useRef(filtered);
    filteredRef.current = filtered;

    function removeAndLand(game: TrackedSetPickerGame) {
        const shown = filteredRef.current;
        const at = shown.findIndex((row) => row.gameId === game.gameId);
        const remaining = shown.filter((row) => row.gameId !== game.gameId);
        const heir = remaining[Math.max(0, Math.min(at, remaining.length - 1))];
        removeRef.current?.(game, heir ? `${prefix}:game:${heir.gameId}` : `${prefix}:back`);
    }

    const removable = Boolean(props.onRemove);

    const rowList = useMemo<PickerGameRowListProps>(() => {
        const metrics = pickerRowMetrics();
        return {
            keyPrefix: `${prefix}:game:`,
            showIcons,
            metrics,
            onPick: (game) => {
                pickRef.current(game);
            },
            onRowFocus: (index) => {
                focusRef.current(index);
            },
            detail: (game) => {
                const counts = progress.get(game.gameId);
                const gameTags = tags.get(game.gameId);
                const system = (
                    <div style={pickerDetailStyle(metrics)}>
                        {systemLine(language, game.consoleName || t(language, "Unknown console"), versions.get(game.gameId))}
                    </div>
                );
                return (
                    <>
                        {isNonRaGame(game.gameId) ? (
                            <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "6px", minWidth: 0 }}>
                                <NonRaTag language={language} fontSize={metrics.bodyFontSize * 0.85} style={{ flexShrink: 0 }} />
                                {system}
                            </div>
                        ) : system}
                        {gameTags && <div style={pickerDetailStyle(metrics)}>{gameTags}</div>}
                        {counts && (
                            <div style={pickerDetailStyle(metrics)}>
                                {counts.maxPossible > 0
                                    ? t(language, "Completion: {{earned}} / {{total}}", {
                                        earned: formatInteger(counts.numAwarded),
                                        total: formatInteger(counts.maxPossible)
                                    })
                                    : t(language, "No awards yet.")}
                            </div>
                        )}
                        {!counts && game.maxPossible > 0 && (
                            <div style={pickerStrongStyle(metrics)}>
                                {t(language, "{{count}} achievements", { count: game.maxPossible })}
                            </div>
                        )}
                        {counts && (
                            <div style={pickerStrongStyle(metrics)}>
                                {t(language, "Status: {{status}}", {
                                    status: highestAwardLabel(counts.highestAwardKind, language)
                                })}
                            </div>
                        )}
                        {elsewhere.has(game.gameId) && (
                            <div style={{ ...pickerDetailStyle(metrics), opacity: 0.7 }}>{t(language, "Not on this device")}</div>
                        )}
                    </>
                );
            },
            actions,
            removeFromCollection: removable ? removeAndLand : undefined
        };
    }, [language, showIcons, progress, elsewhere, versions, tags, actions?.version, prefix, removable]);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "10px" }}>
            <Focusable
                style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}
                flow-children="row"
            >
                <FocusTarget focusKey={`${prefix}:back`}>
                    <DialogButton onClick={onBack} style={compactButtonStyle}>
                        {props.backLabel ?? t(language, "← Systems")}
                    </DialogButton>
                </FocusTarget>
                <div style={{ fontWeight: 700, minWidth: 0, wordBreak: "break-word" }}>
                    {systemName}
                </div>
            </Focusable>

            <Focusable
                style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}
                flow-children="row"
            >
                <div data-focus-key={`${prefix}:filter`} style={{ flex: 1, minWidth: 0 }}>
                    <TextField
                        value={query}
                        onChange={(e: any) => onQueryChange(e?.target?.value ?? "")}
                    />
                </div>
                {kindFilter !== null && (
                    <FocusTarget focusKey={`${prefix}:kind`}>
                        <DialogButton
                            onClick={() => setGameKindFilter(NEXT_KIND[kindFilter])}
                            style={{ ...compactButtonStyle, minWidth: KIND_BUTTON_WIDTH }}
                        >
                            {kindLabel(language, kindFilter)}
                        </DialogButton>
                    </FocusTarget>
                )}
                {props.refresh}
            </Focusable>
            {props.refreshStatus}

            {query.trim() !== "" && filtered.length === 0 && (
                <div style={modalBodyStyle()}>{t(language, "No games match that search.")}</div>
            )}

            {!query.trim() && filtered.length === 0 && kindFilter !== null && hidden > 0 && (
                <div style={modalBodyStyle()}>{t(language, "No games match this filter.")}</div>
            )}

            {kindFilter !== null && hidden > 0 && (
                <div style={modalBodyStyle()}>
                    {t(language, "{{count}} games hidden by the {{filter}} filter.", {
                        count: hidden,
                        filter: kindLabel(language, kindFilter)
                    })}
                </div>
            )}

            {rows.length === 0 && !query.trim() && props.emptyText && (
                <div style={modalBodyStyle()}>{props.emptyText}</div>
            )}

            {filtered.length > 0 && (
                <Focusable
                    flow-children="column"
                    resetNavOnEntry
                    navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                    style={{ display: "flex", flexDirection: "column" }}
                >
                    <SlidingWindowRows list={gameWindow}>
                        {mountedGames.map((game, i) => (
                            <div key={`${prefix}:game:${game.gameId}`} style={{ paddingBottom: "4px" }}>
                                <PickerGameRow
                                    game={game}
                                    index={gameWindow.start + i}
                                    list={rowList}
                                    onGamepadDirection={gameWindow.guardTopRow(gameWindow.start + i)}
                                />
                            </div>
                        ))}
                    </SlidingWindowRows>
                </Focusable>
            )}
        </div>
    );
}
