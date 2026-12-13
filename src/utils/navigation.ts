import { getGameSets } from "../api";
import { openBrowserModal } from "../components/browser/BrowserModal";
import { getCurrentLanguage } from "../locales";
import { logError } from "./errors";
import { openInSteamBrowser } from "./steamBrowser";

const RA_BASE = "https://retroachievements.org";

export function raHomeUrl() {
    return RA_BASE;
}

export function raAchievementUrl(id: number) {
    return `${RA_BASE}/achievement/${id}`;
}

export function raAchievementCommentsUrl(id: number) {
    return `${RA_BASE}/achievement/${id}/comments`;
}

function raGameUrl(id: number) {
    return `${RA_BASE}/game/${id}`;
}

export async function openRaGamePage(gameId: number, coreGameId: number | null = null) {
    let pageId = coreGameId ?? gameId;
    if (coreGameId == null) {
        try {
            const sets = (await getGameSets(gameId, null))?.sets ?? [];
            if (sets.length > 0 && sets.some((set) => set.gameId === gameId)) {
                pageId = sets[0].gameId;
            }
        }
        catch (e) {
            logError(`links: couldn't find the core game of ${gameId}`, e);
        }
    }
    return openExternalUrl(raGameUrl(pageId));
}

export function raGameCommentsUrl(id: number) {
    return `${RA_BASE}/game/${id}/comments`;
}

export function raForumTopicUrl(id: number) {
    return `${RA_BASE}/forums/topic/${id}`;
}

export function raUserUrl(username: string) {
    return `${RA_BASE}/user/${encodeURIComponent(username)}`;
}

export function raUserCommentsUrl(username: string) {
    return `${RA_BASE}/user/${encodeURIComponent(username)}/comments`;
}

export function raLeaderboardCommentsUrl(id: number) {
    return `${RA_BASE}/leaderboard/${id}/comments`;
}

export function raLookupSearchUrl(title: string) {
    return `https://www.google.com/search?q=${encodeURIComponent(`${title} Retroachievements.org`)}`;
}

export function youtubeSearchUrl(query: string) {
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

let linksOpenInWebBrowser = true;

export function setWebBrowserForLinks(value: boolean) {
    linksOpenInWebBrowser = value;
}

export async function openExternalUrl(url: string, useWebBrowser = true) {
    const targetUrl = String(url || "").trim();

    if (!targetUrl) {
        return false;
    }

    if (!useWebBrowser || !linksOpenInWebBrowser) {
        return openInSteamBrowser(targetUrl);
    }

    openBrowserModal(getCurrentLanguage(), targetUrl);
    return true;
}
