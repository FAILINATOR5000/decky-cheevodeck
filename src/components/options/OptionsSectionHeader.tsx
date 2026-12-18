import { PanelSectionRow } from "@decky/ui";
import { getCurrentTitleScale, scaleMultiplier } from "../../utils/scale";
import { CollapsibleTitle } from "../ui/CollapsibleTitle";
import type { WindowRowProps } from "./OptionRows";

type OptionsSectionHeaderProps = {
    label: string;
    collapsed: boolean;
    preserveCase: boolean;
    row: WindowRowProps;
    onToggle: () => void;
};

export function OptionsSectionHeader(props: OptionsSectionHeaderProps) {
    const { label, collapsed, preserveCase, row, onToggle } = props;

    return (
        <PanelSectionRow>
            <div style={{ padding: "8px 0 4px" }}>
                <CollapsibleTitle
                    label={label}
                    labelStyle={{ fontSize: `${scaleMultiplier(getCurrentTitleScale())}em`, textDecoration: "underline", textUnderlineOffset: "0.3em", textDecorationSkipInk: "none" }}
                    collapsed={collapsed}
                    focusKey={row.focusKey}
                    focusFallback={row.focusFallback}
                    bold
                    preserveCase={preserveCase}
                    onToggle={onToggle}
                    onGamepadFocus={row.onGamepadFocus}
                    onGamepadDirection={row.onGamepadDirection}
                />
            </div>
        </PanelSectionRow>
    );
}
