import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { FocusableItem } from "./FocusableItem";
import type { ButtonSpacing } from "../../types";
import { regularButtonSpacingStyle, confirmAmber } from "../../utils/style";

export type ConfirmRowProps = {
    focusKey: string;
    focusFallback?: string[];
    onGamepadFocus?: () => void;
    onGamepadDirection?: (evt: { detail?: { button?: number } }) => boolean | void;
    idleLabel: string;
    armedLabel: string;
    disabled: boolean;
    onConfirm: () => void | Promise<void>;
    buttonSpacing?: ButtonSpacing;
    bottomSeparator?: "standard" | "thick" | "none";
    labelStyle?: CSSProperties;
    skipWhenDisabled?: boolean;
    help?: ReactNode;
    modalHelp?: boolean;
};

export function ConfirmRow(props: ConfirmRowProps) {
    const { focusKey, focusFallback, onGamepadFocus, onGamepadDirection, idleLabel, armedLabel, disabled, onConfirm, buttonSpacing, bottomSeparator, labelStyle, skipWhenDisabled, help, modalHelp } = props;
    const [armed, setArmed] = useState(false);

    useEffect(() => {
        if (disabled && armed) {
            setArmed(false);
        }
    }, [disabled, armed]);

    function handleClick() {
        if (disabled) {
            return;
        }
        if (!armed) {
            setArmed(true);
            return;
        }
        setArmed(false);
        void onConfirm();
    }

    function handleBlur() {
        setArmed(false);
    }

    return (
        <FocusableItem
            outerStyle={buttonSpacing ? regularButtonSpacingStyle(buttonSpacing) : undefined}
            focusKey={focusKey}
            focusFallback={focusFallback}
            disabled={disabled}
            skipWhenDisabled={skipWhenDisabled}
            onClick={handleClick}
            onBlur={handleBlur}
            onGamepadBlur={handleBlur}
            onGamepadFocus={onGamepadFocus}
            onGamepadDirection={onGamepadDirection}
            bottomSeparator={bottomSeparator}
            help={help}
            modalHelp={modalHelp}
        >
            <span style={{ fontWeight: 700, ...labelStyle, color: armed ? confirmAmber : undefined }}>
                {armed ? armedLabel : idleLabel}
            </span>
        </FocusableItem>
    );
}
