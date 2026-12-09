import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";

function SyncHotkeyModal(props: { language: LanguageCode; hotkey: string; onYes: () => void; close: () => void }) {
    const { language, hotkey, onYes, close } = props;

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                {t(language, "Bind Dolphin's Sync Hotkey?")}
            </div>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                {t(language, "dolphin_sync_bind_body", { key: hotkey })}
            </div>
            <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                <div data-focus-key="dolphinmappings:bindsync:yes">
                    <DialogButton
                        onClick={() => {
                            onYes();
                            close();
                        }}
                        autoFocus
                    >
                        {t(language, "Bind")}
                    </DialogButton>
                </div>
                <div data-focus-key="dolphinmappings:bindsync:no">
                    <DialogButton onClick={close}>{t(language, "Not Now")}</DialogButton>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export function confirmSyncHotkey(language: LanguageCode, hotkey: string, onYes: () => void) {
    showManagedModal((close) => <SyncHotkeyModal language={language} hotkey={hotkey} onYes={onYes} close={close} />);
}
