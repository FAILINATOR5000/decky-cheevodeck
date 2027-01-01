import { useState, type ReactNode } from "react";

import { multiplayerSetControlsOption, multiplayerSetPlayAdapter } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { ControlsOption, FaceSwap, MultiplayerAdapter, StickDpad } from "../../types";
import type { GlyphButton } from "../../utils/controllerGlyphs";
import { logError } from "../../utils/errors";
import { modalSize } from "../../utils/scale";
import { achievementGreen, modalBodyStyle } from "../../utils/style";
import { ButtonPrompt, GlyphGroup } from "../ui/ButtonPrompt";
import { FocusableItem } from "../ui/FocusableItem";
import { ToggleRow } from "../ui/ToggleRow";

const AUTO_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Auto (Team Player with 3 or more controllers)",
    "4way": "Multiplayer Adapter: Auto (4-Way Play with 3 or more controllers)",
    port1: "Multitap: Auto (Port 1 with 3 or more controllers)",
    port2: "Multitap: Auto (Port 2 with 3 or more controllers)",
    on: "Multitap: Auto (On with 3 or more controllers)"
};

const CHOICE_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Team Player",
    "4way": "Multiplayer Adapter: 4-Way Play",
    port1: "Multitap: Port 1",
    port2: "Multitap: Port 2"
};

export function ControlsBody(props: {
    language: LanguageCode;
    gameId: number;
    choices: MultiplayerAdapter[];
    tapAuto: string;
    chosen: MultiplayerAdapter;
    onSaved: (chosen: MultiplayerAdapter) => void;
}) {
    const { language, gameId, choices, tapAuto, onSaved } = props;
    const [chosen, setChosen] = useState(props.chosen);
    const genesis = choices.includes("team");

    function label(choice: MultiplayerAdapter) {
        if (choice === "auto" && tapAuto) {
            return AUTO_LABELS[tapAuto] ?? AUTO_LABELS.on;
        }
        if (choice === "auto") {
            return genesis ? "Multiplayer Adapter: Auto (Off)" : "Multitap: Auto (Off)";
        }
        if (choice === "off") {
            return genesis ? "Multiplayer Adapter: Off" : "Multitap: Off";
        }
        return CHOICE_LABELS[choice];
    }

    function choose(choice: MultiplayerAdapter) {
        if (choice === chosen) {
            return;
        }
        multiplayerSetPlayAdapter(gameId, choice)
            .then((saved) => {
                if (saved.ok) {
                    setChosen(choice);
                    onSaved(choice);
                }
            })
            .catch((e) => logError("controls: couldn't save the game's Play adapter", e));
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            {choices.map((choice) => (
                <FocusableItem
                    key={choice}
                    focusKey={`controls:choice:${choice}`}
                    outerStyle={{ width: "100%", minWidth: 0 }}
                    onClick={() => choose(choice)}
                    bottomSeparator="none"
                >
                    <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px", textAlign: "left" }}>
                        <span style={{ flex: 1, minWidth: 0, fontWeight: choice === chosen ? 700 : 500 }}>{t(language, label(choice))}</span>
                        {choice === chosen && <span style={{ color: achievementGreen, flexShrink: 0 }}>{"✔"}</span>}
                    </div>
                </FocusableItem>
            ))}
        </div>
    );
}

function ControlsTitle(props: { children: ReactNode }) {
    return <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700 }}>{props.children}</div>;
}

export function ControlsSection(props: { title: string; note: string; children?: ReactNode }) {
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            <ControlsTitle>{props.title}</ControlsTitle>
            <div style={modalBodyStyle()}>{props.note}</div>
            {props.children}
        </div>
    );
}

type ControlsSaved = (key: ControlsOption, value: string) => void;

const STICK_STEPS: StickDpad[] = ["on", "off", ""];
const STICK_LABELS: Record<StickDpad, string> = {
    on: "On",
    off: "Off",
    "": "Your RetroArch setting"
};
const SWAP_STEPS: FaceSwap[] = ["", "ab", "xy", "abxy"];

function nextStep<T>(steps: T[], current: T): T {
    return steps[(steps.indexOf(current) + 1) % steps.length];
}

export function saveOption(gameId: number, key: ControlsOption, value: string, onSaved: ControlsSaved) {
    multiplayerSetControlsOption(gameId, key, value)
        .then((saved) => {
            if (saved.ok) {
                onSaved(key, value);
            }
        })
        .catch((e) => logError(`controls: couldn't save the game's ${key}`, e));
}

