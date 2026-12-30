import { logError } from "./errors";
import { isBuiltInPad, onSteamPadListChanged, readSteamPads, swapSteamPads } from "./steamControllers";

const SETTLE_MS = 250;
const TRIES = 20;
const START_WAIT_MS = 60000;

let stop: (() => void) | null = null;

export function stopBuiltInLast() {
    stop?.();
    stop = null;
}

export function keepBuiltInLast(appid: number) {
    stopBuiltInLast();
    let running = false;
    let timer = 0;
    let tries = 0;
    let known = 0;

    async function look() {
        const pads = await readSteamPads();
        if (!running || pads === null) {
            return;
        }
        if (pads.length !== known) {
            known = pads.length;
            tries = 0;
        }
        const at = pads.findIndex((pad, index) => isBuiltInPad(pad) && pads[index + 1] && !isBuiltInPad(pads[index + 1]));
        if (at < 0 || tries === TRIES) {
            return;
        }
        tries += 1;
        swapSteamPads(pads[at].slot, pads[at + 1].slot);
        soon();
    }

    function soon() {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => void look().catch((e) => logError("controls: keeping the built-in one last", e)), SETTLE_MS);
    }

    const waiting = window.setTimeout(stopBuiltInLast, START_WAIT_MS);
    const list = onSteamPadListChanged(soon);
    const lifetime = SteamClient.GameSessions.RegisterForAppLifetimeNotifications((event) => {
        if (event.unAppID !== appid) {
            return;
        }
        if (!event.bRunning) {
            stopBuiltInLast();
            return;
        }
        running = true;
        window.clearTimeout(waiting);
        soon();
    });
    stop = () => {
        running = false;
        window.clearTimeout(timer);
        window.clearTimeout(waiting);
        list();
        lifetime.unregister();
    };
}
