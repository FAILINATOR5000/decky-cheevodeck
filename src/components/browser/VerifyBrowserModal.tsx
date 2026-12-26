import { DialogButton, Focusable, ModalRoot } from "@decky/ui";
import { useEffect, useRef, useState } from "react";

import { logFocusDebug } from "../../api";
import { useBrowserPress } from "../../hooks/useBrowserPress";
import { useModalBack } from "../../hooks/useModalBack";
import { logError } from "../../utils/errors";
import { showManagedModal } from "../../utils/modalRegistry";
import { openInSteamBrowser } from "../../utils/steamBrowser";
import { ErrorBoundary } from "../panel/ErrorBoundary";
import { AdFreeView } from "./adFreeView";
import { BROWSER_MODAL_CSS } from "./browserDialogCss";
import {
    BrowserViewHost,
    isChallengeUrl,
    isViewMarker,
    newViewMarker,
    parkPointerThenClose,
    releaseWebBrowserActionset,
    requestGamepadFocus,
    resolveBrowserComponents
} from "./browserViewHost";

const VIEW_NAME = "CheevoDeck Verify";

const PARK_WAIT_MS = 400;

const BOUNDS_SETTLE_MS = 700;
const BOUNDS_SETTLE_STEP_MS = 60;

const CHALLENGE_HOST = "challenges.cloudflare.com";

const UNASKED_QUIET_MS = 60000;

const VERIFY_CSS = `
.cd-verify-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 12px;
    font-size: 14px;
}
.cd-verify-title > span {
    opacity: 0.85;
}
.cd-browser-stage.cd-verify-stage {
    align-items: center;
    justify-content: center;
}
.cd-verify-stage .cd-browser-container {
    flex: 0 0 auto;
    width: min(100%, 600px);
    align-self: stretch;
}
`;

const USE_BUTTON_STYLE = { width: "auto", minWidth: "0", flex: "0 0 auto", height: "34px", padding: "0 16px", fontSize: "14px" };

type VerifySite = {
    url: string;
    title: string;
    isCleared: (url: string, title: string) => boolean;
    take?: (url: string) => boolean;
    wide?: boolean;
    adFree?: string;
    minWidth?: number;
    use?: {
        label: string;
        none: string;
        failed: string;
        redraw: (base64: string) => Promise<string>;
        take: (base64: string) => void;
    };
};

type OpenVerify = {
    host: BrowserViewHost;
    waiters: ((cleared: boolean) => void)[];
    cleared: boolean;
    challenged: boolean;
    released: boolean;
    unloading: boolean;
    onLoad: ((url: string, title: string) => void) | null;
    onTitle: ((title: string) => void) | null;
    onTaken: (() => void) | null;
    canGoBack: boolean;
    parked: (() => void) | null;
    close: (() => void) | null;
    ads: AdFreeView | null;
};

let current: OpenVerify | null = null;
let lastUnattendedPassAt = 0;

export function verifyViewLive(): boolean {
    return current !== null;
}

export function verifyBrowserAvailable(): boolean {
    return BrowserViewHost.isAvailable();
}

export function mayOpenVerifyUnasked(): boolean {
    return BrowserViewHost.isAvailable() && Date.now() - lastUnattendedPassAt >= UNASKED_QUIET_MS;
}

function hostOf(url: string): string {
    try {
        return new URL(url).hostname;
    }
    catch {
        return "";
    }
}

async function release(verify: OpenVerify, waitForPark: boolean): Promise<void> {
    if (verify.released) {
        return;
    }
    verify.released = true;
    verify.onLoad = null;
    verify.onTitle = null;
    verify.onTaken = null;
    const host = verify.host;
    host.setExternalUrlHandler(() => undefined);
    const marker = newViewMarker();
    if (waitForPark) {
        await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, PARK_WAIT_MS);
            verify.parked = () => {
                window.clearTimeout(timer);
                resolve();
            };
            host.loadUrl(marker);
        });
        verify.parked = null;
    }
    else {
        host.loadUrl(marker);
    }
    verify.ads?.close();
    host.destroy();
    releaseWebBrowserActionset();
    if (current === verify) {
        current = null;
    }
    if (verify.cleared && !verify.challenged) {
        lastUnattendedPassAt = Date.now();
    }
    logFocusDebug("browser-verify", "closed", `cleared=${verify.cleared} waiters=${verify.waiters.length}`);
    for (const waiter of verify.waiters) {
        try {
            waiter(verify.cleared);
        }
        catch (e) {
            logError("verify browser onClosed", e);
        }
    }
}

