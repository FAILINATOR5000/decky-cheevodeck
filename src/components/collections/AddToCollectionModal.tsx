import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useMemo, useRef, useState } from "react";

import { useSlidingWindow } from "../../hooks/useSlidingWindow";
import { t, type LanguageCode } from "../../locales";
import type { GameCollection, TrackedSetPickerGame } from "../../types";
import {
    addToCollection,
    createCollection,
    FAVORITES_ID,
    loadGameCollections,
    mosaicGames,
    removeFromCollection,
    sortedCollections,
    useGameCollections
} from "../../utils/gameCollections";
import { showManagedModal } from "../../utils/modalRegistry";
import { getCurrentModalScale, modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { compactButtonStyle, FADE_IN_KEYFRAMES, modalBodyStyle } from "../../utils/style";
import { pickerRowMetrics, useWarmWindowIcons } from "../pickers/PickerGameRow";
import { ErrorText } from "../ui/ErrorText";
import { FocusTarget } from "../ui/FocusTarget";
import { SlidingWindowRows } from "../ui/SlidingWindowRows";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { CollectionNameModal } from "./CollectionNameModal";
import { CollectionRow, type CollectionRowListProps } from "./CollectionRow";

const NAV_ENTER_MAINTAIN_Y = 3;
const NAV_ENTER_PREFERRED_CHILD = 4;

type AddToCollectionModalProps = {
    language: LanguageCode;
    showIcons: boolean;
    game: TrackedSetPickerGame;
    close: () => void;
};

function AddToCollectionModal(props: AddToCollectionModalProps) {
    const { language, showIcons, game, close } = props;
    const collections = useGameCollections();
    const [error, setError] = useState("");
    const busyRef = useRef(false);
    const closedRef = useRef(false);

    useEffect(() => {
        if (collections === null) {
            loadGameCollections();
        }
    }, []);

    const sorted = useMemo(() => sortedCollections(collections ?? [], language), [collections, language]);
    const favorites = sorted.find((collection) => collection.id === FAVORITES_ID) ?? null;
    const rest = useMemo(() => sorted.filter((collection) => collection.id !== FAVORITES_ID), [sorted]);
    const holding = useMemo(() => new Set(sorted
        .filter((collection) => collection.games.some((saved) => saved.gameId === game.gameId))
        .map((collection) => collection.id)), [sorted, game.gameId]);

    const collectionWindow = useSlidingWindow({
        items: rest,
        itemKey: (collection) => collection.id,
        focusKeyFor: (collection) => `collections:add:${collection.id}`,
        windowId: "collections:add",
        heightScope: ["collections:add", getCurrentModalScale(), showIcons, language].join("|"),
        dynamicLoading: true,
        initialRows: 40,
        rowStep: 40,
        fullSteps: true,
        prefetchDistance: 12,
        sentinelRootMarginPx: 600,
        resetKey: `collections:add:${rest.length > 0}`
    });
    const mounted = collectionWindow.mountedItems;
    const warmGames = useMemo(() => mosaicGames(favorites, mounted), [favorites, mounted]);
    useWarmWindowIcons(warmGames, showIcons);

    async function pick(collection: GameCollection) {
        if (busyRef.current) {
            return;
        }
        busyRef.current = true;
        const result = holding.has(collection.id)
            ? await removeFromCollection(collection.id, game.gameId)
            : await addToCollection(collection.id, game);
        busyRef.current = false;
        if (closedRef.current) {
            return;
        }
        if (result.ok) {
            leave();
            return;
        }
        setError(t(language, "Couldn't save your collections."));
    }

    function openCreate() {
        let created = false;
        showManagedModal((closeName) => (
            <CollectionNameModal
                language={language}
                onSubmit={async (name) => {
                    const result = await createCollection(name, language, game);
                    created = result.ok;
                    return result;
                }}
                close={() => {
                    closeName();
                    if (created) {
                        leave();
                    }
                }}
            />
        ));
    }

    function leave() {
        if (!closedRef.current) {
            closedRef.current = true;
            close();
        }
    }

    const pickRef = useRef(pick);
    pickRef.current = pick;
    const focusRef = useRef(collectionWindow.onItemFocus);
    focusRef.current = collectionWindow.onItemFocus;

    const rowList = useMemo<CollectionRowListProps>(() => ({
        language,
        showIcons,
        metrics: pickerRowMetrics(),
        keyPrefix: "collections:add:",
        onOpen: (collection) => {
            void pickRef.current(collection);
        },
        onRowFocus: (index) => {
            focusRef.current(index);
        }
    }), [language, showIcons]);

    return (
        <ModalRoot onCancel={leave} onEscKeypress={leave}>
            <SnapshotHotkey language={language} />
            <style>{FADE_IN_KEYFRAMES}</style>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "4px" }}>
                {t(language, "Add to Collection")}
            </div>
            <div style={{ ...modalBodyStyle(), fontWeight: 700, wordBreak: "break-word" }}>
                {game.title}
            </div>
            <div style={{ ...modalBodyStyle(), marginBottom: "12px" }}>
                {t(language, "Select a collection to add this game to.")}
            </div>

            <Focusable
                key="collections:add"
                navEntryPreferPosition={NAV_ENTER_PREFERRED_CHILD}
                scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}
                style={{ display: "flex", flexDirection: "column", gap: "8px" }}
            >
                <FocusTarget focusKey="collections:add:create">
                    <DialogButton onClick={openCreate} style={compactButtonStyle}>
                        {t(language, "Create Collection")}
                    </DialogButton>
                </FocusTarget>
                {error && <ErrorText modal>{error}</ErrorText>}
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {favorites && (
                        <Focusable preferredFocus>
                            <CollectionRow collection={favorites} list={rowList} checked={holding.has(favorites.id)} />
                        </Focusable>
                    )}
                    <Focusable
                        flow-children="column"
                        resetNavOnEntry
                        navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                        style={{ display: "flex", flexDirection: "column" }}
                    >
                        <SlidingWindowRows list={collectionWindow}>
                            {collectionWindow.mountedItems.map((collection, i) => (
                                <div key={collection.id} style={{ paddingBottom: "4px" }}>
                                    <CollectionRow
                                        collection={collection}
                                        list={rowList}
                                        checked={holding.has(collection.id)}
                                        index={collectionWindow.start + i}
                                        onGamepadDirection={collectionWindow.guardTopRow(collectionWindow.start + i)}
                                    />
                                </div>
                            ))}
                        </SlidingWindowRows>
                    </Focusable>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export function showAddToCollection(options: Omit<AddToCollectionModalProps, "close">) {
    showManagedModal((close) => <AddToCollectionModal {...options} close={close} />);
}
