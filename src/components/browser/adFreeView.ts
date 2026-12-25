import { logFocusDebug } from "../../api";
import { adBlockUrls } from "./adBlockHosts";
import { AD_SLOT_EARLY, claimTarget, hideScript, releaseTarget, targetForUrl } from "./browserScroll";

const FIND_TRIES = 12;

const FIND_GAP_MS = 100;

const READY_TIMEOUT_MS = 3000;

export class AdFreeView {
    private socket: WebSocket | null = null;
    private target = "";
    private closed = false;

    attach(marker: string, hide: string): Promise<void> {
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => {
                logFocusDebug("browser-verify", "ads", "not attached in time");
                resolve();
            }, READY_TIMEOUT_MS);
            this.connect(marker, hide)
                .catch((e) => logFocusDebug("browser-verify", "ads", String((e as Error)?.message ?? e)))
                .finally(() => {
                    window.clearTimeout(timer);
                    resolve();
                });
        });
    }

    close(): void {
        this.closed = true;
        this.socket?.close();
        this.socket = null;
        if (this.target) {
            releaseTarget(this.target);
            this.target = "";
        }
    }

    private async connect(marker: string, hide: string): Promise<void> {
        let found: { id: string; socket: string } | null = null;
        for (let attempt = 0; attempt < FIND_TRIES && !found && !this.closed; attempt++) {
            if (attempt > 0) {
                await new Promise((resolve) => window.setTimeout(resolve, FIND_GAP_MS));
            }
            found = await targetForUrl(marker);
        }
        if (this.closed) {
            return;
        }
        if (!found) {
            throw new Error("no target");
        }
        this.target = found.id;
        claimTarget(found.id);
        const socket = new WebSocket(found.socket);
        this.socket = socket;
        await new Promise<void>((resolve, reject) => {
            const commands: [string, Record<string, unknown>][] = [
                ["Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }],
                ["Network.setBlockedURLs", { urls: adBlockUrls() }],
                ["Page.enable", {}],
                ["Page.addScriptToEvaluateOnNewDocument", { source: `${AD_SLOT_EARLY}\n${hideScript(hide)}` }]
            ];
            let answered = 0;
            socket.onopen = () => commands.forEach(([method, params], id) => socket.send(JSON.stringify({ id, method, params })));
            socket.onmessage = (ev) => {
                const msg = JSON.parse(String(ev.data));
                if (typeof msg.id !== "number") {
                    return;
                }
                if (msg.error) {
                    reject(new Error(String(msg.error.message)));
                    return;
                }
                answered += 1;
                if (answered === commands.length) {
                    logFocusDebug("browser-verify", "ads", "blocked");
                    resolve();
                }
            };
            socket.onerror = () => reject(new Error("socket error"));
            socket.onclose = () => reject(new Error("socket closed"));
        });
    }
}
