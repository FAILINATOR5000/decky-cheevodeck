import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { DialogButton, Focusable } from "@decky/ui";

import { useResilientGameIcon } from "../../hooks/useResilientGameIcon";
import { t, type LanguageCode } from "../../locales";
import type { GameSetRow } from "../../types";
import { NOTES_DOT_KEYFRAMES, NOTES_DOT_PULSE, bodyTextStyle, warnAmber } from "../../utils/style";
import { FadeImage } from "../ui/FadeImage";
import { FocusTarget } from "../ui/FocusTarget";

const TILE_PX = 36;
const TILE_PAD_PX = 2;
const TILE_GAP_PX = 5;
const ARROW_WIDTH_PX = 22;
const ROW_PAD_PX = 4;

const SET_STRIP_STYLES = `
.da-set-tile { background: transparent !important; }
.da-set-tile.gpfocus { box-shadow: 0 0 0 2px #ffffff !important; }
`;

function ChevronIcon(props: { direction: "left" | "right" }) {
    return (
        <svg viewBox="0 0 24 24" width="14" height="14" focusable="false">
            <path
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                d={props.direction === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}
            />
        </svg>
    );
}

function SetTile(props: {
    set: GameSetRow;
    focusKey: string;
    focusFallback: string[];
    viewed: boolean;
    dot: boolean;
    onPress: () => void;
    onFocused: () => void;
}) {
    const { iconDataUri, cold } = useResilientGameIcon(props.set.gameId, props.set.imageIcon, "SetStrip icon");
    const box = TILE_PX + TILE_PAD_PX * 2;
    return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "3px", flexShrink: 0 }}>
            <FocusTarget focusKey={props.focusKey} focusFallback={props.focusFallback} style={{ display: "flex", position: "relative" }}>
                <DialogButton
                    className="da-set-tile"
                    onClick={props.onPress}
                    onGamepadFocus={props.onFocused}
                    style={{
                        minWidth: 0,
                        width: `${box}px`,
                        height: `${box}px`,
                        padding: `${TILE_PAD_PX}px`,
                        borderRadius: "5px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                    }}
                >
                    {iconDataUri ? (
                        <FadeImage
                            src={iconDataUri}
                            fadeOnLoad={cold}
                            style={{
                                width: `${TILE_PX}px`,
                                height: `${TILE_PX}px`,
                                borderRadius: "3px",
                                objectFit: "cover",
                                display: "block"
                            }}
                        />
                    ) : (
                        <div
                            style={{
                                width: `${TILE_PX}px`,
                                height: `${TILE_PX}px`,
                                borderRadius: "3px",
                                background: "rgba(255,255,255,0.06)"
                            }}
                        />
                    )}
                </DialogButton>
                {props.dot && (
                    <div
                        style={{
                            position: "absolute",
                            top: "1px",
                            right: "1px",
                            width: "8px",
                            height: "8px",
                            borderRadius: "50%",
                            background: warnAmber,
                            boxShadow: "0 0 0 1px rgba(0,0,0,0.4)",
                            animation: NOTES_DOT_PULSE,
                            pointerEvents: "none"
                        }}
                    >
                        <style>{NOTES_DOT_KEYFRAMES}</style>
                    </div>
                )}
            </FocusTarget>
            <div
                style={{
                    width: `${TILE_PX - 8}px`,
                    height: "2px",
                    borderRadius: "1px",
                    background: props.viewed ? "#e6e6e6" : "transparent"
                }}
            />
        </div>
    );
}

