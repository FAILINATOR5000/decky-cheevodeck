import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { retroarchMenuHotkey, setRetroarchMenuCombo, type RetroArchMenuStatus } from "../../api";
import { t, type LanguageCode } from "../../locales";
import { logError } from "../../utils/errors";
import { modalSize } from "../../utils/scale";
import { bodyTextStyle } from "../../utils/style";
import { OptionRow } from "../game/ControlsModal";
import { Bullet, ComboValue, fill, Glyphs, KEY_STYLE, onComboChange, showComboList } from "./ComboListModal";

type RetroArchMenuHotkeyProps = {
    language: LanguageCode;
    focusKey: string;
    focusFallback: string[];
    modal?: boolean;
    size?: number;
    disabled?: boolean;
    outerStyle?: CSSProperties;
    heading?: ReactNode;
};

let lastStatus: RetroArchMenuStatus | null = null;

export function RetroArchMenuHotkey(props: RetroArchMenuHotkeyProps) {
    const { language, focusKey, modal = false } = props;
    const [status, setStatus] = useState<RetroArchMenuStatus | null>(lastStatus);
    const opening = useRef(false);

    function show(next: RetroArchMenuStatus) {
        lastStatus = next;
        setStatus(next);
    }

    function refresh() {
        retroarchMenuHotkey()
            .then((next) => {
                if (next) {
                    show(next);
                }
            })
            .catch((e) => logError("read RetroArch's menu combo", e));
    }

    useEffect(() => {
        refresh();
        return onComboChange(refresh);
    }, []);

    if (!status?.found) {
        return null;
    }

    function problemText(error: string | undefined) {
        if (error === "running") {
            return t(language, "Close RetroArch first.");
        }
        return error === "same_combo" ? t(language, "Used by Quit Combo") : t(language, "Couldn't change RetroArch's settings.");
    }

    async function pickCombo(value: string): Promise<string> {
        try {
            const result = await setRetroarchMenuCombo(value);
            if (result?.ok) {
                show(result);
                return "";
            }
            return problemText(result?.error);
        }
        catch (e) {
            logError("change RetroArch's menu combo", e);
            return problemText(undefined);
        }
    }

    async function openList() {
        if (opening.current) {
            return;
        }
        opening.current = true;
        const fresh = await retroarchMenuHotkey().catch((e) => {
            logError("read RetroArch's menu combo", e);
            return status;
        });
        opening.current = false;
        if (!fresh?.found) {
            return;
        }
        lastStatus = fresh;
        showComboList({
            language,
            title: t(language, "Menu Combo"),
            current: fresh.value,
            choices: fresh.choices,
            taken: { value: fresh.quit, label: t(language, "Used by Quit Combo") },
            onPick: pickCombo
        });
    }

    const size = props.size ?? 16;
    const gap = modal ? modalSize(size) * 1.4 : 8;
    const textStyle: CSSProperties = modal ? { fontSize: `${modalSize(size)}px`, lineHeight: 1.4 } : bodyTextStyle();

    return (
        <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: `${gap}px`, ...props.outerStyle }}>
            {props.heading}
            <OptionRow
                focusKey={focusKey}
                focusFallback={props.focusFallback}
                label={t(language, "RetroArch Menu Combo (For Every Game)")}
                note={t(language, "help_retroarch_menu_combo")}
                value={(
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                        <ComboValue language={language} value={status.value} choices={status.choices} />
                    </span>
                )}
                disabled={props.disabled}
                onClick={() => void openList()}
            />
            {status.value !== "0" && status.value === status.quit && (
                <Bullet focusKey={`${focusKey}:note:clash`} style={textStyle}>{t(language, "Same buttons as the Quit Combo")}</Bullet>
            )}
            {status.others.map((note) => (
                <Bullet key={note.kind} focusKey={`${focusKey}:note:${note.kind}`} style={textStyle}>
                    {note.kind === "binds"
                        ? fill(t(language, "retroarch_menu_found"), "{{combo}}", <Glyphs buttons={note.buttons} />)
                        : fill(t(language, "retroarch_menu_keyboard"), "{{key}}", <span style={KEY_STYLE}>{note.key}</span>)}
                </Bullet>
            ))}
        </div>
    );
}
