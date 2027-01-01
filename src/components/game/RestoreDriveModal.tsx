import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { transferSizeLabel } from "../../utils/memoriesTransferSize";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { modalBodyStyle, warnAmber } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

type RestoreDriveProps = {
    language: LanguageCode;
    needed: number;
    free: number;
    onYes: () => void;
    close: () => void;
};

export function RestoreDriveModal(props: RestoreDriveProps) {
    const { language, needed, free, onYes, close } = props;
    const fits = free >= needed;
    const size = transferSizeLabel(needed);
    const lines = [
        t(language, "All Xbox games share one hard drive image. CheevoDeck puts the save into a copy of it and then swaps the copy in. This needs {{size}} of free space and can take a few minutes on an SD card.", { size }),
        t(language, "Don't start xemu until it's done."),
        t(language, "Only this game's save changes. Other games' saves, downloads and title updates stay as they are."),
        t(language, "Some games only load a save on the console it was made on. If xemu's eeprom.bin has changed since this backup, the game may refuse the save.")
    ];
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <HeadingStop focusKey="savebackups:drive:title" autoFocus outerStyle={{ marginBottom: "12px" }}
                    style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, "Restore This Save?")}
                </HeadingStop>
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                    {lines.map((line) => <div key={line}>{line}</div>)}
                </div>
                {!fits && (
                    <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1, marginTop: "8px" }}>
                        {t(language, "Not enough free space: {{size}} needed, {{free}} free.", { size, free: transferSizeLabel(free) })}
                    </div>
                )}
                <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                    <FocusTarget focusKey="savebackups:drive:yes">
                        <DialogButton
                            disabled={!fits}
                            onClick={() => {
                                close();
                                onYes();
                            }}
                        >
                            {t(language, "Restore")}
                        </DialogButton>
                    </FocusTarget>
                    <FocusTarget focusKey="savebackups:drive:no">
                        <DialogButton onClick={close}>{t(language, "Cancel")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}
