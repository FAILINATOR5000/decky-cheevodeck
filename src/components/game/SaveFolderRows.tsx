import { useState } from "react";

import { saveFolderChoose } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { SaveFolderInfo } from "../../types";
import { showToastAfter } from "../../utils/delayedToast";
import { logError } from "../../utils/errors";
import { PRESS_TOAST_DELAY_MS } from "../../utils/navSound";
import { warnAmber } from "../../utils/style";
import { openPathPicker } from "../pickers/FilePickerModal";
import { ToggleRow } from "../ui/ToggleRow";
import { OptionRow, scoped } from "./ControlsModal";

type SaveFolderRowsProps = {
    language: LanguageCode;
    folder: SaveFolderInfo;
    onSwitch: (on: boolean) => void;
    onChosen: () => void;
};

export function SaveFolderRows(props: SaveFolderRowsProps) {
    const { language, folder, onSwitch, onChosen } = props;
    const [choosing, setChoosing] = useState(false);
    const name = t(language, "Save Folder");

    async function choose() {
        if (choosing) {
            return;
        }
        setChoosing(true);
        try {
            const picked = await openPathPicker({
                language,
                prompt: t(language, "Choose where Xbox saves are kept"),
                startPath: folder.there ? folder.path : "/home/deck",
                includeFiles: false,
                includeFolders: true
            }).catch(() => null);
            if (picked === null) {
                return;
            }
            const saved = await saveFolderChoose(picked.realpath || picked.path);
            if (!saved.ok) {
                showToastAfter({ title: name, body: t(language, "CheevoDeck can't write to that folder.") }, PRESS_TOAST_DELAY_MS);
            }
            onChosen();
        }
        catch (e) {
            logError("save folder: couldn't change the folder", e);
        }
        finally {
            setChoosing(false);
        }
    }

    return (
        <>
            <OptionRow
                focusKey="savebackups:folder:all"
                focusFallback={["pgs:tab:backups", "pgs:title"]}
                label={scoped(language, name, t(language, "All Xbox Games"))}
                note={t(language, "help_xbox_save_folder_all")}
                value={(
                    <span style={{ overflowWrap: "anywhere", color: folder.there ? undefined : warnAmber }}>
                        {folder.there ? folder.path : t(language, "Not there right now: {{path}}", { path: folder.path })}
                    </span>
                )}
                onClick={() => void choose()}
            />
            <ToggleRow
                label={scoped(language, name, t(language, "This Game"))}
                value={folder.on}
                onChange={onSwitch}
                controlled
                bottomSeparator="none"
                focusKey="savebackups:folder:this"
                focusFallback={["savebackups:folder:all", "pgs:tab:backups", "pgs:title"]}
                help={t(language, "help_xbox_save_folder_this")}
                modalHelp
            />
        </>
    );
}
