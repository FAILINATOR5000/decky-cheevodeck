import { Focusable, PanelSectionRow } from "@decky/ui";
import { useState } from "react";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { playOkSound } from "../../utils/navSound";
import { bodyTextStyle, warnAmber } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { TextViewerModal } from "../ui/TextViewerModal";

export function LaunchEnhancementsNote(props: { language: LanguageCode; mouseKeyboardMode: boolean }) {
    const { language, mouseKeyboardMode } = props;
    const [focused, setFocused] = useState(false);

    function openHelp() {
        playOkSound();
        showManagedModal((close) => (
            <TextViewerModal
                language={language}
                mouseKeyboardMode={mouseKeyboardMode}
                title={t(language, "Play and Play Together")}
                text={t(language, "help_dolphin_launch_enhancements")}
                close={close}
            />
        ));
    }

    return (
        <PanelSectionRow>
            <div style={{ width: "100%", padding: "4px 0" }}>
                <FocusTarget focusKey="dolphinMapper:launch-note" style={{ display: "flex", width: "100%" }}>
                    <Focusable
                        onActivate={openHelp}
                        noFocusRing
                        onGamepadFocus={() => setFocused(true)}
                        onGamepadBlur={() => setFocused(false)}
                        style={{ width: "100%", padding: "4px 6px", boxSizing: "border-box", ...focusReticle(focused, false) }}
                    >
                        <div style={{ ...bodyTextStyle(), color: warnAmber, opacity: 1 }}>
                            {t(language, "dolphin_launch_enhancements_note")}
                        </div>
                    </Focusable>
                </FocusTarget>
            </div>
        </PanelSectionRow>
    );
}
