import { openVerifyBrowser } from "../components/browser/VerifyBrowserModal";
import { t, type LanguageCode } from "../locales";
import type { PictureSlot } from "../types";

const HOST = "steamgriddb.com";
const HIDDEN = ".cancer, .noty_type__info";
const MIN_WIDTH = 1120;
const IMAGE_FILE = /\.(png|jpe?g|webp|ico)$/i;
const SEARCHES: Record<PictureSlot, string> = {
    icon: "icons",
    ingame: "grids/920x430,460x215/all/all",
    boxart: "grids/600x900/all/all"
};

function isSteamGridImage(url: string): boolean {
    let address: URL;
    try {
        address = new URL(url);
    }
    catch {
        return false;
    }
    return address.protocol === "https:"
        && (address.hostname === HOST || address.hostname.endsWith(`.${HOST}`))
        && IMAGE_FILE.test(address.pathname);
}

export function openSteamGrid(language: LanguageCode, slot: PictureSlot, title: string, onPicked: (url: string) => void) {
    let picked = "";
    openVerifyBrowser({
        url: `https://www.${HOST}/search/${SEARCHES[slot]}?term=${encodeURIComponent(title)}`,
        title: t(language, "Press Download on an image to use it."),
        isCleared: () => false,
        take: (url) => {
            if (!picked && isSteamGridImage(url)) {
                picked = url;
            }
            return picked !== "";
        },
        wide: true,
        adFree: HIDDEN,
        minWidth: MIN_WIDTH
    }, () => {
        if (picked) {
            onPicked(picked);
        }
    });
}
