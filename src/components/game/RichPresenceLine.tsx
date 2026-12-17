import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Focusable } from "@decky/ui";

import { ButtonHints } from "../ui/ButtonHints";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { t, type LanguageCode } from "../../locales";
import type { FriendRow } from "../../types";
import { useLatestRef } from "../../hooks/useLatestRef";
import { findScroller } from "../../hooks/useSlidingWindow";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { playToggleSound } from "../../utils/navSound";
import { latestRichPresence, subscribeRichPresence } from "../../utils/richPresence";
import { bodyTextStyle, headerCase } from "../../utils/style";
import { textSize } from "../../utils/scale";

const SLIDE_MS = 200;
const SEEN_RATIO = 0.95;
const SEEN_PAUSE_MS = 300;
const HOLD_RECHECK_MS = 1000;

function inView(frame: HTMLElement): boolean {
    const box = frame.getBoundingClientRect();
    if (box.height <= 0 || frame.clientWidth === 0) {
        return false;
    }
    const windowBottom = frame.ownerDocument.defaultView?.innerHeight ?? 0;
    const area = findScroller(frame)?.getBoundingClientRect();
    const top = Math.max(area ? area.top : 0, 0);
    const bottom = Math.min(area ? area.bottom : windowBottom, windowBottom);
    const shown = Math.min(box.bottom, bottom) - Math.max(box.top, top);
    return shown >= box.height * SEEN_RATIO;
}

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
    gameTitle: string | null;
    expanded: boolean;
    selfRow: FriendRow | null;
    onToggle: () => void;
    focusKey: string;
    focusFallback: string[];
};

export function RichPresenceLine(props: RichPresenceLineProps) {
    const { language, gameId, gameTitle, expanded } = props;
    const [focused, setFocused] = useState(false);
    const focusedRef = useLatestRef(focused);
    const latest = useSyncExternalStore(subscribeRichPresence, latestRichPresence);
    let known = false;
    let saved: string | null = null;
    if (latest !== null && latest.gameId === gameId) {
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

    const [heldText, setHeldText] = useState<string | null>(null);
    const shownText = heldText ?? message;
    const frameRef = useRef<HTMLDivElement | null>(null);
    const textRef = useRef<HTMLDivElement | null>(null);
    const textHeightRef = useRef<number | null>(null);
    const lastMessageRef = useRef<string | null>(null);
    const heldRef = useRef(false);
    const releaseRef = useRef<(() => void) | null>(null);

    function slideToText() {
        const frame = frameRef.current;
        const text = textRef.current;
        if (!frame || !text) {
            return;
        }
        const from = frame.getBoundingClientRect().height;
        const to = text.getBoundingClientRect().height;
        if (Math.abs(from - to) < 1) {
            frame.style.transition = "";
            frame.style.height = "";
            return;
        }
        frame.style.height = `${from}px`;
        void frame.offsetHeight;
        frame.style.transition = `height ${SLIDE_MS}ms ease`;
        frame.style.height = `${to}px`;
        const settle = (event: TransitionEvent) => {
            if (event.target !== frame) {
                return;
            }
            frame.removeEventListener("transitionend", settle);
            frame.style.transition = "";
            frame.style.height = "";
            if (to > from && focusedRef.current) {
                blockRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
        };
        frame.addEventListener("transitionend", settle);
    }

    function letGo() {
        heldRef.current = false;
        if (heldText !== null) {
            setHeldText(null);
        }
    }

    useLayoutEffect(() => {
        const frame = frameRef.current;
        const text = textRef.current;
        const previous = lastMessageRef.current;
        lastMessageRef.current = message;
        if (!frame || !text) {
            textHeightRef.current = null;
            letGo();
            return;
        }
        if (text.clientWidth === 0) {
            letGo();
            return;
        }
        if (message !== previous && previous !== null && heldText === null && !inView(frame)) {
            heldRef.current = true;
            setHeldText(previous);
            releaseRef.current?.();
            return;
        }
        const before = textHeightRef.current;
        const after = text.getBoundingClientRect().height;
        textHeightRef.current = after;
        if (before === null || Math.abs(before - after) < 1) {
            return;
        }
        const from = frame.style.height ? frame.getBoundingClientRect().height : before;
        frame.style.transition = "";
        frame.style.height = `${from}px`;
        slideToText();
    }, [shownText, open]);

    useEffect(() => {
        const frame = frameRef.current;
        const view = frame?.ownerDocument.defaultView;
        if (!frame || !view) {
            return;
        }
        const scroller = findScroller(frame);
        let pause: number | null = null;
        let recheck: number | null = null;
        const release = () => {
            if (!heldRef.current) {
                return;
            }
            if (!inView(frame)) {
                if (pause !== null) {
                    view.clearTimeout(pause);
                    pause = null;
                }
                return;
            }
            if (pause !== null) {
                return;
            }
            pause = view.setTimeout(() => {
                pause = null;
                if (heldRef.current && inView(frame)) {
                    heldRef.current = false;
                    setHeldText(null);
                }
            }, SEEN_PAUSE_MS);
        };
        const tick = () => {
            recheck = null;
            release();
            if (heldRef.current) {
                recheck = view.setTimeout(tick, HOLD_RECHECK_MS);
            }
        };
        releaseRef.current = () => {
            if (recheck !== null) {
                view.clearTimeout(recheck);
            }
            recheck = view.setTimeout(tick, HOLD_RECHECK_MS);
            release();
        };
        scroller?.addEventListener("scroll", release, { passive: true });
        const text = textRef.current;
        const resizes = new view.ResizeObserver(() => {
            if (text && text.clientWidth > 0) {
                textHeightRef.current = text.getBoundingClientRect().height;
            }
        });
        if (text) {
            resizes.observe(text);
        }
        return () => {
            if (pause !== null) {
                view.clearTimeout(pause);
            }
            if (recheck !== null) {
                view.clearTimeout(recheck);
            }
            releaseRef.current = null;
            scroller?.removeEventListener("scroll", release);
            resizes.disconnect();
        };
    }, [open]);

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
                        <div ref={frameRef} style={{ overflow: "hidden" }}>
                            <div
                                ref={textRef}
                                style={{ ...bodyTextStyle(), wordBreak: "break-word" }}
                            >
                                {shownText}
                            </div>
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
