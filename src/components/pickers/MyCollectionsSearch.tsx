import { DialogButton, Focusable } from "@decky/ui";
import { useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from "react";

import { CollectionNameModal } from "../collections/CollectionNameModal";
import { CollectionRow, type CollectionRowListProps } from "../collections/CollectionRow";
import type { SearchGameActions } from "../../hooks/useSearchGameActions";
import { findScroller, useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import type { CollectionGame, GameCollection, MyGame, MyGamesList, TrackedSetPickerGame } from "../../types";
import {
    byTitle,
    collectionLabel,
    createCollection,
    deleteCollection,
    FAVORITES_ID,
    mosaicGames,
    removeFromCollection,
    renameCollection,
    sortedCollections,
    useGameCollections
} from "../../utils/gameCollections";
import { showManagedModal } from "../../utils/modalRegistry";
import { useMyGames } from "../../utils/myGames";
import { getCurrentModalScale } from "../../utils/scale";
import { searchKey } from "../../utils/searchText";
import { compactButtonStyle, modalBodyStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { MyGamesGameList, tagLine } from "./MyGamesSearch";
import { pickerRowMetrics, useWarmWindowIcons } from "./PickerGameRow";

const NAV_ENTER_MAINTAIN_Y = 3;
const NAV_ENTER_PREFERRED_CHILD = 4;
const ROW_PREFIX = "collections:row:";
const CREATE_KEY = "collections:create";
const CREATE_TARGET = "create";

const NO_COLLECTIONS: GameCollection[] = [];
const NO_GAMES: CollectionGame[] = [];

type CollectionIndex = {
    rows: TrackedSetPickerGame[];
    titleKeys: Map<number, string>;
    progress: Map<number, NonNullable<MyGame["progress"]>>;
    elsewhere: Set<number>;
    versions: Map<number, number>;
    tags: Map<number, string>;
};

function indexCollection(games: CollectionGame[], listing: MyGamesList | null): CollectionIndex {
    const live = new Map((listing?.games ?? []).map((game) => [game.gameId, game]));
    const rows: TrackedSetPickerGame[] = [];
    const titleKeys = new Map<number, string>();
    const progress = new Map<number, NonNullable<MyGame["progress"]>>();
    const elsewhere = new Set<number>();
    const versions = new Map<number, number>();
    const tags = new Map<number, string>();
    for (const saved of games) {
        const mine = live.get(saved.gameId);
        const row = mine
            ? {
                gameId: mine.gameId,
                title: mine.title,
                imageIcon: mine.imageIcon,
                consoleName: mine.system,
                maxPossible: mine.progress?.maxPossible ?? mine.achievements ?? 0
            }
            : {
                gameId: saved.gameId,
                title: saved.title,
                imageIcon: saved.imageIcon,
                consoleName: saved.consoleName,
                maxPossible: saved.maxPossible
            };
        rows.push(row);
        titleKeys.set(row.gameId, searchKey(row.title));
        if (mine?.progress) {
            progress.set(row.gameId, mine.progress);
        }
        if (listing?.scanned && !mine?.onDevice) {
            elsewhere.add(row.gameId);
        }
        if (mine?.versions && mine.versions >= 2) {
            versions.set(row.gameId, mine.versions);
        }
        if (mine?.tags?.length) {
            tags.set(row.gameId, tagLine(mine.tags));
        }
    }
    rows.sort(byTitle);
    return { rows, titleKeys, progress, elsewhere, versions, tags };
}

type MyCollectionsSearchProps = {
    language: LanguageCode;
    showIcons: boolean;
    stepBackRef: MutableRefObject<() => boolean>;
    onPick: (game: TrackedSetPickerGame) => void;
    actions?: SearchGameActions;
};

export function MyCollectionsSearch(props: MyCollectionsSearchProps) {
    const { language, showIcons, onPick, actions } = props;
    const collections = useGameCollections();
    const listing = useMyGames().listing;

    const [openId, setOpenId] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [preferredId, setPreferredId] = useState(CREATE_TARGET);
    const [, setLandings] = useState(0);
    const [floor, setFloor] = useState({ step: "", height: 0 });

    const rootRef = useRef<HTMLDivElement | null>(null);
    const pendingFocusRef = useRef<string | null>(null);
    const heldUntilRef = useRef<GameCollection[] | null>(null);
    const openAtRef = useRef<(key: string) => void>(() => undefined);

    const sorted = useMemo(() => sortedCollections(collections ?? NO_COLLECTIONS, language), [collections, language]);
    const open = openId === null ? null : sorted.find((collection) => collection.id === openId) ?? null;
    const inCollection = open !== null;
    const index = useMemo(() => indexCollection(open?.games ?? NO_GAMES, listing), [open, listing]);

    useLayoutEffect(function focusPendingRow() {
        const key = pendingFocusRef.current;
        const root = rootRef.current;
        if (!key || !root || (heldUntilRef.current !== null && heldUntilRef.current === collections)) {
            return;
        }
        heldUntilRef.current = null;
        const target = root.querySelector(
            `[data-focus-key="${key}"] button, [data-focus-key="${key}"] [tabindex]`
        ) as HTMLElement | null;
        if (!target) {
            return;
        }
        pendingFocusRef.current = null;
        target.focus();
    });

    const step = open ? open.id : "";
    useLayoutEffect(function holdListHeight() {
        const root = rootRef.current;
        if (!root) {
            return;
        }
        if (floor.step !== step) {
            setFloor({ step, height: 0 });
            return;
        }
        if (root.offsetHeight > floor.height) {
            setFloor({ step, height: root.offsetHeight });
            return;
        }
        giveBackRoom();
    });

    function giveBackRoom() {
        const root = rootRef.current;
        const scroller = root ? findScroller(root) : null;
        const content = root?.lastElementChild as HTMLElement | null | undefined;
        if (!root || !scroller || !content) {
            return;
        }
        const natural = content.offsetTop + content.offsetHeight - root.offsetTop;
        const below = Math.floor(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
        setFloor((held) => {
            const spare = held.height - natural;
            if (spare <= 0) {
                return held;
            }
            if (scroller.scrollHeight - spare <= scroller.clientHeight) {
                return { step: held.step, height: natural };
            }
            return below > 0 ? { step: held.step, height: held.height - Math.min(below, spare) } : held;
        });
    }

    function land(key: string) {
        pendingFocusRef.current = key;
        heldUntilRef.current = null;
        if (key === CREATE_KEY) {
            setPreferredId(CREATE_TARGET);
        }
        else if (key.startsWith(ROW_PREFIX)) {
            if (key !== ROW_PREFIX + FAVORITES_ID) {
                openAtRef.current(key);
            }
            setPreferredId(key.slice(ROW_PREFIX.length));
        }
        setLandings((was) => was + 1);
    }

    function targetFocused(target: string) {
        const key = target === CREATE_TARGET ? CREATE_KEY : ROW_PREFIX + target;
        if (pendingFocusRef.current !== null && pendingFocusRef.current !== key) {
            pendingFocusRef.current = null;
        }
        setPreferredId((was) => (was === target ? was : CREATE_TARGET));
    }

    function openCollection(collection: GameCollection) {
        pendingFocusRef.current = "collections:back";
        heldUntilRef.current = null;
        setQuery("");
        setOpenId(collection.id);
    }

    function backToCollections() {
        pendingFocusRef.current = ROW_PREFIX + (open ? open.id : FAVORITES_ID);
        heldUntilRef.current = null;
        setPreferredId(open ? open.id : FAVORITES_ID);
        setQuery("");
        setOpenId(null);
    }

    props.stepBackRef.current = () => {
        if (!inCollection) {
            return false;
        }
        backToCollections();
        return true;
    };

    function askName(initialName: string | undefined, origin: string, save: (name: string) => ReturnType<typeof createCollection>) {
        showManagedModal((close) => (
            <CollectionNameModal
                language={language}
                initialName={initialName}
                onSubmit={save}
                close={() => {
                    close();
                    land(origin);
                }}
            />
        ));
    }

    function create() {
        askName(undefined, CREATE_KEY, (name) => createCollection(name, language));
    }

    function rename(collection: GameCollection) {
        askName(collection.name, ROW_PREFIX + collection.id, (name) => renameCollection(collection.id, name, language));
    }

    function remove(collection: GameCollection) {
        const rest = sorted.filter((entry) => entry.id !== FAVORITES_ID);
        const at = rest.findIndex((entry) => entry.id === collection.id);
        const remaining = rest.filter((entry) => entry.id !== collection.id);
        const heir = remaining[Math.max(0, Math.min(at, remaining.length - 1))];
        const heirId = heir ? heir.id : FAVORITES_ID;
        const key = ROW_PREFIX + heirId;
        pendingFocusRef.current = key;
        heldUntilRef.current = collections;
        void deleteCollection(collection.id).then((result) => {
            forgetLanding(result.ok, key);
            if (result.ok) {
                setPreferredId(heirId);
            }
        });
    }

    function forgetLanding(ok: boolean, key: string) {
        if (!ok && pendingFocusRef.current === key) {
            pendingFocusRef.current = null;
            heldUntilRef.current = null;
        }
    }

    function removeGame(game: TrackedSetPickerGame, landKey: string) {
        if (!open) {
            return;
        }
        pendingFocusRef.current = landKey;
        heldUntilRef.current = collections;
        void removeFromCollection(open.id, game.gameId).then((result) => forgetLanding(result.ok, landKey));
    }

    if (collections === null) {
        return <div ref={rootRef} />;
    }

    const listEntry = preferredId === CREATE_TARGET ? NAV_ENTER_MAINTAIN_Y : NAV_ENTER_PREFERRED_CHILD;

    return (
        <div ref={rootRef} style={{ display: "flex", flexDirection: "column", gap: "10px", minHeight: floor.step === step && floor.height > 0 ? floor.height : undefined }}>
            {open === null && (
                <Focusable key="collections:list" navEntryPreferPosition={listEntry} resetNavOnEntry>
                    <CollectionList
                        collections={sorted}
                        language={language}
                        showIcons={showIcons}
                        openFirst={pendingFocusRef.current ?? undefined}
                        preferredId={preferredId}
                        onFocused={targetFocused}
                        openAtRef={openAtRef}
                        onOpen={openCollection}
                        onCreate={create}
                        onRename={rename}
                        onDelete={remove}
                    />
                </Focusable>
            )}

            {open !== null && (
                <Focusable key={`collections:games:${open.id}`}>
                    <MyGamesGameList
                        systemKey={open.id}
                        systemName={collectionLabel(open, language)}
                        rows={index.rows}
                        titleKeys={index.titleKeys}
                        progress={index.progress}
                        elsewhere={index.elsewhere}
                        versions={index.versions}
                        tags={index.tags}
                        query={query}
                        onQueryChange={setQuery}
                        language={language}
                        showIcons={showIcons}
                        refresh={null}
                        refreshStatus={null}
                        onPick={onPick}
                        actions={actions}
                        onBack={backToCollections}
                        keyPrefix="collections"
                        backLabel={t(language, "← Collections")}
                        emptyText={actions ? t(language, "No games in this collection yet. Press L2 on a game in My Games or All Games (RA) to add it.") : undefined}
                        onRemove={actions ? removeGame : undefined}
                    />
                </Focusable>
            )}
        </div>
    );
}

type CollectionListProps = {
    collections: GameCollection[];
    language: LanguageCode;
    showIcons: boolean;
    openFirst?: string;
    preferredId: string;
    openAtRef: MutableRefObject<(key: string) => void>;
    onFocused: (target: string) => void;
    onOpen: (collection: GameCollection) => void;
    onCreate: () => void;
    onRename: (collection: GameCollection) => void;
    onDelete: (collection: GameCollection) => void;
};

function CollectionList(props: CollectionListProps) {
    const { collections, language, showIcons } = props;

    const favorites = collections.find((collection) => collection.id === FAVORITES_ID) ?? null;
    const rest = useMemo(() => collections.filter((collection) => collection.id !== FAVORITES_ID), [collections]);
    const preferRow = props.preferredId !== FAVORITES_ID && rest.some((collection) => collection.id === props.preferredId);
    const preferCreate = props.preferredId === CREATE_TARGET;

    const collectionWindow = useSlidingWindow({
        items: rest,
        itemKey: (collection) => collection.id,
        focusKeyFor: (collection) => ROW_PREFIX + collection.id,
        windowId: "collections:list",
        heightScope: ["collections:list", getCurrentModalScale(), showIcons, language].join("|"),
        dynamicLoading: true,
        initialRows: 40,
        rowStep: 40,
        fullSteps: true,
        prefetchDistance: 12,
        sentinelRootMarginPx: 600,
        resetKey: `collections:list:${rest.length > 0}`,
        openFirst: props.openFirst
    });
    props.openAtRef.current = collectionWindow.openAt;

    const mounted = collectionWindow.mountedItems;
    const warmGames = useMemo(() => mosaicGames(favorites, mounted), [favorites, mounted]);
    useWarmWindowIcons(warmGames, showIcons);

    const callsRef = useRef(props);
    callsRef.current = props;
    const focusRef = useRef(collectionWindow.onItemFocus);
    focusRef.current = collectionWindow.onItemFocus;

    const rowList = useMemo<CollectionRowListProps>(() => ({
        language,
        showIcons,
        metrics: pickerRowMetrics(),
        keyPrefix: ROW_PREFIX,
        onOpen: (collection) => callsRef.current.onOpen(collection),
        onRename: (collection) => callsRef.current.onRename(collection),
        onDelete: (collection) => callsRef.current.onDelete(collection),
        onFocused: (collection) => callsRef.current.onFocused(collection.id),
        onRowFocus: (index) => {
            focusRef.current(index);
        }
    }), [language, showIcons]);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginBottom: "10px" }}>
            <div style={{ ...modalBodyStyle(), fontWeight: 700 }}>
                {t(language, "Pick a collection")}
            </div>
            <FocusTarget focusKey={CREATE_KEY}>
                <DialogButton
                    onClick={props.onCreate}
                    onGamepadFocus={() => props.onFocused(CREATE_TARGET)}
                    preferredFocus={preferCreate}
                    style={compactButtonStyle}
                >
                    {t(language, "Create Collection")}
                </DialogButton>
            </FocusTarget>
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                {favorites && (
                    <Focusable preferredFocus={props.preferredId === FAVORITES_ID}>
                        <CollectionRow collection={favorites} list={rowList} />
                    </Focusable>
                )}
                <Focusable
                    flow-children="column"
                    resetNavOnEntry
                    preferredFocus={preferRow}
                    navEntryPreferPosition={preferRow ? NAV_ENTER_PREFERRED_CHILD : NAV_ENTER_MAINTAIN_Y}
                    style={{ display: "flex", flexDirection: "column" }}
                >
                    <SlidingWindowRows list={collectionWindow}>
                        {collectionWindow.mountedItems.map((collection, i) => (
                            <Focusable key={`${collection.id}:${collection.name}`} preferredFocus={collection.id === props.preferredId} style={{ paddingBottom: "4px" }}>
                                <CollectionRow
                                    collection={collection}
                                    list={rowList}
                                    index={collectionWindow.start + i}
                                    onGamepadDirection={collectionWindow.guardTopRow(collectionWindow.start + i)}
                                />
                            </Focusable>
                        ))}
                    </SlidingWindowRows>
                </Focusable>
            </div>
        </div>
    );
}
