import { useEffect, useRef, type RefObject } from "react";

import type { ShortcutAction, ShortcutButton } from "../types";
import { SHORTCUT_BUTTON_BY_CODE } from "../utils/gamepadButtons";
import { modalEchoPending } from "../utils/modalRegistry";
import { longPressOf } from "../utils/options";

type ButtonEvent = CustomEvent<{ button?: number; is_repeat?: boolean }>;

type Plan = {
    fires: ShortcutAction;
    fireAtMs: number;
    short: ShortcutAction | null;
    shortFromMs: number | null;
};

type Waiting = {
    button: ShortcutButton;
    timer: ReturnType<typeof setTimeout>;
    fires: ShortcutAction;
    fireAt: number;
    short: ShortcutAction | null;
    shortFrom: number | null;
};

const PADDLES: ReadonlySet<ShortcutButton> = new Set(["l4", "l5", "r4", "r5"]);

const BACKEND_ACTIONS: ReadonlySet<ShortcutAction> = new Set(["pushToTalk", "voiceMute"]);

const bound = (action: ShortcutAction | undefined): action is ShortcutAction => !!action && action !== "none";

export function usePaddleHold(
    rootRef: RefObject<HTMLElement | null>,
    bindings: Record<ShortcutButton, ShortcutAction>,
    shortMs: number,
    longGapMs: number,
    enabled: boolean,
    run: (action: ShortcutAction) => void
): void {
    const latest = useRef({ bindings, shortMs, longGapMs, enabled, run });
    latest.current = { bindings, shortMs, longGapMs, enabled, run };

    useEffect(() => {
        const root = rootRef.current;
        if (!root) {
            return;
        }
        let waiting: Waiting | null = null;

        const planFor = (button: ShortcutButton | undefined): Plan | null => {
            const { bindings, shortMs, longGapMs, enabled } = latest.current;
            if (!enabled || !button || !PADDLES.has(button)) {
                return null;
            }
            const short = bindings[button];
            if (short === "pushToTalk") {
                return null;
            }
            const longKey = longPressOf(button);
            const long = longKey ? bindings[longKey] : undefined;
            if (bound(long)) {
                return { fires: long, fireAtMs: shortMs + longGapMs, short: bound(short) ? short : null, shortFromMs: shortMs };
            }
            if (shortMs > 0 && bound(short) && !BACKEND_ACTIONS.has(short)) {
                return { fires: short, fireAtMs: shortMs, short: null, shortFromMs: null };
            }
            return null;
        };

        const stopWaiting = () => {
            if (waiting) {
                clearTimeout(waiting.timer);
                waiting = null;
            }
        };

        const onDown = (evt: Event) => {
            const detail = (evt as ButtonEvent).detail;
            const code = detail?.button;
            if (code === undefined) {
                return;
            }
            const button = SHORTCUT_BUTTON_BY_CODE[code];
            const plan = planFor(button);
            if (detail.is_repeat) {
                if (plan) {
                    evt.stopPropagation();
                }
                return;
            }
            if (waiting) {
                stopWaiting();
                if (plan) {
                    evt.stopPropagation();
                }
                return;
            }
            if (!plan || modalEchoPending()) {
                return;
            }
            evt.stopPropagation();
            const now = Date.now();
            waiting = {
                button,
                fires: plan.fires,
                fireAt: now + plan.fireAtMs,
                short: plan.short,
                shortFrom: plan.shortFromMs === null ? null : now + plan.shortFromMs,
                timer: setTimeout(() => {
                    waiting = null;
                    if (latest.current.enabled) {
                        latest.current.run(plan.fires);
                    }
                }, plan.fireAtMs)
            };
        };

        const onUp = (evt: Event) => {
            const code = (evt as ButtonEvent).detail?.button;
            if (code === undefined || !waiting || SHORTCUT_BUTTON_BY_CODE[code] !== waiting.button) {
                return;
            }
            const { fires, fireAt, short, shortFrom } = waiting;
            stopWaiting();
            if (!latest.current.enabled) {
                return;
            }
            const now = Date.now();
            if (now >= fireAt) {
                latest.current.run(fires);
            }
            else if (short && shortFrom !== null && now >= shortFrom) {
                latest.current.run(short);
            }
        };

        root.addEventListener("vgp_onbuttondown", onDown, true);
        root.addEventListener("vgp_onbuttonup", onUp, true);
        return () => {
            stopWaiting();
            root.removeEventListener("vgp_onbuttondown", onDown, true);
            root.removeEventListener("vgp_onbuttonup", onUp, true);
        };
    }, [rootRef]);
}
