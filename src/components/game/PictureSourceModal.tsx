import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { useModalBack } from "../../hooks/useModalBack";
import { t, type LanguageCode } from "../../locales";
import type { PictureSlot, PictureSource } from "../../types";
import { openGoogleImages } from "../../utils/googleImages";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { openSteamGrid } from "../../utils/steamGrid";
import { verifyBrowserAvailable } from "../browser/VerifyBrowserModal";
import { openPathPicker } from "../pickers/FilePickerModal";
import { FocusTarget } from "../ui/FocusTarget";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";

const HOME = "/home/deck";
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".ico"];

let lastFolder = "";

type PictureChoice = {
    language: LanguageCode;
    slot: PictureSlot;
    title: string;
    held: boolean;
    onPicked: (source: PictureSource, value: string) => void;
    onClear: () => void;
};

function pickFile(choice: PictureChoice) {
    const { language, onPicked } = choice;
    openPathPicker({
        language,
        prompt: t(language, "Choose an Image"),
        startPath: lastFolder || HOME,
        includeFiles: true,
        selectFile: true,
        extensions: IMAGE_EXTENSIONS
    })
        .then((picked) => {
            const path = picked.realpath || picked.path;
            if (!path) {
                return;
            }
            lastFolder = path.slice(0, path.lastIndexOf("/")) || "/";
            onPicked("file", path);
        })
        .catch(() => { });
}

function PictureSourceModal(props: { choice: PictureChoice; close: () => void }) {
    const { choice, close } = props;
    const { language, slot, title, held, onPicked, onClear } = choice;
    const back = useModalBack(() => false, close);

    function answer(act: () => void) {
        close();
        act();
    }

    function browse() {
        openSteamGrid(language, slot, title, (url) => onPicked("steamgriddb", url));
    }

    function search() {
        openGoogleImages(language, slot, title, (base64) => onPicked("google", base64));
    }

    function button(focusKey: string, label: string, onClick: () => void) {
        return (
            <FocusTarget focusKey={focusKey} style={{ display: "flex" }}>
                <DialogButton onClick={onClick} style={{ width: "100%" }}>{label}</DialogButton>
            </FocusTarget>
        );
    }

    return (
        <ModalRoot onCancel={back} onEscKeypress={back}>
            <SnapshotHotkey language={language} />
            <Focusable
                flow-children="column"
                scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}
                style={{ display: "flex", flexDirection: "column", gap: "8px" }}
            >
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>{t(language, "Choose an Image")}</div>
                {verifyBrowserAvailable() && button("picturesource:steamgriddb", "SteamGridDB", () => answer(browse))}
                {verifyBrowserAvailable() && button("picturesource:google", "Google Images", () => answer(search))}
                {button("picturesource:file", t(language, "Image on This Device"), () => answer(() => pickFile(choice)))}
                {held && button("picturesource:clear", t(language, "Clear"), () => answer(onClear))}
                {button("picturesource:cancel", t(language, "Cancel"), close)}
            </Focusable>
        </ModalRoot>
    );
}

export function choosePicture(choice: PictureChoice) {
    if (!choice.held && !verifyBrowserAvailable()) {
        pickFile(choice);
        return;
    }
    showManagedModal((close) => <PictureSourceModal choice={choice} close={close} />);
}
