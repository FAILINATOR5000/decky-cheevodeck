import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { retroarchQuitHotkey, setRetroarchQuitCombo, setRetroarchQuitConfirm, type RetroArchQuitStatus } from "../../api";
import { t, type LanguageCode } from "../../locales";
import { logError } from "../../utils/errors";
import { modalSize } from "../../utils/scale";
import { bodyTextStyle, warnAmber } from "../../utils/style";
import { ErrorText } from "../ui/ErrorText";
import { HeadingStop } from "../ui/HeadingStop";
import { OptionRow } from "../game/ControlsModal";
import { Bullet, ComboValue, fill, Glyphs, KEY_STYLE, onComboChange, showComboList } from "./ComboListModal";

type RetroArchQuitHotkeyProps = {
    language: LanguageCode;
    focusKey: string;
    focusFallback?: string[];
    modal?: boolean;
    divider?: boolean;
    intro?: ReactNode;
    size?: number;
    disabled?: boolean;
    outerStyle?: CSSProperties;
    heading?: ReactNode;
};

const ROWS_PX = 160;

let lastStatus: RetroArchQuitStatus | null = null;

export function RetroArchQuitHotkey(props: RetroArchQuitHotkeyProps) {
    const { language, focusKey, modal = false } = props;
    const [status, setStatus] = useState<RetroArchQuitStatus | null>(lastStatus);
    const [failure, setFailure] = useState("");
    const [saving, setSaving] = useState(false);
    const [loaded, setLoaded] = useState(lastStatus !== null);
    const opening = useRef(false);

    useEffect(() => {
        let live = true;
        retroarchQuitHotkey()
            .then((next) => {
                if (next) {
                    lastStatus = next;
                }
                if (live && next) {
                    setStatus(next);
                }
            })
            .catch((e) => logError("read RetroArch's quit combo", e))
            .finally(() => {
                if (live) {
                    setLoaded(true);
                }
            });
        return () => {
            live = false;
        };
    }, []);

    useEffect(() => onComboChange(() => {
        retroarchQuitHotkey()
            .then((next) => {
                if (next) {
                    show(next);
                }
            })
            .catch((e) => logError("read RetroArch's quit combo", e));
    }), []);

    if (!status?.found && !props.intro) {
        return null;
    }

    function show(next: RetroArchQuitStatus) {
        lastStatus = next;
        setStatus(next);
    }

    function problemText(error: string | undefined) {
        if (error === "running") {
            return t(language, "Close RetroArch first.");
        }
        return error === "same_combo" ? t(language, "Used by Menu Combo") : t(language, "Couldn't change RetroArch's settings.");
    }

    async function pickCombo(value: string): Promise<string> {
        try {
            const result = await setRetroarchQuitCombo(value);
            if (result?.ok) {
                show(result);
                setFailure("");
                return "";
            }
            return problemText(result?.error);
        }
        catch (e) {
            logError("change RetroArch's quit combo", e);
            return problemText(undefined);
        }
    }

    async function openList() {
        if (opening.current) {
            return;
        }
        opening.current = true;
        const fresh = await retroarchQuitHotkey().catch((e) => {
            logError("read RetroArch's quit combo", e);
            return status;
        });
        opening.current = false;
        if (!fresh?.found) {
            return;
        }
        lastStatus = fresh;
        showComboList({
            language,
            title: t(language, "Quit Combo"),
            current: fresh.value,
            choices: fresh.choices,
            taken: { value: fresh.menu, label: t(language, "Used by Menu Combo") },
            onPick: pickCombo
        });
    }

    async function changeConfirm(on: boolean) {
        if (saving) {
            return;
        }
        setSaving(true);
        setFailure("");
        try {
            const result = await setRetroarchQuitConfirm(on);
            if (result?.ok) {
                show(result);
            }
            else {
                setFailure(problemText(result?.error));
            }
        }
        catch (e) {
            logError("change RetroArch's Confirm Quit", e);
            setFailure(problemText(undefined));
        }
        finally {
            setSaving(false);
        }
    }

    const size = props.size ?? 16;
    const gap = modal ? modalSize(size) * 1.4 : 8;
    const textStyle: CSSProperties = modal ? { fontSize: `${modalSize(size)}px`, lineHeight: 1.4 } : bodyTextStyle();

    return (
        <div
            style={{
                width: "100%",
                display: "flex",
                flexDirection: "column",
                gap: `${gap}px`,
                ...(props.divider ? {
                    borderTop: "3px solid rgba(255,255,255,0.12)",
                    borderBottom: "3px solid rgba(255,255,255,0.12)",
                    padding: `${gap}px 0`,
                    marginBottom: `${gap}px`
                } : {}),
                ...props.outerStyle
            }}
        >
            {props.heading}
            {props.intro && (
                <HeadingStop focusKey={`${focusKey}:intro`} style={textStyle}>
                    {typeof props.intro === "string" ? (
                        <span style={{ display: "flex", gap: "8px" }}>
                            <span>•</span>
                            <span style={{ flex: 1 }}>{props.intro}</span>
                        </span>
                    ) : props.intro}
                </HeadingStop>
            )}
            {!loaded && <div style={{ height: `${ROWS_PX}px` }} />}
            {status?.found && (
                <OptionRow
                    focusKey={focusKey}
                    focusFallback={props.focusFallback}
                    label={t(language, "RetroArch Quit Combo (For Every Game)")}
                    note={t(language, "help_retroarch_quit_combo")}
                    value={(
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", flexWrap: "wrap" }}>
                            <ComboValue language={language} value={status.value} choices={status.choices} />
                        </span>
                    )}
                    disabled={props.disabled}
                    onClick={() => void openList()}
                />
            )}
            {status?.found && status.value !== "0" && status.value === status.menu && (
                <Bullet focusKey={`${focusKey}:note:clash`} style={textStyle}>{t(language, "Same buttons as the Menu Combo")}</Bullet>
            )}
            {(status?.others ?? []).map((note) => (
                <Bullet key={note.kind} focusKey={`${focusKey}:note:${note.kind}`} style={textStyle}>
                    {note.kind === "binds"
                        ? fill(t(language, "retroarch_quit_found"), "{{combo}}", <Glyphs buttons={note.buttons} />)
                        : fill(t(language, "retroarch_quit_keyboard"), "{{key}}", <span style={KEY_STYLE}>{note.key}</span>)}
                </Bullet>
            ))}
            {status?.found && (
                <OptionRow
                    focusKey={`${focusKey}:confirm`}
                    focusFallback={[focusKey]}
                    label={t(language, "Confirm Quit")}
                    note={(
                        <>
                            {t(language, "Press the quit combo twice to close RetroArch.")}
                            {!status.confirmCombo && (
                                <span style={{ color: warnAmber }}>
                                    {" "}{t(language, "With a quit combo, this needs a RetroArch newer than 1.22.2. It already works for RetroArch's exit hotkey.")}
                                </span>
                            )}
                        </>
                    )}
                    value={t(language, status.confirm ? "On" : "Off")}
                    disabled={props.disabled || saving}
                    onClick={() => void changeConfirm(!status.confirm)}
                />
            )}
            {failure && <ErrorText modal={modal}>{failure}</ErrorText>}
        </div>
    );
}
