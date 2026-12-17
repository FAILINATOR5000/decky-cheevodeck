import { useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useTabsScrollToTop } from "../../hooks/useTabsScrollToTop";
import { t, type LanguageCode } from "../../locales";
import type { PlaystylePreset } from "../../utils/options";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { modalBodyStyle } from "../../utils/style";
import { PLAYSTYLE_FRONT_END_PREVIEW, PLAYSTYLE_HUNTER_PREVIEW } from "../ui/playstylePreviews";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { withInlineTags } from "../ui/inlineTags";

type WelcomePlaystyleModalProps = {
    language: LanguageCode;
    initial: PlaystylePreset;
    onPick: (preset: PlaystylePreset) => void | Promise<void>;
    onDone?: () => void;
    onCancel: () => void;
    close: () => void;
};

const PLAYSTYLES: {
    id: PlaystylePreset;
    titleKey: string;
    image: string;
    accent: string;
    bulletKeys: string[];
}[] = [
    {
        id: "hunter",
        titleKey: "Achievement Hunter",
        image: PLAYSTYLE_HUNTER_PREVIEW,
        accent: "120,140,170",
        bulletKeys: ["playstyle_hunter_bullet1", "playstyle_hunter_bullet2", "playstyle_hunter_bullet3"]
    },
    {
        id: "frontend",
        titleKey: "Achievements + Front-End",
        image: PLAYSTYLE_FRONT_END_PREVIEW,
        accent: "110,180,120",
        bulletKeys: ["playstyle_frontend_bullet1", "playstyle_frontend_bullet2", "playstyle_frontend_bullet3"]
    }
];

const MODAL_WIDTH_CSS = `
.cheevo-welcome-playstyle-dialog.DialogContent, .cheevo-welcome-playstyle-dialog {
    width: 86vw;
    max-width: 780px;
}`;

export function WelcomePlaystyleModal(props: WelcomePlaystyleModalProps) {
    const { language, initial, onPick, onDone, onCancel, close } = props;

    const frameRef = useRef<HTMLDivElement | null>(null);
    useTabsScrollToTop(frameRef, "welcome-playstyle:card:", language);

    const initialRef = useRef<HTMLDivElement | null>(null);
    const [focusedPlaystyle, setFocusedPlaystyle] = useState<PlaystylePreset | null>(null);
    useEffect(function seedFocusOnInitial() {
        const target = initialRef.current?.querySelector("button, [tabindex]") as HTMLElement | null;
        if (target) {
            target.focus();
        }
    }, []);

    function pick(preset: PlaystylePreset) {
        close();
        void onPick(preset);
        onDone?.();
    }

    return (
        <ModalRoot onCancel={onCancel} onEscKeypress={onCancel} className="cheevo-welcome-playstyle-dialog">
            <SnapshotHotkey language={language} />
            <style>{MODAL_WIDTH_CSS}</style>

            <Focusable ref={frameRef} scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <HeadingStop focusKey="welcome-playstyle:heading" tint={false} style={{ flex: 1, minWidth: 0 }}
                    outerStyle={{ marginBottom: "10px" }}>
                    <div style={{ fontSize: `${modalSize(22)}px`, fontWeight: 700, marginBottom: "4px" }}>
                        {t(language, "Playstyle")}
                    </div>
                    <div style={{ fontSize: `${modalSize(14)}px`, lineHeight: 1.4 }}>
                        {t(language, "welcome_playstyle_intro")}
                    </div>
                </HeadingStop>

                <Focusable
                    flow-children="row"
                    style={{
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "flex-start",
                        gap: "12px"
                    }}
                >
                    {PLAYSTYLES.map((playstyle) => {
                        const isFocused = focusedPlaystyle === playstyle.id;

                        return (
                            <div
                                key={`welcome-playstyle:col:${playstyle.id}`}
                                style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}
                            >
                                <div
                                    style={{
                                        fontSize: `${modalSize(16)}px`,
                                        fontWeight: 700,
                                        textAlign: "center",
                                        marginBottom: "6px"
                                    }}
                                >
                                    {t(language, playstyle.titleKey)}
                                </div>

                                <div
                                    data-focus-key={`welcome-playstyle:card:${playstyle.id}`}
                                    ref={playstyle.id === initial ? initialRef : undefined}
                                    style={{ display: "flex" }}
                                >
                                    <DialogButton
                                        onClick={() => pick(playstyle.id)}
                                        onGamepadFocus={() => setFocusedPlaystyle(playstyle.id)}
                                        onGamepadBlur={() => setFocusedPlaystyle((current) => current === playstyle.id ? null : current)}
                                        style={{
                                            minWidth: 0,
                                            width: "100%",
                                            padding: "4px",
                                            display: "flex",
                                            background: isFocused ? "rgba(255,255,255,0.96)" : "rgba(24,24,24,0.78)",
                                            border: `1px solid rgba(${playstyle.accent},${isFocused ? 0.85 : 0.4})`,
                                            boxShadow: isFocused
                                                ? `0 0 0 2px rgba(${playstyle.accent},0.85), 0 2px 8px rgba(0,0,0,0.45)`
                                                : "0 1px 3px rgba(0,0,0,0.3)",
                                            transition: "background 120ms ease, box-shadow 120ms ease, border-color 120ms ease"
                                        }}
                                    >
                                        <img
                                            src={playstyle.image}
                                            alt=""
                                            style={{
                                                display: "block",
                                                width: "100%",
                                                height: "auto",
                                                borderRadius: "4px",
                                                opacity: isFocused ? 1 : 0.7,
                                                transition: "opacity 120ms ease"
                                            }}
                                        />
                                    </DialogButton>
                                </div>

                                <div style={{ ...modalBodyStyle(), marginTop: "6px" }}>
                                    {playstyle.bulletKeys.map((bulletKey) => (
                                        <div key={bulletKey} style={{ display: "flex", gap: "6px" }}>
                                            <span>&bull;</span>
                                            <span>{t(language, bulletKey)}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                </Focusable>

                <HeadingStop focusKey="welcome-playstyle:data" tint={false} style={{ flex: 1, minWidth: 0 }}
                    outerStyle={{ marginTop: "10px" }}>
                    <div style={modalBodyStyle()}>{t(language, "welcome_playstyle_data")}</div>
                </HeadingStop>

                <HeadingStop focusKey="welcome-playstyle:footer" tint={false} style={{ flex: 1, minWidth: 0 }}
                    outerStyle={{ marginTop: "8px" }}>
                    <div style={{ ...modalBodyStyle(), opacity: 0.7 }}>
                        {withInlineTags(t(language, "welcome_playstyle_footer"))}
                    </div>
                </HeadingStop>
            </Focusable>
        </ModalRoot>
    );
}
