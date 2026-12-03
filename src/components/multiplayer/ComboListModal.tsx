import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { Fragment, useState, type CSSProperties, type ReactNode } from "react";
import type { RetroArchCombo } from "../../api";
import { t, type LanguageCode } from "../../locales";
import { getCurrentControllerGlyphStyle, resolveGlyphStyle, type GlyphButton } from "../../utils/controllerGlyphs";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { achievementGreen, modalBodyStyle } from "../../utils/style";
import { ButtonGlyph } from "../ui/ButtonGlyph";
import { ErrorText } from "../ui/ErrorText";
import { FocusableItem } from "../ui/FocusableItem";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const OFF = "0";
const NAV_ENTER_MAINTAIN_Y = 3;

export const KEY_STYLE: CSSProperties = {
    padding: "0 5px",
    borderRadius: "3px",
    background: "rgba(255, 255, 255, 0.14)",
    fontWeight: 600
};

const changeListeners = new Set<() => void>();

export function onComboChange(listener: () => void): () => void {
    changeListeners.add(listener);
    return () => {
        changeListeners.delete(listener);
    };
}

export function Bullet(props: { focusKey: string; style: CSSProperties; children: ReactNode }) {
    return (
        <HeadingStop focusKey={props.focusKey} style={props.style}>
            <span style={{ display: "flex", gap: "8px" }}>
                <span>•</span>
                <span style={{ flex: 1 }}>{props.children}</span>
            </span>
        </HeadingStop>
    );
}

const BUTTON_NAMES: Partial<Record<GlyphButton, string>> = {
    menu: "Start",
    view: "Select",
    l1: "L1",
    r1: "R1",
    l2: "L2",
    r2: "R2",
    l3: "L3",
    r3: "R3",
    y: "Y"
};

export function Glyphs(props: { buttons: GlyphButton[] }) {
    const style = resolveGlyphStyle(getCurrentControllerGlyphStyle());
    return (
        <>
            {props.buttons.map((button, index) => (
                <Fragment key={index}>
                    {index > 0 && " + "}
                    <ButtonGlyph button={button} style={style} size="1.2em" />
                </Fragment>
            ))}
        </>
    );
}

export function fill(text: string, placeholder: string, value: ReactNode) {
    const at = text.indexOf(placeholder);
    if (at < 0) {
        return text;
    }
    return <>{text.slice(0, at)}{value}{text.slice(at + placeholder.length)}</>;
}

function buttonNames(language: LanguageCode, buttons: GlyphButton[]): string {
    return buttons.map((button) => (button === "dpadDown" ? t(language, "D-Pad Down") : BUTTON_NAMES[button] ?? button)).join(" + ");
}

function comboNames(language: LanguageCode, combo: RetroArchCombo): string {
    const names = buttonNames(language, combo.buttons);
    return combo.hold ? t(language, "Hold {{button}}", { button: names }) : names;
}

export function ComboValue(props: { language: LanguageCode; value: string; choices: RetroArchCombo[] }) {
    const { language, value, choices } = props;
    if (value === OFF) {
        return <>{t(language, "Off")}</>;
    }
    const combo = choices.find((choice) => choice.value === value);
    if (!combo) {
        return <>{t(language, "Other ({{value}})", { value })}</>;
    }
    const glyphs = <Glyphs buttons={combo.buttons} />;
    return combo.hold ? fill(t(language, "Hold {{button}}"), "{{button}}", glyphs) : glyphs;
}

type ComboListModalProps = {
    language: LanguageCode;
    title: string;
    current: string;
    choices: RetroArchCombo[];
    taken: { value: string; label: string };
    onPick: (value: string) => Promise<string>;
    close: () => void;
};

function ComboListModal(props: ComboListModalProps) {
    const { language, title, current, choices, taken, onPick, close } = props;
    const [failure, setFailure] = useState("");
    const [saving, setSaving] = useState(false);
    const known = current === OFF || choices.some((choice) => choice.value === current);
    const values = [...(known ? [] : [current]), OFF, ...choices.map((choice) => choice.value)];
    const unavailable = (value: string) => value !== OFF && value !== current && value === taken.value;

    async function press(value: string) {
        if (saving || unavailable(value)) {
            return;
        }
        if (value === current) {
            close();
            return;
        }
        setSaving(true);
        setFailure("");
        const problem = await onPick(value);
        setSaving(false);
        if (problem) {
            setFailure(problem);
            return;
        }
        for (const listener of changeListeners) {
            listener();
        }
        close();
    }

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>{title}</div>
            <Focusable
                flow-children="column"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_MAINTAIN_Y}
                style={{ display: "flex", flexDirection: "column", gap: "6px" }}
            >
                {values.map((value) => {
                    const active = value === current;
                    const greyed = unavailable(value);
                    const shared = value !== OFF && value === taken.value;
                    const combo = choices.find((choice) => choice.value === value);
                    return (
                        <FocusableItem
                            key={value}
                            outerStyle={{ width: "100%", minWidth: 0 }}
                            focusKey={`combolist:${value}`}
                            onClick={() => void press(value)}
                            autoFocus={active}
                        >
                            <div style={{ width: "100%", display: "flex", alignItems: "center", textAlign: "left", gap: "12px", opacity: greyed ? 0.45 : 1 }}>
                                <span style={{ fontSize: `${modalSize(15)}px`, fontWeight: active ? 700 : 500, flex: 1, minWidth: 0 }}>
                                    <ComboValue language={language} value={value} choices={choices} />
                                </span>
                                {combo && (
                                    <span style={{ ...modalBodyStyle(), flexShrink: 0 }}>
                                        {shared ? taken.label : comboNames(language, combo)}
                                    </span>
                                )}
                                {active && <span style={{ color: achievementGreen, flexShrink: 0 }}>{"✔"}</span>}
                            </div>
                        </FocusableItem>
                    );
                })}
            </Focusable>
            {failure && <ErrorText modal>{failure}</ErrorText>}
            <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                <DialogButton onClick={close}>{t(language, "Close")}</DialogButton>
            </Focusable>
        </ModalRoot>
    );
}

export function showComboList(options: Omit<ComboListModalProps, "close">) {
    showManagedModal((close) => <ComboListModal {...options} close={close} />);
}