export function SetStrip(props: {
    sets: GameSetRow[];
    viewedId: number | null;
    keyPrefix: string;
    fallbackKey: string;
    language: LanguageCode;
    onView: (set: GameSetRow) => void;
    badge?: ReactNode;
    dots?: Record<string, boolean>;
}) {
    const { sets, viewedId, keyPrefix, fallbackKey, language, onView, badge } = props;
    const stripRef = useRef<HTMLDivElement | null>(null);
    const [offStrip, setOffStrip] = useState({ before: 0, after: 0 });

    const measureStrip = useCallback(() => {
        const strip = stripRef.current;
        if (!strip) {
            return;
        }
        const left = strip.scrollLeft;
        const right = left + strip.clientWidth;
        let before = 0;
        let after = 0;
        for (const child of Array.from(strip.children) as HTMLElement[]) {
            if (child.offsetLeft < left - 1) {
                before += 1;
            }
            else if (child.offsetLeft + child.offsetWidth > right + 1) {
                after += 1;
            }
        }
        setOffStrip((current) => (current.before === before && current.after === after ? current : { before, after }));
    }, []);

    useLayoutEffect(measureStrip, [measureStrip, sets]);

    useEffect(() => {
        const strip = stripRef.current;
        const win = strip?.ownerDocument?.defaultView as any;
        if (!strip || !win?.ResizeObserver) {
            return;
        }
        const observer = new win.ResizeObserver(measureStrip);
        observer.observe(strip);
        return () => observer.disconnect();
    }, [measureStrip]);

    function revealTile(index: number) {
        const strip = stripRef.current;
        const node = strip?.children[index] as HTMLElement | undefined;
        if (!strip || !node) {
            return;
        }
        const left = strip.scrollLeft;
        const width = strip.clientWidth;
        if (node.offsetLeft - ROW_PAD_PX < left) {
            strip.scrollLeft = node.offsetLeft - ROW_PAD_PX;
        }
        else if (node.offsetLeft + node.offsetWidth + ROW_PAD_PX > left + width) {
            strip.scrollLeft = node.offsetLeft + node.offsetWidth + ROW_PAD_PX - width;
        }
        measureStrip();
    }

    function scrollStrip(direction: number) {
        const strip = stripRef.current;
        if (!strip) {
            return;
        }
        const left = strip.scrollLeft;
        const width = strip.clientWidth;
        const children = Array.from(strip.children) as HTMLElement[];
        if (direction > 0) {
            const next = children.find((child) => child.offsetLeft + child.offsetWidth > left + width + 1);
            if (next) {
                strip.scrollLeft = next.offsetLeft + next.offsetWidth - width;
            }
        }
        else {
            const previous = [...children].reverse().find((child) => child.offsetLeft < left - 1);
            if (previous) {
                strip.scrollLeft = previous.offsetLeft - ROW_PAD_PX;
            }
        }
        measureStrip();
    }

    const scrolls = offStrip.before + offStrip.after > 0;
    const tileKey = (set: GameSetRow) => `${keyPrefix}:set:${set.gameId}`;
    const viewed = sets.find((set) => set.gameId === viewedId) ?? null;
    const arrowStyle = {
        minWidth: 0,
        width: `${ARROW_WIDTH_PX}px`,
        height: `${TILE_PX + TILE_PAD_PX * 2}px`,
        padding: "0",
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
    };

    return (
        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "2px" }}>
            <style>{SET_STRIP_STYLES}</style>
            <Focusable flow-children="row" style={{ width: "100%", display: "flex", alignItems: "flex-start", gap: "4px" }}>
                {scrolls && (
                    <div style={{ display: "flex", paddingTop: "4px" }}>
                        <DialogButton
                            focusable={false}
                            onClick={() => scrollStrip(-1)}
                            style={{ ...arrowStyle, opacity: offStrip.before > 0 ? 1 : 0.35 }}
                        >
                            <ChevronIcon direction="left" />
                        </DialogButton>
                    </div>
                )}
                <div
                    ref={stripRef}
                    onScroll={measureStrip}
                    style={{
                        position: "relative",
                        display: "flex",
                        gap: `${TILE_GAP_PX}px`,
                        flex: "1 1 auto",
                        minWidth: 0,
                        overflowX: "hidden",
                        padding: `${ROW_PAD_PX}px`,
                        scrollBehavior: "smooth"
                    }}
                >
                    {sets.map((set, index) => (
                        <SetTile
                            key={set.gameId}
                            set={set}
                            focusKey={tileKey(set)}
                            focusFallback={[
                                ...(index + 1 < sets.length ? [tileKey(sets[index + 1])] : []),
                                ...(index > 0 ? [tileKey(sets[index - 1])] : []),
                                fallbackKey
                            ]}
                            viewed={set.gameId === viewedId}
                            dot={Boolean(props.dots?.[String(set.gameId)])}
                            onPress={() => onView(set)}
                            onFocused={() => revealTile(index)}
                        />
                    ))}
                </div>
                {scrolls && (
                    <div style={{ display: "flex", paddingTop: "4px" }}>
                        <DialogButton
                            focusable={false}
                            onClick={() => scrollStrip(1)}
                            style={{ ...arrowStyle, opacity: offStrip.after > 0 ? 1 : 0.35 }}
                        >
                            <ChevronIcon direction="right" />
                        </DialogButton>
                    </div>
                )}
            </Focusable>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: "8px", rowGap: "4px" }}>
                <div style={{ ...bodyTextStyle(), textAlign: "left", overflowWrap: "anywhere", minWidth: 0 }}>
                    {viewed == null ? "" : viewed.isCore
                        ? t(language, "Base Set")
                        : t(language, "Subset: {{name}}", { name: viewed.label ?? "" })}
                </div>
                {badge}
            </div>
        </div>
    );
}
