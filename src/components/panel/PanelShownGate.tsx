import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { logFocusDebug } from "../../api";

export function PanelShownGate(props: { children: ReactNode }) {
    const markerRef = useRef<HTMLDivElement | null>(null);
    const [shown, setShown] = useState(false);

    useLayoutEffect(() => {
        const marker = markerRef.current;
        const view = marker?.ownerDocument.defaultView;
        if (shown || !marker || !view) {
            return;
        }
        const onScreen = () => marker.getClientRects().length > 0;
        if (onScreen()) {
            setShown(true);
            return;
        }
        logFocusDebug("panel-shown", "waiting", "opened behind another tab");
        const observer = new view.ResizeObserver(() => {
            if (!onScreen()) {
                return;
            }
            observer.disconnect();
            logFocusDebug("panel-shown", "true", "tab switched to");
            setShown(true);
        });
        observer.observe(marker);
        return () => {
            observer.disconnect();
        };
    }, [shown]);

    return (
        <>
            <div ref={markerRef} />
            {shown ? props.children : null}
        </>
    );
}
