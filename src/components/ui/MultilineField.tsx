import { TextField } from "@decky/ui";
import { useLayoutEffect, useRef, useState } from "react";

import { steamModule } from "../../utils/steam/lookup";

const isTextBox = (value: any) => typeof value?.render === "function" && value.render.toString().includes("refKeyboardHandle");

const STEAM_CLASSES = "DialogInput DialogInputPlaceholder DialogTextInputBase cheevodeck-virtualkeyboard-arrows";

const ROWS = 6;

const DIR_UP = 9;
const DIR_DOWN = 10;
const LINES_PER_PRESS = 2;

let knownIndex = 0;

function textBoxes(): any[] {
    const first = steamModule<any>("text box", isTextBox);
    const second = first && steamModule<any>("other text box", (value) => isTextBox(value) && value !== first);
    return [first, second].filter(Boolean);
}

export function MultilineField(props: { value: string; onChange: (next: string) => void }) {
    const { value, onChange } = props;
    const [index, setIndex] = useState(knownIndex);
    const boxRef = useRef<HTMLElement | null>(null);
    const TextBox = textBoxes()[index];

    useLayoutEffect(() => {
        if (!boxRef.current) {
            return;
        }
        if (boxRef.current.tagName === "TEXTAREA") {
            knownIndex = index;
        }
        else {
            setIndex(index + 1);
        }
    }, [index]);

    function scrollFirst(evt: { detail?: { button?: number } }): boolean {
        const box = boxRef.current;
        const button = evt.detail?.button;
        if (!box || (button !== DIR_UP && button !== DIR_DOWN)) {
            return false;
        }
        const before = box.scrollTop;
        const line = parseFloat(box.ownerDocument.defaultView!.getComputedStyle(box).lineHeight) || 20;
        box.scrollTop = before + (button === DIR_DOWN ? line : -line) * LINES_PER_PRESS;
        return Math.abs(box.scrollTop - before) >= 1;
    }

    const change = (e: { target: { value: string } }) => onChange(e.target.value);
    if (!TextBox) {
        return <TextField value={value} onChange={change} />;
    }
    return (
        <TextBox
            key={index}
            ref={boxRef}
            value={value}
            onChange={change}
            onGamepadDirection={scrollFirst}
            noFocusRing
            rows={ROWS}
            className={STEAM_CLASSES}
            style={{ width: "100%", boxSizing: "border-box", resize: "none" }}
        />
    );
}
