import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { saveMpSubscribeAsked } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { MpSubscribeRooms } from "../../types";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { ButtonPrompt } from "../ui/ButtonPrompt";

const INTRO = "Get a notification when someone opens a room, switches to a new game or asks for help. To join, open your Notifications and press {{button}} on the Looking for Players or Looking for Help notification. You can turn this on or off anytime with the Subscribe button here in Find a Room. You'll only hear about rooms whose host has Activity Broadcast turned on, or who asks for help.";

type SubscribeIntroProps = {
    language: LanguageCode;
    friendsOn: boolean;
    onAnswer: (value: MpSubscribeRooms | null) => void;
    close: () => void;
};

function SubscribeIntroModal(props: SubscribeIntroProps) {
    const { language, friendsOn, onAnswer, close } = props;
    const bodySize = modalSize(16);

    function answer(value: MpSubscribeRooms | null) {
        close();
        onAnswer(value);
    }

    return (
        <ModalRoot onCancel={() => answer(null)} onEscKeypress={() => answer(null)}>
            <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                {t(language, "Subscribe to Rooms")}
            </div>
            <div style={{ fontSize: `${bodySize}px`, lineHeight: 1.4 }}>
                <ButtonPrompt language={language} textKey={INTRO} button="a" fontSize={bodySize} inline />
            </div>
            {!friendsOn && (
                <div style={{ fontSize: `${bodySize}px`, lineHeight: 1.4, marginTop: "8px" }}>
                    {t(language, "This also turns on the Friends Service, which shows you online to your Play Together friends.")}
                </div>
            )}
            <Focusable style={{ display: "flex", justifyContent: "flex-end", flexWrap: "wrap", gap: "8px", marginTop: "16px" }} flow-children="row">
                <div data-focus-key="multiplayer:subscribeintro:friends">
                    <DialogButton onClick={() => answer("friends")}>{t(language, "Yes: Friends Only")}</DialogButton>
                </div>
                <div data-focus-key="multiplayer:subscribeintro:everyone">
                    <DialogButton onClick={() => answer("everyone")} autoFocus>{t(language, "Yes: Anyone")}</DialogButton>
                </div>
                <div data-focus-key="multiplayer:subscribeintro:no">
                    <DialogButton onClick={() => answer(null)}>{t(language, "No")}</DialogButton>
                </div>
            </Focusable>
        </ModalRoot>
    );
}

export function openSubscribeIntro(language: LanguageCode, friendsOn: boolean, onAnswer: (value: MpSubscribeRooms | null) => void) {
    saveMpSubscribeAsked().catch((e) => logError("saveMpSubscribeAsked", e));
    showManagedModal((close) => <SubscribeIntroModal language={language} friendsOn={friendsOn} onAnswer={onAnswer} close={close} />);
}
