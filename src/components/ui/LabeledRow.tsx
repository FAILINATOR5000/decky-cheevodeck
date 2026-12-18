import React from "react";
import { PanelSectionRow } from "@decky/ui";
import { FocusableItem } from "./FocusableItem";
import { bodyTextStyle } from "../../utils/style";

export type LabeledRowProps = {
    label: React.ReactNode;
    value: React.ReactNode;
    focusKey?: string;
    focusFallback?: string[];
    onClick?: () => void | Promise<void>;
    disabled?: boolean;
    autoFocus?: boolean;
    outerStyle?: React.CSSProperties;
    gap?: number;
    accentColor?: string;
    underlineColor?: string;
    scrollMarginTop?: number;
    bottomSeparator?: "standard" | "thick" | "none";
    labelStyle?: React.CSSProperties;
    onMenuButton?: () => void;
    onButtonDown?: (evt: { detail?: { button?: number } }) => void;
    onGamepadFocus?: () => void;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
    actionDescriptionMap?: Record<number, React.ReactNode>;
    help?: React.ReactNode;
    modalHelp?: boolean;
};

export function LabeledRow(props: LabeledRowProps) {
    const {
        label,
        value,
        focusKey,
        onClick,
        disabled,
        autoFocus,
        outerStyle,
        gap = 8,
        accentColor,
        underlineColor,
        scrollMarginTop,
        bottomSeparator = "standard",
        labelStyle,
        help,
        modalHelp
    } = props;

    const row = (
        <FocusableItem
            onMenuButton={props.onMenuButton}
            onButtonDown={props.onButtonDown}
            onGamepadFocus={props.onGamepadFocus}
            onGamepadDirection={props.onGamepadDirection}
            actionDescriptionMap={props.actionDescriptionMap}
            outerStyle={outerStyle}
            focusKey={focusKey}
            focusFallback={props.focusFallback}
            onClick={onClick}
            disabled={disabled}
            autoFocus={autoFocus}
            scrollMarginTop={scrollMarginTop}
            bottomSeparator={bottomSeparator}
            help={help}
            modalHelp={modalHelp}
        >
            <div style={{ width: "100%" }}>
            <div
                style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: `${gap}px`,
                    borderLeft: accentColor ? `3px solid ${accentColor}` : undefined,
                    paddingLeft: accentColor ? "8px" : undefined
                }}
            >
                <span
                    style={{
                        fontWeight: 700,
                        textAlign: "left",
                        flexShrink: 100,
                        minWidth: "min-content",
                        ...labelStyle
                    }}
                >
                    {label}
                </span>
                <span
                    style={{
                        ...bodyTextStyle(),
                        flexShrink: 1,
                        minWidth: "min-content",
                        whiteSpace: "normal",
                        overflowWrap: "break-word",
                        textAlign: "center"
                    }}
                >
                    {value}
                </span>
            </div>
            {underlineColor ? (
                <div
                    style={{
                        height: "2px",
                        borderRadius: "1px",
                        marginTop: "4px",
                        background: underlineColor
                    }}
                />
            ) : null}
            </div>
        </FocusableItem>
    );

    return <PanelSectionRow>{row}</PanelSectionRow>;
}
