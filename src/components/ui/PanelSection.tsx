import { PanelSection as SteamPanelSection, quickAccessControlsClasses } from "@decky/ui";
import type { ReactNode } from "react";
import type { HeaderStyle } from "../../types";
import { headerCase } from "../../utils/style";

export type PanelSectionProps = {
    title?: ReactNode;
    headerStyle?: HeaderStyle;
    children?: ReactNode;
    [prop: string]: unknown;
};

function titleCase(headerStyle: HeaderStyle | undefined): "none" | "uppercase" {
    if (!headerStyle) {
        return headerCase();
    }
    return headerStyle === "typed" ? "none" : "uppercase";
}

// Case-aware replacement for @decky/ui's PanelSection. Import this one.
export function PanelSection({ title, headerStyle, children, ...rest }: PanelSectionProps) {
    const classes = quickAccessControlsClasses;
    if (!classes?.PanelSection || !classes.PanelSectionTitle) {
        if (!title) {
            return <SteamPanelSection {...rest}>{children}</SteamPanelSection>;
        }
        return (
            <SteamPanelSection
                {...rest}
                title={
                    <div style={{ display: "contents", textTransform: titleCase(headerStyle) }}>
                        {title}
                    </div>
                }
            >
                {children}
            </SteamPanelSection>
        );
    }

    return (
        <div className={classes.PanelSection}>
            {title && (
                <div className={classes.PanelSectionTitle}>
                    <div className={classes.Text} style={{ textTransform: titleCase(headerStyle) }}>{title}</div>
                </div>
            )}
            {children}
        </div>
    );
}
