import { multiplayerPlayInfo, multiplayerSavePlayPick } from "../api";
import { showMultiplayerProblem } from "../components/multiplayer/ProblemModal";
import { t, type LanguageCode } from "../locales";
import type { PlayPick } from "../types";
import { logError } from "./errors";
import { problemText } from "./multiplayerProblems";
import { anyGameRunning, launchInFlight, playGame, type PlayChoice } from "./multiplayerSession";

export function anotherGameRunning(language: LanguageCode) {
    showMultiplayerProblem(language, "Another Game Is Running", t(language, "Close the running game first"));
}

export function launchGame(language: LanguageCode, gameId: number, appid: number, fallback: boolean, choice: PlayChoice = null, kind = "") {
    if (anyGameRunning() || launchInFlight()) {
        anotherGameRunning(language);
        return;
    }
    playGame(gameId, appid, fallback, choice, kind)
        .then((result) => {
            if (result.error === "busy") {
                anotherGameRunning(language);
            }
            else if (!result.ok) {
                showMultiplayerProblem(language, "Couldn't Start",
                    problemText(language, result.gate ?? result.error ?? "launch_failed", result.detail));
            }
        })
        .catch((e) => logError("play: the launch threw", e));
}

export async function launchPick(language: LanguageCode, gameId: number, pick: PlayPick | null, remember: boolean) {
    try {
        if (remember) {
            await multiplayerSavePlayPick(gameId, "play", pick);
        }
        const choice = pick ?? {};
        const picked = await multiplayerPlayInfo(gameId, choice);
        if (!picked.launchable) {
            showMultiplayerProblem(language, "Couldn't Start", problemText(language, picked.gate ?? "launch_failed", picked.detail));
            return;
        }
        launchGame(language, gameId, picked.appid, picked.fallback, choice, picked.kind ?? "");
    }
    catch (e) {
        logError("play: Play With couldn't start the pick", e);
    }
}
