import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect } from "react";

import { t, type LanguageCode } from "../../locales";
import type { GameVersions } from "../../types";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { modalBodyStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { useVersionLabels, VersionList } from "./VersionsBody";

type VersionChooserProps = {
    language: LanguageCode;
    gameId: number;
    versions: GameVersions;
    onPick: (hash: string) => void;
    onGone: () => void;
    close: () => void;
};

function VersionChooserModal(props: VersionChooserProps) {
    const { language, gameId, close } = props;
    const versions = useVersionLabels(gameId, props.versions);
    useEffect(() => () => props.onGone(), []);

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <HeadingStop focusKey="versionpick:title" autoFocus outerStyle={{ marginBottom: "8px" }}
                    style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, "Which version?")}
                </HeadingStop>
                <div style={{ ...modalBodyStyle(), marginBottom: "10px" }}>
                    {t(language, "You have multiple versions of this game. Choose which version you'd like to launch by default. You can always change this in Per-Game Settings by toggling the chevron next to the Play button.")}
                </div>
                <VersionList
                    language={language}
                    gameId={gameId}
                    rows={versions.rows}
                    keyPrefix="versionpick"
                    optical={versions.optical ?? true}
                    chosen={null}
                    hints={[]}
                    onPress={(row) => {
                        if (!row.launchable) {
                            return;
                        }
                        props.onPick(row.hash);
                        close();
                    }}
                    fallbackTail={["versionpick:close"]}
                />
                <Focusable style={{ display: "flex", justifyContent: "flex-end", marginTop: "16px" }} flow-children="row">
                    <FocusTarget focusKey="versionpick:close">
                        <DialogButton onClick={close}>{t(language, "Close")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

let asking = false;

export function askVersion(language: LanguageCode, gameId: number, versions: GameVersions,
    returnAfterPick = false): Promise<string | null> {
    if (asking) {
        return Promise.resolve(null);
    }
    asking = true;
    return new Promise((resolve) => {
        let picked: string | null = null;
        let settled = false;
        const settle = () => {
            if (!settled) {
                settled = true;
                asking = false;
                resolve(picked);
            }
        };
        try {
            showManagedModal(
                (close) => (
                    <VersionChooserModal language={language} gameId={gameId} versions={versions}
                        onPick={(hash) => { picked = hash; }} onGone={settle} close={close} />
                ),
                { onClose: settle, returnToQam: () => picked === null || returnAfterPick }
            );
        }
        catch (e) {
            logError("versions: couldn't open the chooser", e);
            settle();
        }
    });
}
