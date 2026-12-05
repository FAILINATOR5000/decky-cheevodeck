import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { multiplayerFriends } from "../../api";
import { t, type LanguageCode } from "../../locales";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";

function FriendsServiceConfirmModal(props: { language: LanguageCode; onYes: () => void; close: () => void }) {
    const { language, onYes, close } = props;

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                {t(language, "Friends Service")}
            </div>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                {t(language, "This feature requires the Friends Service to be turned on. Would you like to turn it on?")}
            </div>
            <Focusable style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                <div data-focus-key="multiplayer:friendsservice:yes">
                    <DialogButton
                        onClick={() => {
                            close();
                            onYes();
                        }}
                        autoFocus
                    >
                        {t(language, "Yes")}
                    </DialogButton>
                </div>
                <div data-focus-key="multiplayer:friendsservice:no">
                    <DialogButton onClick={close}>{t(language, "No")}</DialogButton>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export async function friendsServiceOn(): Promise<boolean> {
    try {
        return (await multiplayerFriends()).on !== false;
    }
    catch (e) {
        logError("multiplayerFriends", e);
        return true;
    }
}

export function confirmFriendsService(language: LanguageCode, onYes: () => void) {
    showManagedModal((close) => <FriendsServiceConfirmModal language={language} onYes={onYes} close={close} />);
}