type OptionRowProps = {
    focusKey: string;
    focusFallback?: string[];
    label: string;
    note: ReactNode;
    value: ReactNode;
    disabled?: boolean;
    onClick: () => void;
};

export function OptionRow(props: OptionRowProps) {
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: 0, marginTop: "6px" }}>
            <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700 }}>{props.label}</div>
            <div style={modalBodyStyle()}>{props.note}</div>
            <FocusableItem
                focusKey={props.focusKey}
                focusFallback={props.focusFallback}
                outerStyle={{ width: "100%", minWidth: 0 }}
                onClick={props.onClick}
                disabled={props.disabled}
                bottomSeparator="none"
            >
                <span style={{ width: "100%", display: "flex", alignItems: "center", fontWeight: 700 }}>{props.value}</span>
            </FocusableItem>
        </div>
    );
}

export type ControlsRows = "both" | "device" | "stream";

type SectionProps<T> = {
    language: LanguageCode;
    gameId: number;
    play: T;
    stream: T;
    playToo: boolean;
    rows: ControlsRows;
    onSaved: ControlsSaved;
};

function showsRows(rows: ControlsRows, playToo: boolean) {
    return { device: rows !== "stream", stream: rows === "stream" || (rows === "both" && playToo) };
}

export function scoped(language: LanguageCode, name: string, scope: string) {
    return t(language, "{{name}}: {{scope}}", { name, scope });
}

function sentences(language: LanguageCode, first: string, second: string) {
    return t(language, "{{first}} {{second}}", { first, second });
}

function RowStack(props: { children: ReactNode }) {
    return <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>{props.children}</div>;
}

function deviceLabel(language: LanguageCode, playToo: boolean) {
    return t(language, playToo ? "For Play, Link Play, and Couch Play" : "For Link Play and Couch Play");
}

export function StickSection(props: SectionProps<StickDpad>) {
    const { language, gameId, play, stream, playToo, rows, onSaved } = props;
    const shows = showsRows(rows, playToo);
    const name = t(language, "Stick as D-Pad");
    const about = t(language, "Enabling this allows your left stick to mimic d-pad presses.");
    return (
        <RowStack>
            {shows.device && (
                <OptionRow
                    focusKey="controls:stick:play"
                    label={scoped(language, name, deviceLabel(language, playToo))}
                    note={sentences(language, about, t(language, "This affects all controllers connected to your device."))}
                    value={t(language, STICK_LABELS[play])}
                    onClick={() => saveOption(gameId, "stickDpad", nextStep(STICK_STEPS, play), onSaved)}
                />
            )}
            {shows.stream && (
                <OptionRow
                    focusKey="controls:stick:stream"
                    label={scoped(language, name, t(language, "When you host Stream Play"))}
                    note={sentences(language, about, t(language, "This affects all users locally and online when you are hosting Stream Play."))}
                    value={t(language, STICK_LABELS[stream])}
                    onClick={() => saveOption(gameId, "streamStickDpad", nextStep(STICK_STEPS, stream), onSaved)}
                />
            )}
        </RowStack>
    );
}

function SwapLabel(props: { language: LanguageCode; swap: FaceSwap }) {
    const { language, swap } = props;
    if (!swap) {
        return <>{t(language, "Off")}</>;
    }
    const size = 13;
    const glyph = (button: GlyphButton) => (
        <span key={button} style={{ display: "inline-flex", verticalAlign: "middle" }}>
            <GlyphGroup buttons={[button]} fontSize={size} />
        </span>
    );
    if (swap === "abxy") {
        return (
            <ButtonPrompt
                language={language}
                textKey="Swap {{button}}/{{button}} and {{button}}/{{button}}"
                groups={[glyph("a"), glyph("b"), glyph("x"), glyph("y")]}
                fontSize={size}
            />
        );
    }
    const pair = swap === "ab" ? [glyph("a"), glyph("b")] : [glyph("x"), glyph("y")];
    return <ButtonPrompt language={language} textKey="Swap {{button}} and {{button}}" groups={pair} fontSize={size} />;
}

