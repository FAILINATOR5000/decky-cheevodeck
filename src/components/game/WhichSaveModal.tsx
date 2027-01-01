import { DialogButton, Focusable, ModalRoot } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import type { SaveFolderAnswer, SaveFolderQuestion } from "../../types";
import { formatDateTime } from "../../utils/fileWatcher";
import { showManagedModal } from "../../utils/modalRegistry";
import { modalSize } from "../../utils/scale";
import { SCROLL_WITH_STEAM_ANIMATION } from "../../utils/steam/scroll";
import { modalBodyStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop } from "../ui/HeadingStop";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { RESTORE_ERRORS } from "./SaveBackupsModal";

const TITLES: Record<SaveFolderQuestion["ask"], string> = {
    both: "Which Save?",
    mixed: "Which Save?",
    planted: "Which Save?",
    coming: "Save Still Arriving",
    unusable: "Save Folder",
    newer: "Save Folder",
    failed: "Save Folder"
};

const TEXTS: Record<SaveFolderQuestion["ask"], string> = {
    both: "The save folder and this device have different saves for {{game}}. Which one do you want to use?",
    mixed: "The files for {{game}} in the save folder don't belong together. They may still be arriving from another device, or somebody changed them. Which save do you want to use?",
    planted: "The save folder has files for {{game}} that CheevoDeck didn't put there. Which save do you want to use?",
    coming: "A newer save for {{game}} is still arriving in the save folder. If you launch now, you play with the save on this device, and CheevoDeck asks you next time which one to keep.",
    unusable: "CheevoDeck can't use the files for {{game}} in the save folder. Until you fix or delete them, the game uses the save on this device.",
    newer: "The save for {{game}} in the save folder is from a newer CheevoDeck. Update CheevoDeck on this device to use it.",
    failed: "CheevoDeck couldn't put {{game}}'s save from the save folder in place. If you launch now, you play with the save on this device."
};

const ANSWERS: Record<SaveFolderAnswer, string> = {
    folder: "Use the Save Folder's",
    mine: "Use This Device's",
    skip: "Launch Anyway"
};

type WhichSaveProps = {
    language: LanguageCode;
    question: SaveFolderQuestion;
    onAnswer: (answer: SaveFolderAnswer) => void;
    close: () => void;
};

function WhichSaveModal(props: WhichSaveProps) {
    const { language, question, onAnswer, close } = props;
    const { ask, answers, game } = question;
    const lines: string[] = [];
    if (answers.includes("folder")) {
        if (question.folderAt) {
            lines.push(t(language, "Save folder: {{date}}", { date: formatDateTime(question.folderAt, language) }));
        }
        if (question.mineAt) {
            lines.push(t(language, "This device: {{date}}", { date: formatDateTime(question.mineAt, language) }));
        }
    }
    if (answers.includes("folder") && answers.includes("mine")) {
        lines.push(t(language, question.kept
            ? "The other one is kept in Save Backups."
            : "Save Backups are off for this game, so the other one will be gone."));
    }
    const why = ask === "failed" ? RESTORE_ERRORS[question.why ?? ""] : undefined;
    if (why) {
        lines.push(t(language, why));
    }
    if (ask === "unusable" || ask === "mixed") {
        lines.push(question.path ?? "");
    }

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <Focusable scrollIntoViewType={SCROLL_WITH_STEAM_ANIMATION}>
                <HeadingStop focusKey="whichsave:title" autoFocus outerStyle={{ marginBottom: "12px" }}
                    style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, TITLES[ask])}
                </HeadingStop>
                <div style={{ fontSize: `${modalSize(16)}px`, lineHeight: 1.4 }}>{t(language, TEXTS[ask], { game })}</div>
                {lines.map((line) => (
                    <div key={line} style={{ ...modalBodyStyle(), marginTop: "8px", overflowWrap: "anywhere" }}>{line}</div>
                ))}
                <Focusable style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }} flow-children="row">
                    {answers.map((answer) => (
                        <FocusTarget key={answer} focusKey={`whichsave:${answer}`}>
                            <DialogButton
                                onClick={() => {
                                    onAnswer(answer);
                                    close();
                                }}
                            >
                                {t(language, ANSWERS[answer])}
                            </DialogButton>
                        </FocusTarget>
                    ))}
                    <FocusTarget focusKey="whichsave:cancel">
                        <DialogButton onClick={close}>{t(language, "Cancel")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

export function askWhichSave(language: LanguageCode, question: SaveFolderQuestion, staysHere: boolean): Promise<SaveFolderAnswer | null> {
    return new Promise((resolve) => {
        let picked: SaveFolderAnswer | null = null;
        showManagedModal(
            (close) => <WhichSaveModal language={language} question={question} onAnswer={(answer) => { picked = answer; }} close={close} />,
            { onClose: () => resolve(picked), returnToQam: () => picked === null || staysHere }
        );
    });
}
