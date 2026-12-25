import { openVerifyBrowser } from "../components/browser/VerifyBrowserModal";
import { t, type LanguageCode } from "../locales";
import type { PictureSlot } from "../types";
import { dataUri, imageBitmap } from "./playTogetherCollage";

const WORDS: Record<PictureSlot, string> = {
    icon: "icon",
    ingame: "gameplay",
    boxart: "box art"
};

const LONGEST_PX = 1280;

async function redrawn(base64: string): Promise<string> {
    const bitmap = await imageBitmap(`data:;base64,${base64}`);
    const scale = Math.min(1, LONGEST_PX / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const uri = await dataUri(await canvas.convertToBlob({ type: "image/webp", quality: 0.95 }));
    return uri.slice(uri.indexOf(",") + 1);
}

export function openGoogleImages(language: LanguageCode, slot: PictureSlot, title: string, onPicked: (base64: string) => void) {
    let picked = "";
    openVerifyBrowser({
        url: `https://www.google.com/search?udm=2&q=${encodeURIComponent(`${title} ${WORDS[slot]}`)}`,
        title: t(language, "Open an image, then press Use This Image."),
        isCleared: () => false,
        wide: true,
        adFree: "",
        use: {
            label: t(language, "Use This Image"),
            none: t(language, "Open an image first."),
            failed: t(language, "Couldn't use that image."),
            redraw: redrawn,
            take: (base64) => {
                picked = base64;
            }
        }
    }, () => {
        if (picked) {
            onPicked(picked);
        }
    });
}
