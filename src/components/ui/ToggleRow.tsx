import { ToggleField } from "@decky/ui";
import React, { type ReactNode } from "react";
import { FocusTarget } from "./FocusTarget";
import { helpDescription } from "./InfoText";
import { getCurrentTextScale, scaleMultiplier } from "../../utils/scale";

export type ToggleRowProps = {
    label: ReactNode;
    value: boolean;
    onChange: (nextValue: boolean) => void | Promise<void>;
    disabled?: boolean;
    outerStyle?: React.CSSProperties;
    bottomSeparator?: "standard" | "thick" | "none";
    help?: ReactNode;
    modalHelp?: boolean;
    controlled?: boolean;
    focusKey?: string;
    focusFallback?: string[];
    onGamepadFocus?: () => void;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
};

export function ToggleRow(props: ToggleRowProps) {
    const { label, value, onChange, disabled, outerStyle, bottomSeparator = "standard", help, modalHelp, controlled, focusKey, focusFallback, onGamepadFocus, onGamepadDirection } = props;

    function handleChange(nextValue: boolean) {
        if (disabled) {
            return;
        }

        void onChange(nextValue);
    }

    return (
        <FocusTarget focusKey={focusKey} focusFallback={focusFallback} style={outerStyle}>
            <ToggleField
                label={<span style={{ fontSize: `${scaleMultiplier(getCurrentTextScale())}em` }}>{label}</span>}
                description={helpDescription(help, modalHelp)}
                checked={value}
                controlled={controlled}
                disabled={disabled}
                bottomSeparator={bottomSeparator}
                onChange={handleChange}
                onGamepadFocus={onGamepadFocus}
                onGamepadDirection={onGamepadDirection}
            />
        </FocusTarget>
    );
}
