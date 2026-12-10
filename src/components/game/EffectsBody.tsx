import { useState, type ReactNode } from "react";

import {
    multiplayerRetroarchUseVulkan,
    multiplayerSetDolphinOption,
    multiplayerSetRetroarchBilinear,
    multiplayerSetRetroarchShaders
} from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { DolphinOption, FakeHdr, PlayInfo, ShaderChoice, ShadersInfo } from "../../types";
import { logError } from "../../utils/errors";
import { modalBodyStyle } from "../../utils/style";
import { FocusableItem } from "../ui/FocusableItem";
import { OptionRow, scoped } from "./ControlsModal";

const SHADER_STEPS: ShaderChoice[] = ["", "on", "off"];
const SHADER_LABELS: Record<ShaderChoice, string> = { "": "Default", on: "On", off: "Off" };

export function EffectsBody(props: {
    language: LanguageCode;
    gameId: number;
    fakeHdr: PlayInfo["fakeHdr"];
    shaders: PlayInfo["shaders"];
    onSaved: (key: DolphinOption, value: FakeHdr) => void;
    onShaders: (shaders: ShadersInfo) => void;
}) {
    const { language, gameId, fakeHdr, shaders, onSaved, onShaders } = props;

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
    const own = fakeHdr?.own && <div>{t(language, "This game has its own Dolphin setting.")}</div>;
    const space = language === "ja" ? "" : " ";
    function note(scope: string): ReactNode {
        return (
            <>
                <div>{about}{space}{scope}</div>
                {own}
            </>
        );
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            {shaders && <ShadersRow language={language} gameId={gameId} shaders={shaders} onShaders={onShaders} />}
            {fakeHdr && (
                <>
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
                </>
            )}
            {!shaders && !fakeHdr && <div style={modalBodyStyle()}>{t(language, "No effects for this game.")}</div>}
        </div>
    );
}

function ShadersRow(props: { language: LanguageCode; gameId: number; shaders: ShadersInfo; onShaders: (shaders: ShadersInfo) => void }) {
    const { language, gameId, shaders, onShaders } = props;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const stuck = shaders.blocked === "presets" || shaders.missing || shaders.shared;

    function answered(found: { ok: boolean; error?: string; shaders?: ShadersInfo }) {
        if (found.shaders) {
            onShaders(found.shaders);
        }
        setError(found.ok ? "" : found.error ?? "write");
    }

    function choose() {
        if (busy) {
            return;
        }
        const next = stuck ? "" : SHADER_STEPS[(SHADER_STEPS.indexOf(shaders.current) + 1) % SHADER_STEPS.length];
        setBusy(true);
        multiplayerSetRetroarchShaders(gameId, next)
            .then(answered)
            .catch((e) => logError(`effects: couldn't set the game's shaders to "${next}"`, e))
            .finally(() => setBusy(false));
    }

    function toggleBilinear() {
        if (busy) {
            return;
        }
        setBusy(true);
        const next = SHADER_STEPS[(SHADER_STEPS.indexOf(shaders.bilinear) + 1) % SHADER_STEPS.length];
        multiplayerSetRetroarchBilinear(gameId, next)
            .then(answered)
            .catch((e) => logError("effects: couldn't change the game's bilinear filtering", e))
            .finally(() => setBusy(false));
    }

    function useVulkan() {
        if (busy) {
            return;
        }
        setBusy(true);
        multiplayerRetroarchUseVulkan(gameId)
            .then(answered)
            .catch((e) => logError("effects: couldn't switch RetroArch to Vulkan", e))
            .finally(() => setBusy(false));
    }

    const lines: string[] = [
        shaders.group === "lcd"
            ? "Turn on to give your game an LCD handheld screen look. When Default is selected, it uses your current RetroArch settings instead."
            : "Turn on to give your game a CRT TV look. When Default is selected, it uses your current RetroArch settings."
    ];
    if (shaders.current === "on" && shaders.widescreen) {
        lines.push("EmuDeck turns this off in widescreen.");
    }
    if (shaders.blocked === "overrides") {
        lines.push("Overrides are turned off in RetroArch. Changing this setting turns them on.");
    }
    else if (shaders.blocked === "presets") {
        lines.push("Shader presets are turned off in RetroArch.");
    }
    if (shaders.missing) {
        lines.push("This system's shader isn't available in your RetroArch.");
    }
    if (shaders.shared || error === "shared") {
        lines.push("This game shares its RetroArch override with another game that already has a choice.");
    }
    if (shaders.video !== "ok") {
        lines.push("Shaders need RetroArch's Vulkan video driver.");
    }
    if (error === "running" || (!error && shaders.running)) {
        lines.push("Close RetroArch first.");
    }
    else if (error && error !== "shared") {
        lines.push("Couldn't change RetroArch's settings.");
    }

    return (
        <>
            <OptionRow
                focusKey="fx:shaders"
                focusFallback={["pgs:tab:effects", "pgs:title"]}
                label={t(language, "Shaders")}
                note={lines.map((line) => <div key={line}>{t(language, line)}</div>)}
                value={t(language, SHADER_LABELS[shaders.current])}
                disabled={stuck && !shaders.recorded}
                onClick={choose}
            />
            {shaders.smoothing && (
                <OptionRow
                    focusKey="fx:shaders:bilinear"
                    focusFallback={["fx:shaders", "pgs:tab:effects", "pgs:title"]}
                    label={t(language, "Use Bilinear Filtering When Shaders Are Off")}
                    note={t(language, "When Shaders is turned off, whether or not to apply a smoothing effect to the pixels. When Default is selected, it uses your current RetroArch settings.")}
                    value={t(language, SHADER_LABELS[shaders.bilinear])}
                    disabled={stuck && !shaders.recorded}
                    onClick={toggleBilinear}
                />
            )}
            {shaders.video === "switch" && (
                <FocusableItem
                    focusKey="fx:shaders:vulkan"
                    focusFallback={["fx:shaders", "pgs:tab:effects", "pgs:title"]}
                    outerStyle={{ width: "100%", minWidth: 0 }}
                    onClick={useVulkan}
                    bottomSeparator="none"
                >
                    <span style={{ width: "100%", display: "flex", alignItems: "center", fontWeight: 700 }}>
                        {t(language, "Switch RetroArch to Vulkan")}
                    </span>
                </FocusableItem>
            )}
        </>
    );
}
