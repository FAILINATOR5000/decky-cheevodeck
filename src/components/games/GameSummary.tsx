import { useLayoutEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { playOkSound } from "../../utils/navSound";
import { bodyTextStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { TextViewerModal } from "../ui/TextViewerModal";

const SHOWN_LINES = 4;

const REST_AT_TOP_MS = 5000;
const MS_PER_LINE = 3000;
const REST_AT_END_MS = 9000;
const FADE_MS = 400;

export function GameSummary(props: { language: LanguageCode; mouseKeyboardMode: boolean; title: string; text: string }) {
    const { language, mouseKeyboardMode, title, text } = props;
    const [focused, setFocused] = useState(false);
    const boxRef = useRef<HTMLDivElement | null>(null);
    const textRef = useRef<HTMLDivElement | null>(null);
    const textStyle = bodyTextStyle();

    useLayoutEffect(() => {
        const box = boxRef.current;
        const moving = textRef.current;
        if (!focused || !box || !moving) {
            return undefined;
        }
        const hidden = moving.offsetHeight - box.clientHeight;
        if (!(hidden > 1)) {
            return undefined;
        }
        const scrolling = hidden / (box.clientHeight / SHOWN_LINES) * MS_PER_LINE;
        const duration = FADE_MS + REST_AT_TOP_MS + scrolling + REST_AT_END_MS + FADE_MS;
        const at = (ms: number) => ms / duration;
        const end = `translateY(${-hidden}px)`;
        const animation = moving.animate([
            { transform: "none", opacity: 0, offset: 0 },
            { transform: "none", opacity: 1, offset: at(FADE_MS) },
            { transform: "none", opacity: 1, offset: at(FADE_MS + REST_AT_TOP_MS) },
            { transform: end, opacity: 1, offset: at(FADE_MS + REST_AT_TOP_MS + scrolling) },
            { transform: end, opacity: 1, offset: at(duration - FADE_MS) },
            { transform: end, opacity: 0, offset: 1 }
        ], { duration, iterations: Infinity });
        animation.currentTime = FADE_MS;
        return () => animation.cancel();
    }, [focused, text, textStyle.fontSize]);

    function openReader() {
        playOkSound();
        showManagedModal((close) => (
            <TextViewerModal
                language={language}
                mouseKeyboardMode={mouseKeyboardMode}
                title={title}
                text={text}
                close={close}
            />
        ));
    }

    return (
        <FocusTarget
            focusKey="gameoverview:summary"
            focusFallback={["gameoverview:play:play", "gameoverview:header", "gameoverview:back"]}
            style={{ display: "flex", width: "100%", marginTop: "6px" }}
        >
            <Focusable
                onActivate={openReader}
                noFocusRing
                onGamepadFocus={() => setFocused(true)}
                onGamepadBlur={() => setFocused(false)}
                onOKActionDescription={t(language, "Show More")}
                style={{ width: "100%", ...focusReticle(focused, false) }}
            >
                <div
                    ref={boxRef}
                    style={{
                        ...textStyle,
                        textAlign: "left",
                        wordBreak: "break-word",
                        maxHeight: `${SHOWN_LINES * Number(textStyle.lineHeight)}em`,
                        overflow: "hidden",
                        ...(focused ? null : { display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: SHOWN_LINES })
                    }}
                >
                    {focused ? <div ref={textRef}>{text}</div> : text}
                </div>
            </Focusable>
        </FocusTarget>
    );
}
