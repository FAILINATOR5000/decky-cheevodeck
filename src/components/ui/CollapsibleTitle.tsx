import type { CSSProperties } from "react";
import { CollapseToggleButton } from "./CollapseToggleButton";

export type CollapsibleTitleProps = {
    label: string;
    collapsed: boolean;
    focusKey: string;
    focusFallback?: string[];
    disabled?: boolean;
    preserveCase?: boolean;
    bold?: boolean;
    labelStyle?: CSSProperties;
    onToggle: () => void;
    onGamepadFocus?: () => void;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

export function CollapsibleTitle(props: CollapsibleTitleProps) {
    return (
        <div style={{ display: "flex", width: "100%", alignItems: "flex-start", gap: "8px" }}>
            <div
                style={{
                    flex: 1,
                    minWidth: 0,
                    overflowWrap: "break-word",
                    fontWeight: props.bold ? 700 : undefined,
                    textTransform: props.preserveCase ? "none" : "uppercase",
                    ...props.labelStyle
                }}
            >
                {props.label}
            </div>
            <CollapseToggleButton
                collapsed={props.collapsed}
                focusKey={props.focusKey}
                focusFallback={props.focusFallback}
                disabled={props.disabled}
                onToggle={props.onToggle}
                onGamepadFocus={props.onGamepadFocus}
                onGamepadDirection={props.onGamepadDirection}
            />
        </div>
    );
}
