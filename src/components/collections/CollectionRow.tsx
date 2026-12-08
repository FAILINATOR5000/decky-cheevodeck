import React, { useMemo, useState } from "react";

import { t, type LanguageCode } from "../../locales";
import type { GameCollection } from "../../types";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { formatInteger } from "../../utils/format";
import { collectionLabel, collectionMosaic, FAVORITES_ID } from "../../utils/gameCollections";
import { BUTTON_OPTIONS, BUTTON_SECONDARY } from "../../utils/gamepadButtons";
import { playOkSound } from "../../utils/navSound";
import { achievementGreen, confirmAmber } from "../../utils/style";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { FocusableItem } from "../ui/FocusableItem";
import { SetMosaicSquare } from "../mastery/SetMosaicBanner";
import type { PickerRowMetrics } from "../pickers/PickerGameRow";

export type CollectionRowListProps = {
    language: LanguageCode;
    showIcons: boolean;
    metrics: PickerRowMetrics;
    keyPrefix: string;
    onOpen: (collection: GameCollection) => void;
    onRename?: (collection: GameCollection) => void;
    onDelete?: (collection: GameCollection) => void;
    onRowFocus?: (index: number) => void;
    onFocused?: (collection: GameCollection) => void;
};

type CollectionRowProps = {
    collection: GameCollection;
    list: CollectionRowListProps;
    index?: number;
    checked?: boolean;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

export const CollectionRow = React.memo(function CollectionRow(props: CollectionRowProps) {
    const { collection, list } = props;
    const { language, showIcons, metrics } = list;
    const [armed, setArmed] = useState(false);

    const mosaic = useMemo(() => collectionMosaic(collection), [collection]);

    const label = collectionLabel(collection, language);
    const editable = collection.id !== FAVORITES_ID && Boolean(list.onRename || list.onDelete);

    function handleFocus() {
        if (props.index !== undefined) {
            list.onRowFocus?.(props.index);
        }
        list.onFocused?.(collection);
    }

    function handleBlur() {
        setArmed(false);
    }

    function handleButtonDown(evt: { detail?: { button?: number; is_repeat?: boolean } }) {
        if (evt?.detail?.is_repeat || !editable) {
            return;
        }
        const button = evt?.detail?.button;
        if (button === BUTTON_OPTIONS) {
            setArmed(false);
            list.onRename?.(collection);
        }
        else if (button === BUTTON_SECONDARY) {
            playOkSound();
            if (!armed) {
                setArmed(true);
                return;
            }
            setArmed(false);
            list.onDelete?.(collection);
        }
    }

    const hints: ButtonHint[] = editable
        ? [
            { button: "y", label: t(language, "Rename") },
            {
                button: "x",
                label: armed
                    ? <span style={{ color: confirmAmber }}>{t(language, "Press again to delete")}</span>
                    : t(language, "Delete")
            }
        ]
        : [];

    return (
        <FocusableItem
            focusKey={`${list.keyPrefix}${collection.id}`}
            onClick={() => list.onOpen(collection)}
            onGamepadFocus={handleFocus}
            onGamepadBlur={handleBlur}
            onGamepadDirection={props.onGamepadDirection}
            onButtonDown={editable ? handleButtonDown : undefined}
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
                {showIcons && mosaic.length > 0 && <SetMosaicSquare entries={mosaic} size={metrics.iconSize} />}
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
                        {t(language, "{{label}} ({{count}})", { label, count: formatInteger(collection.games.length) })}
                        {props.checked && <span style={{ marginLeft: "8px", color: achievementGreen }}>✓</span>}
                    </div>
                    {hints.length > 0 && (
                        <div style={{ marginTop: "6px" }}>
                            <ButtonHints style={getCurrentControllerGlyphStyle()} hints={hints} dense />
                        </div>
                    )}
                </div>
            </div>
        </FocusableItem>
    );
});
