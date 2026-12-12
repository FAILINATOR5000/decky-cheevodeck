import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Focusable } from "@decky/ui";

import { ButtonHints } from "../ui/ButtonHints";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { t, type LanguageCode } from "../../locales";
import type { FriendRow } from "../../types";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { playToggleSound } from "../../utils/navSound";
import { latestRichPresence, subscribeRichPresence } from "../../utils/richPresence";
import { bodyTextStyle, headerCase } from "../../utils/style";
import { textSize } from "../../utils/scale";

const RULE_COLOR = "rgba(255, 255, 255, 0.12)";
const RULE_INSET = 5;
const RULE: CSSProperties = {
    position: "absolute",
    left: `-${RULE_INSET}px`,
    right: `-${RULE_INSET}px`,
    height: "2px",
    borderRadius: "1px",
    background: RULE_COLOR,
    pointerEvents: "none"
};

type RichPresenceLineProps = {
    language: LanguageCode;
    gameId: number;
    bySet?: Record<string, string>;
    gameTitle: string | null;
    expanded: boolean;
    selfRow: FriendRow | null;
    onToggle: () => void;
    focusKey: string;
    focusFallback: string[];
};

export function RichPresenceLine(props: RichPresenceLineProps) {
    const { language, gameId, gameTitle, expanded, bySet } = props;
    const [focused, setFocused] = useState(false);
    const latest = useSyncExternalStore(subscribeRichPresence, latestRichPresence);
    let known = false;
    let saved: string | null = null;
    if (bySet !== undefined) {
        known = true;
        saved = bySet[String(gameId)] ?? "";
    }
    else if (latest !== null && latest.gameId === gameId) {
        known = true;
        saved = latest.message;
    }
    else if (props.selfRow?.lastGameId === gameId) {
        known = true;
        saved = props.selfRow.richPresence ?? null;
    }
    const message = known ? saved ?? t(language, "Playing {{game}}", { game: gameTitle ?? "" }) : null;
    const open = expanded && message !== null;
    const blockRef = useRef<HTMLDivElement | null>(null);
    const revealRef = useRef(false);

    useEffect(() => {
        if (!open || !revealRef.current) {
            return;
        }
        revealRef.current = false;
        blockRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, [open]);

    return (
        <FocusTarget
            focusKey={props.focusKey}
            focusFallback={props.focusFallback}
            style={{ display: "flex", width: "100%", marginTop: "6px" }}
        >
            <Focusable
                onActivate={() => {
                    revealRef.current = !expanded;
                    playToggleSound(!expanded);
                    props.onToggle();
                }}
                noFocusRing
                onGamepadFocus={() => setFocused(true)}
                onGamepadBlur={() => setFocused(false)}
                onOKActionDescription={t(language, expanded ? "Hide Status" : "Show Status")}
                style={open
                    ? { width: "100%", position: "relative", ...focusReticle(focused, false) }
                    : { width: "100%", padding: "5px 0" }}
            >
                {open && !focused && (
                    <>
                        <div style={{ ...RULE, top: `-${RULE_INSET}px` }} />
                        <div style={{ ...RULE, bottom: `-${RULE_INSET}px` }} />
                    </>
                )}
                {open ? (
                    <div
                        ref={blockRef}
                        style={{ display: "flex", flexDirection: "column", gap: "2px", textAlign: "left", scrollMarginBottom: "8px" }}
                    >
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                            <div
                                style={{
                                    fontSize: `${textSize(10)}px`,
                                    letterSpacing: "0.5px",
                                    textTransform: headerCase(),
                                    opacity: 0.6
                                }}
                            >
                                {t(language, "Latest Rich Presence")}
                            </div>
                            <div style={{ visibility: focused ? "visible" : "hidden" }}>
                                <ButtonHints
                                    dense
                                    style={getCurrentControllerGlyphStyle()}
                                    hints={[{ button: "a", label: t(language, "Minimize") }]}
                                />
                            </div>
                        </div>
                        <div style={{ ...bodyTextStyle(), wordBreak: "break-word" }}>
                            {message || "\u00a0"}
                        </div>
                    </div>
                ) : (
                    <div
                        style={{
                            height: "2px",
                            borderRadius: "1px",
                            background: focused ? "rgba(255, 255, 255, 0.9)" : RULE_COLOR
                        }}
                    />
                )}
            </Focusable>
        </FocusTarget>
    );
}
