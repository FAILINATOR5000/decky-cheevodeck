import { useLayoutEffect, useState, type RefObject } from "react";

export function useModalFloor(frameRef: RefObject<HTMLElement | null>, enabled: boolean): number | undefined {
    const [floor, setFloor] = useState<number>();

    useLayoutEffect(() => {
        const frame = frameRef.current;
        const view = frame?.ownerDocument.defaultView;
        if (!enabled || !frame || !view) {
            return;
        }
        const measure = () => {
            let chrome = 0;
            let node = frame.parentElement;
            while (node) {
                const style = view.getComputedStyle(node);
                const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
                if (style.overflowY === "auto") {
                    setFloor(node.clientHeight - padding - chrome);
                    return;
                }
                chrome += padding + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
                node = node.parentElement;
            }
        };
        measure();
        view.addEventListener("resize", measure);
        return () => view.removeEventListener("resize", measure);
    }, [frameRef, enabled]);

    return enabled ? floor : undefined;
}