export function FaceButtonsSection(props: SectionProps<FaceSwap> & { ownSettings: boolean; hasMotion: boolean }) {
    const { language, gameId, play, stream, playToo, rows, onSaved, ownSettings, hasMotion } = props;
    const shows = showsRows(rows, playToo);
    const name = t(language, "Swap Face Buttons");
    const about = t(language, "Swaps the buttons on your controllers. Useful if you are using an Xbox-style controller and want to map Nintendo-style games to your literal controls. For example, A = A, and B = B.");
    return (
        <RowStack>
            {shows.device && (
                <OptionRow
                    focusKey="controls:swap:play"
                    label={scoped(language, name, deviceLabel(language, playToo))}
                    note={hasMotion ? sentences(language, about, t(language, "With Motion Controls on, only swapping both pairs works."))
                        : ownSettings ? about
                            : sentences(language, about, t(language, "This affects all controllers connected to your device."))}
                    value={<SwapLabel language={language} swap={play} />}
                    onClick={() => saveOption(gameId, "faceSwap", nextStep(SWAP_STEPS, play), onSaved)}
                />
            )}
            {shows.stream && (
                <OptionRow
                    focusKey="controls:swap:stream"
                    label={scoped(language, name, t(language, "When you host Stream Play"))}
                    note={ownSettings ? about : sentences(language, about, t(language, "This affects all users locally and online when you are hosting Stream Play."))}
                    value={<SwapLabel language={language} swap={stream} />}
                    onClick={() => saveOption(gameId, "streamFaceSwap", nextStep(SWAP_STEPS, stream), onSaved)}
                />
            )}
        </RowStack>
    );
}

export function EdenProfileRows(props: {
    language: LanguageCode;
    gameId: number;
    profiles: { id: string; name: string }[];
    all: string;
    own: string;
    onSaved: ControlsSaved;
}) {
    const { language, gameId, profiles, all, own, onSaved } = props;
    const steps = ["", ...profiles.map((profile) => profile.id)];
    const name = t(language, "Eden Profile");
    const rowFor = (key: "edenProfileAll" | "edenProfile", saved: string, scope: string, note: string, unset: string) => {
        const chosen = profiles.find((profile) => profile.id === saved);
        return (
            <OptionRow
                focusKey={`pgs:${key}`}
                focusFallback={["pgs:tab:emulator", "pgs:title"]}
                label={scoped(language, name, t(language, scope))}
                note={t(language, note)}
                value={chosen ? chosen.name : t(language, unset)}
                onClick={() => saveOption(gameId, key, nextStep(steps, chosen ? chosen.id : ""), onSaved)}
            />
        );
    };
    return (
        <RowStack>
            {rowFor("edenProfileAll", all, "All Switch Games",
                "Choose whose saves your Switch games use when you launch them from CheevoDeck. Your Eden settings aren't changed.",
                "Your Eden setting")}
            {rowFor("edenProfile", own, "This Game", "Choose a different profile for this game only.", "Same as All Switch Games")}
        </RowStack>
    );
}

const WIDE_STEPS = ["", "on", "off"];
const WIDE_LABELS: Record<string, string> = { on: "On", off: "Off" };

export function XboxWideRows(props: {
    language: LanguageCode;
    gameId: number;
    all: string;
    own: string;
    stretch: boolean;
    onSaved: ControlsSaved;
}) {
    const { language, gameId, all, own, stretch, onSaved } = props;
    const name = t(language, "Enable Widescreen Support");
    const focusFallback = ["pgs:tab:emulator", "pgs:title"];
    const rowFor = (key: "xboxWideAll" | "xboxWide", saved: string, scope: string, note: string, unset: string) => (
        <OptionRow
            focusKey={`pgs:${key}`}
            focusFallback={focusFallback}
            label={scoped(language, name, t(language, scope))}
            note={t(language, note)}
            value={t(language, WIDE_LABELS[saved] ?? unset)}
            onClick={() => saveOption(gameId, key, nextStep(WIDE_STEPS, saved), onSaved)}
        />
    );
    return (
        <RowStack>
            {rowFor("xboxWideAll", all, "All Xbox Games",
                "Configures it so games that support widescreen are properly displayed in widescreen, while also ensuring 4:3 games display correctly as well. The first time you start xemu, it takes effect from the second launch.",
                "Your xemu setting")}
            {rowFor("xboxWide", own, "This Game", "Choose a different setting for this game only.", "Same as All Xbox Games")}
            <ToggleRow
                label={t(language, "Force Widescreen")}
                value={stretch}
                onChange={(on) => saveOption(gameId, "xboxStretch", on ? "on" : "", onSaved)}
                controlled
                focusKey="pgs:xboxStretch"
                focusFallback={focusFallback}
                help={t(language, "Stretches this game to 16:9, even if it doesn't support widescreen.")}
                modalHelp
            />
        </RowStack>
    );
}
