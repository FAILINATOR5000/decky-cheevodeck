import { toaster } from "@decky/api";

import { saveFolderCheck } from "../api";
import { askWhichSave } from "../components/game/WhichSaveModal";
import { t, type LanguageCode } from "../locales";
import type { PlayChoice } from "../types";
import { logError } from "./errors";

const SLOW_MS = 2000;

let checking = false;

export async function savesReady(language: LanguageCode, gameId: number, choice: PlayChoice, inRoom = false): Promise<boolean> {
    if (checking) {
        return false;
    }
    checking = true;
    let slow = 0;
    try {
        let found = null;
        let answer = "";
        for (;;) {
            slow = window.setTimeout(() => toaster.toast({
                title: t(language, "Save Folder"),
                body: t(language, "Putting your save in place. The game launches when it's done.")
            }), SLOW_MS);
            found = await saveFolderCheck(gameId, choice, inRoom, answer, found?.key ?? "");
            window.clearTimeout(slow);
            if (!found.ask) {
                return true;
            }
            const picked = await askWhichSave(language, { ...found, ask: found.ask }, inRoom);
            if (picked === null) {
                return false;
            }
            answer = picked;
        }
    }
    catch (e) {
        logError("save folder: couldn't check the saves", e);
        return true;
    }
    finally {
        window.clearTimeout(slow);
        checking = false;
    }
}