export function openVerifyBrowser(site: VerifySite, onClosed: (cleared: boolean) => void): void {
    if (current) {
        current.waiters.push(onClosed);
        return;
    }
    if (!BrowserViewHost.isAvailable()) {
        openInSteamBrowser(site.url);
        onClosed(false);
        return;
    }
    const host = new BrowserViewHost();
    if (!host.create(0, VIEW_NAME)) {
        host.destroy();
        onClosed(false);
        return;
    }
    const verify: OpenVerify = {
        host,
        waiters: [onClosed],
        cleared: false,
        challenged: false,
        released: false,
        unloading: false,
        onLoad: null,
        onTitle: null,
        onTaken: null,
        canGoBack: false,
        parked: null,
        close: null,
        ads: null
    };
    current = verify;
    host.setLoadHandler((url, title, _loading, finished) => {
        if (!finished) {
            return;
        }
        if (verify.parked && isViewMarker(url)) {
            verify.parked();
            return;
        }
        verify.onLoad?.(url, title);
    });
    host.setTitleHandler((title) => {
        if (!verify.released) {
            logFocusDebug("browser-verify", "title", title);
        }
        verify.onTitle?.(title);
    });
    host.setHistoryHandler((index, urls) => {
        verify.canGoBack = urls.slice(0, index).some((url) => url.startsWith("https:"));
    });
    const siteHost = hostOf(site.url);
    host.setExternalUrlHandler((url) => {
        if (site.take?.(url)) {
            verify.onTaken?.();
            return;
        }
        const target = hostOf(url);
        if (isChallengeUrl(url) || target === siteHost || target === CHALLENGE_HOST) {
            logFocusDebug("browser-verify", "followed", url);
            host.loadUrl(url);
        }
    });
    try {
        const modal = showManagedModal((close) => (
            <VerifyBrowser verify={verify} site={site} close={close} />
        ));
        verify.close = modal.Close;
    }
    catch (e) {
        logError("openVerifyBrowser", e);
        void release(verify, false);
    }
}

export function closeVerifyForUnload(): void {
    const verify = current;
    if (!verify) {
        return;
    }
    verify.unloading = true;
    try {
        verify.close?.();
    }
    catch (e) {
        logError("closeVerifyForUnload", e);
    }
    void release(verify, false);
}

