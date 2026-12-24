import { useState } from "react";
import { Focusable } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { playOkSound } from "../../utils/navSound";
import { bodyTextStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { TextViewerModal } from "../ui/TextViewerModal";

const SHOWN_LINES = 4;

export function GameSummary(props: { language: LanguageCode; mouseKeyboardMode: boolean; title: string; text: string }) {
    const { language, mouseKeyboardMode, title, text } = props;
    const [focused, setFocused] = useState(false);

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
                style={{ width: "100%", ...focusReticle(focused) }}
            >
                <div
                    style={{
                        ...bodyTextStyle(),
                        textAlign: "left",
                        wordBreak: "break-word",
                        display: "-webkit-box",
                        WebkitBoxOrient: "vertical",
                        WebkitLineClamp: SHOWN_LINES,
                        overflow: "hidden"
                    }}
                >
                    {text}
                </div>
            </Focusable>
        </FocusTarget>
    );
}
