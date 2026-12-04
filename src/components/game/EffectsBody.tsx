import type { ReactNode } from "react";

import { multiplayerSetDolphinOption } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { DolphinOption, FakeHdr, PlayInfo } from "../../types";
import { logError } from "../../utils/errors";
import { modalBodyStyle } from "../../utils/style";
import { OptionRow, scoped } from "./ControlsModal";

export function EffectsBody(props: {
    language: LanguageCode;
    gameId: number;
    fakeHdr: PlayInfo["fakeHdr"];
    onSaved: (key: DolphinOption, value: FakeHdr) => void;
}) {
    const { language, gameId, fakeHdr, onSaved } = props;
    if (!fakeHdr) {
        return <div style={modalBodyStyle()}>{t(language, "No effects for this game.")}</div>;
    }

    function toggle(key: DolphinOption, current: FakeHdr) {
        const next: FakeHdr = current === "on" ? "" : "on";
        multiplayerSetDolphinOption(gameId, key, next)
            .then((saved) => {
                if (saved.ok) {
                    onSaved(key, next);
                }
            })
            .catch((e) => logError(`effects: couldn't save the game's ${key}`, e));
    }

    const name = t(language, "Fake HDR");
    const about = t(language, "Adds a soft glow to bright areas, like an HDR look. Based on CeeJay.dk's SweetFX shader.");
    const own = fakeHdr.own && <div>{t(language, "This game has its own Dolphin setting.")}</div>;
    function note(scope: string): ReactNode {
        return (
            <>
                <div>{about}</div>
                <div>{scope}</div>
                {own}
            </>
        );
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            <OptionRow
                focusKey="fx:fakehdr:play"
                focusFallback={["fx:fakehdr:stream", "pgs:tab:effects", "pgs:title"]}
                label={scoped(language, name, t(language, "For Play, Link Play, and Couch Play"))}
                note={note(t(language, "Applies only to games launched from CheevoDeck as a session-only override. When on, your Dolphin settings are not touched. When off, your post-processing setting in Dolphin is applied."))}
                value={t(language, fakeHdr.current === "on" ? "On" : "Off")}
                onClick={() => toggle("dolphinFakeHdr", fakeHdr.current)}
            />
            <OptionRow
                focusKey="fx:fakehdr:stream"
                focusFallback={["fx:fakehdr:play", "pgs:tab:effects", "pgs:title"]}
                label={scoped(language, name, t(language, "When you host Stream Play"))}
                note={note(t(language, "Everyone watching your stream sees it too."))}
                value={t(language, fakeHdr.stream === "on" ? "On" : "Off")}
                onClick={() => toggle("streamDolphinFakeHdr", fakeHdr.stream)}
            />
        </div>
    );
}
