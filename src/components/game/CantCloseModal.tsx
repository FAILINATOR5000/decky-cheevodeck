import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";

function CantCloseModal(props: { language: LanguageCode; close: () => void }) {
    const { language, close } = props;
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <HeadingStop focusKey="cantclose:title" outerStyle={{ marginBottom: "12px" }}
                style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                {t(language, "Close Game")}
            </HeadingStop>
            <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>
                {t(language, "Games on this emulator cannot be closed through this launcher. Use hotkeys instead.")}
            </div>
            <Focusable style={{ display: "flex", marginTop: "16px" }} flow-children="row">
                <FocusTarget focusKey="cantclose:close" style={{ display: "flex", flex: 1 }}>
                    <DialogButton onClick={close} autoFocus style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                </FocusTarget>
            </Focusable>
        </ModalRoot>
    );
}

export function showCantClose(language: LanguageCode) {
    showManagedModal((close) => <CantCloseModal language={language} close={close} />);
}
