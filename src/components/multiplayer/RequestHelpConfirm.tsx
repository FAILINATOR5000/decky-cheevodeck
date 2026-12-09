import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";

function RequestHelpModal(props: { language: LanguageCode; onYes: () => void; close: () => void }) {
    const { language, onYes, close } = props;

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                {t(language, "Request Help")}
            </div>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                {t(language, "Would you like to send a broadcast requesting help in this game? Other players online who are subscribed to receive broadcasts will see it and may join your room to help.")}
            </div>
            <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                <div data-focus-key="multiplayer:requesthelp:yes">
                    <DialogButton
                        onClick={() => {
                            onYes();
                            close();
                        }}
                    >
                        {t(language, "Yes")}
                    </DialogButton>
                </div>
                <div data-focus-key="multiplayer:requesthelp:no">
                    <DialogButton onClick={close} autoFocus>{t(language, "No")}</DialogButton>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export function confirmRequestHelp(language: LanguageCode, onYes: () => void) {
    showManagedModal((close) => <RequestHelpModal language={language} onYes={onYes} close={close} />);
}
