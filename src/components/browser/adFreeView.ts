import { logFocusDebug } from "../../api";
import { adBlockUrls } from "./adBlockHosts";
import { AD_SLOT_EARLY, claimTarget, hideScript, LARGEST_IMAGE, releaseTarget, targetForUrl } from "./browserScroll";

const FIND_TRIES = 12;

const FIND_GAP_MS = 100;

const READY_TIMEOUT_MS = 3000;

const COMMAND_TIMEOUT_MS = 8000;

const MAX_PIXELS = 100_000_000;

export class AdFreeView {
    private socket: WebSocket | null = null;
    private target = "";
    private closed = false;
    private nextId = 1;
    private readonly waiting = new Map<number, (message: any) => void>();

    attach(marker: string, hide: string, minWidth: number): Promise<void> {
        return new Promise((resolve) => {
            const timer = window.setTimeout(() => {
                logFocusDebug("browser-verify", "ads", "not attached in time");
                resolve();
            }, READY_TIMEOUT_MS);
            this.connect(marker, hide, minWidth)
                .catch((e) => logFocusDebug("browser-verify", "ads", String((e as Error)?.message ?? e)))
                .finally(() => {
                    window.clearTimeout(timer);
                    resolve();
                });
        });
    }

    async largestImage(): Promise<string | null> {
        const found = await this.send("Runtime.evaluate", { expression: LARGEST_IMAGE, returnByValue: true });
        const image: { url: string; pixels: number } | null = found.result?.value ?? null;
        if (!image) {
            return null;
        }
        if (image.pixels > MAX_PIXELS) {
            throw new Error(`too large: ${image.pixels}`);
        }
        const kept = await this.send("Page.getResourceContent", { frameId: this.target, url: image.url });
        return kept.base64Encoded ? kept.content : btoa(kept.content);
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

    private async connect(marker: string, hide: string, minWidth: number): Promise<void> {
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
        socket.onmessage = (ev) => {
            const message = JSON.parse(String(ev.data));
            this.waiting.get(message.id)?.(message);
        };
        await new Promise<void>((resolve, reject) => {
            socket.onopen = () => resolve();
            socket.onerror = () => reject(new Error("socket error"));
            socket.onclose = () => {
                reject(new Error("socket closed"));
                for (const answer of [...this.waiting.values()]) {
                    answer({ error: { message: "socket closed" } });
                }
            };
        });
        await Promise.all([
            this.send("Network.enable", { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }),
            this.send("Network.setBlockedURLs", { urls: adBlockUrls() }),
            this.send("Page.enable"),
            this.widen(minWidth),
            this.send("Page.addScriptToEvaluateOnNewDocument", { source: hide ? `${AD_SLOT_EARLY}\n${hideScript(hide)}` : AD_SLOT_EARLY })
        ]);
        logFocusDebug("browser-verify", "ads", "blocked");
    }

    private async widen(minWidth: number): Promise<void> {
        const measured = await this.send("Runtime.evaluate", { expression: "innerWidth", returnByValue: true });
        const width = Number(measured.result?.value) || 0;
        if (width > 0 && width < minWidth) {
            await this.send("Emulation.setDeviceMetricsOverride", {
                width: minWidth,
                height: 0,
                deviceScaleFactor: 0,
                mobile: false,
                scale: width / minWidth
            });
        }
    }

    private send(method: string, params: Record<string, unknown> = {}): Promise<any> {
        const socket = this.socket;
        if (!socket || socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error("not attached"));
        }
        const id = this.nextId++;
        return new Promise((resolve, reject) => {
            const timer = window.setTimeout(() => this.waiting.get(id)?.({ error: { message: `timeout ${method}` } }), COMMAND_TIMEOUT_MS);
            this.waiting.set(id, (message) => {
                this.waiting.delete(id);
                window.clearTimeout(timer);
                if (message.error) {
                    reject(new Error(String(message.error.message)));
                }
                else {
                    resolve(message.result ?? {});
                }
            });
            socket.send(JSON.stringify({ id, method, params }));
        });
    }
}
