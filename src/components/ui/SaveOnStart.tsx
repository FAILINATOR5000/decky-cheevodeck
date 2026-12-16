import { Focusable } from "@decky/ui";
import type { ReactNode } from "react";
import { playOkSound } from "../../utils/navSound";
import { snapshotOwnsButton } from "../../utils/snapshotHotkey";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";

type SaveOnStartProps = {
    canSave: boolean;
    label: string;
    onSave: () => void;
    claimMenuButton?: boolean;
    onSecondaryButton?: () => void;
    onSecondaryActionDescription?: string;
    onOptionsButton?: () => void;
    onOptionsActionDescription?: string;
    children: ReactNode;
};

export function SaveOnStart(props: SaveOnStartProps) {
    const {
        canSave,
        label,
        onSave,
        claimMenuButton,
        onSecondaryButton,
        onSecondaryActionDescription,
        onOptionsButton,
        onOptionsActionDescription,
        children
    } = props;

    const yieldedToSnapshot = !claimMenuButton && snapshotOwnsButton("menu");

    function handleMenu() {
        playOkSound();
        onSave();
    }

    return (
        <Focusable
            onMenuButton={canSave && !yieldedToSnapshot ? handleMenu : undefined}
            onMenuActionDescription={canSave && !yieldedToSnapshot ? label : undefined}
            onSecondaryButton={onSecondaryButton}
            onSecondaryActionDescription={onSecondaryActionDescription}
            onOptionsButton={onOptionsButton}
            onOptionsActionDescription={onOptionsActionDescription}
            scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}
        >
            {children}
        </Focusable>
    );
}
