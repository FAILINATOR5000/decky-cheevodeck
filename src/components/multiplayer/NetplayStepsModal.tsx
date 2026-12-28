import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";

function NetplayStepsModal(props: { language: LanguageCode; host: boolean; game: string; close: () => void }) {
    const { language, host, close } = props;
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                {t(language, "RMG Netplay")}
            </div>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                {t(language, host ? "rmg_steps_host" : "rmg_steps_guest", { game: props.game })}
            </div>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4, marginTop: "10px" }}>
                {t(language, "rmg_steps_controls")}
            </div>
            <Focusable style={{ display: "flex", justifyContent: "flex-end", marginTop: "16px" }} flow-children="row">
                <DialogButton onClick={close}>{t(language, host ? "Host & Play" : "Join & Play")}</DialogButton>
            </Focusable>
        </ModalRoot>
    );
}

export function showNetplaySteps(language: LanguageCode, host: boolean, game: string): Promise<void> {
    return new Promise((resolve) => {
        showManagedModal((close) => (
            <NetplayStepsModal language={language} host={host} game={game} close={close} />
        ), {
            onClose: resolve,
            returnToQam: false
        });
    });
}
