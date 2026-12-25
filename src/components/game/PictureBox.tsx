import { Focusable } from "@decky/ui";
import { useEffect, useState } from "react";

import { getGameImageCached } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { PictureSlot } from "../../types";
import { logError } from "../../utils/errors";
import { playOkSound } from "../../utils/navSound";
import { modalBodyStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { InlineSpinner } from "../ui/InlineSpinner";

const BOX_HEIGHT_PX = 100;

type PictureBoxProps = {
    language: LanguageCode;
    gameId: number;
    slot: PictureSlot;
    label: string;
    token: string | null;
    loading: boolean;
    disabled: boolean;
    onChoose?: () => void;
    onEnter: () => void;
    onLeave: () => void;
};

export function PictureBox(props: PictureBoxProps) {
    const { language, gameId, slot, label, token, loading, disabled, onChoose, onEnter, onLeave } = props;
    const [focused, setFocused] = useState(false);
    const [picture, setPicture] = useState<{ token: string; dataUri: string | null } | null>(null);

    useEffect(() => {
        if (!token) {
            return;
        }
        let alive = true;
        getGameImageCached(gameId, slot, token)
            .then(({ dataUri }) => {
                if (alive) {
                    setPicture({ token, dataUri });
                }
            })
            .catch((e) => logError(`game info: couldn't load the ${slot}`, e));
        return () => {
            alive = false;
        };
    }, [gameId, slot, token]);

    const shown = !loading && picture?.token === token ? picture.dataUri : null;

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", flex: 1, minWidth: 0, opacity: disabled ? 0.6 : 1 }}>
            <FocusTarget focusKey={`pgs:info:${slot}`} focusFallback={["pgs:tab:info"]} style={{ display: "flex", width: "100%" }}>
                <Focusable
                    onActivate={() => {
                        if (onChoose) {
                            playOkSound();
                            onChoose();
                        }
                    }}
                    noFocusRing
                    onGamepadFocus={() => {
                        setFocused(true);
                        onEnter();
                    }}
                    onGamepadBlur={() => {
                        setFocused(false);
                        onLeave();
                    }}
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "100%",
                        height: `${BOX_HEIGHT_PX}px`,
                        boxSizing: "border-box",
                        border: shown ? undefined : "1px solid rgba(255, 255, 255, 0.35)",
                        ...focusReticle(focused, false)
                    }}
                >
                    {loading && <InlineSpinner label={t(language, "Loading...")} />}
                    {shown && (
                        <img src={shown} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
                    )}
                </Focusable>
            </FocusTarget>
            <div style={{ ...modalBodyStyle(), textAlign: "center" }}>{label}</div>
        </div>
    );
}
