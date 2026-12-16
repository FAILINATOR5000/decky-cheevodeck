import { useLayoutEffect, type RefObject } from "react";
import { findScroller } from "./useSlidingWindow";

export function useTabsScrollToTop(frameRef: RefObject<HTMLElement | null>, tabKeyPrefix: string, layoutKey: string): void {
    useLayoutEffect(() => {
        const frame = frameRef.current;
        const scroller = frame ? findScroller(frame) : null;
        if (!frame || !scroller) {
            return;
        }
        const contentTop = scroller.getBoundingClientRect().top - scroller.scrollTop;
        for (const button of frame.querySelectorAll<HTMLElement>(`[data-focus-key^="${tabKeyPrefix}"] button`)) {
            button.style.scrollMarginTop = `${Math.max(0, button.getBoundingClientRect().top - contentTop)}px`;
        }
    }, [frameRef, tabKeyPrefix, layoutKey]);
}