function VerifyBrowser(props: { verify: OpenVerify; site: VerifySite; close: () => void }) {
    const { verify, site, close } = props;
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [said, setSaid] = useState("");
    const usingRef = useRef(false);
    const backedOutRef = useRef(false);
    const press = useBrowserPress();

    const finish = () => {
        if (verify.released) {
            return;
        }
        void release(verify, true).then(close);
    };

    const back = useModalBack(() => {
        backedOutRef.current = true;
        if (!verify.canGoBack) {
            return false;
        }
        verify.host.browser?.GoBack?.();
        return true;
    }, finish);

    async function takeLargest(use: NonNullable<VerifySite["use"]>) {
        if (usingRef.current || verify.released) {
            return;
        }
        usingRef.current = true;
        backedOutRef.current = false;
        try {
            const found = await verify.ads?.largestImage();
            const base64 = found ? await use.redraw(found) : "";
            if (verify.released || backedOutRef.current) {
                return;
            }
            if (base64) {
                use.take(base64);
                verify.onTaken?.();
            }
            else {
                setSaid(use.none);
            }
        }
        catch (e) {
            logFocusDebug("browser-verify", "use failed", String((e as Error)?.message ?? e));
            if (!verify.released && !backedOutRef.current) {
                setSaid(use.failed);
            }
        }
        finally {
            usingRef.current = false;
        }
    }

    useEffect(() => {
        const host = verify.host;
        const stage = stageRef.current;
        const win = stage?.ownerDocument.defaultView;
        let settleTimer = 0;
        let closeFrame = 0;
        let observer: ResizeObserver | null = null;
        if (stage && win) {
            const placeholder = () => stage.querySelector<HTMLElement>(".cd-browser-view");
            const sync = () => host.syncBounds(placeholder());
            sync();
            observer = new (win as any).ResizeObserver(sync) as ResizeObserver;
            const box = placeholder();
            if (box) {
                observer.observe(box);
            }
            let elapsed = 0;
            settleTimer = win.setInterval(() => {
                elapsed += BOUNDS_SETTLE_STEP_MS;
                sync();
                if (elapsed >= BOUNDS_SETTLE_MS) {
                    win.clearInterval(settleTimer);
                    settleTimer = 0;
                }
            }, BOUNDS_SETTLE_STEP_MS);

            const end = () => {
                if (closeFrame || verify.released) {
                    return;
                }
                closeFrame = parkPointerThenClose(win, () => {
                    closeFrame = 0;
                    finish();
                });
            };
            verify.onTaken = end;

            const checkCleared = (url: string, shown: string) => {
                if (verify.cleared || !url || isViewMarker(url) || isChallengeUrl(url)) {
                    return;
                }
                if (!shown || shown === "about:blank" || isViewMarker(shown)) {
                    return;
                }
                if (!site.isCleared(url, shown)) {
                    verify.challenged = true;
                    return;
                }
                verify.cleared = true;
                end();
            };
            verify.onLoad = (url, title) => {
                if (site.take?.(url)) {
                    end();
                    return;
                }
                const container = stage.querySelector<HTMLElement>(".cd-browser-container");
                if (container && !container.classList.contains("gpfocuswithin")) {
                    requestGamepadFocus(container);
                }
                const shown = title || host.currentTitle;
                logFocusDebug("browser-verify", "loaded", `${url} title=${shown}`);
                checkCleared(url, shown);
            };
            verify.onTitle = (title) => {
                checkCleared(host.currentUrl, title);
            };
        }
        const open = () => {
            if (verify.released) {
                return;
            }
            host.loadUrl(site.url);
            logFocusDebug("browser-verify", "opened", site.url);
        };
        if (site.adFree !== undefined) {
            const marker = newViewMarker();
            verify.ads = new AdFreeView();
            host.loadUrl(marker);
            void verify.ads.attach(marker, site.adFree, site.minWidth ?? 0).then(open);
        }
        else {
            open();
        }

        return () => {
            observer?.disconnect();
            if (settleTimer) {
                win?.clearInterval(settleTimer);
            }
            if (closeFrame) {
                win?.cancelAnimationFrame(closeFrame);
            }
            void release(verify, !verify.unloading);
        };
    }, []);

    const { use } = site;
    const components = resolveBrowserComponents();
    const wrapper = verify.host.browser;
    const raw = verify.host.view;

    return (
        <ModalRoot closeModal={site.wide ? back : finish} className="cd-browser-dialog cd-browser-expanded">
            <style>{BROWSER_MODAL_CSS}{VERIFY_CSS}</style>
            <div className="cd-browser-outer">
                <Focusable focusable={false} childFocusDisabled className="cd-verify-title">
                    <span>{said || site.title}</span>
                    {use && (
                        <DialogButton focusable={false} {...press("use", () => void takeLargest(use))} style={USE_BUTTON_STYLE}>
                            {use.label}
                        </DialogButton>
                    )}
                </Focusable>
                <div className={site.wide ? "cd-browser-stage" : "cd-browser-stage cd-verify-stage"} ref={stageRef}>
                    <ErrorBoundary where="verify browser">
                        {components && wrapper && raw && (
                            <components.GamepadHost
                                browser={wrapper}
                                visible={true}
                                autoFocus={true}
                                classNameContainer="cd-browser-container"
                            >
                                <components.ViewRenderer
                                    browser={raw}
                                    visible={true}
                                    underlay={false}
                                    className="cd-browser-view"
                                />
                            </components.GamepadHost>
                        )}
                    </ErrorBoundary>
                </div>
            </div>
        </ModalRoot>
    );
}
