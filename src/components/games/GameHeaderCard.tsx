import { Focusable } from "@decky/ui";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { getCachedGameImageDataUri, getGameImageCached } from "../../api";
import { AwardStatusBadge } from "../achievements/AwardStatusBadge";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { FadeImage } from "../ui/FadeImage";
import { FocusTarget } from "../ui/FocusTarget";
import { focusReticle } from "../ui/HeadingStop";
import { t, type LanguageCode } from "../../locales";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { consoleInlineName } from "../../utils/consoles";
import { logError } from "../../utils/errors";
import { bannerSize, headerSize, textSize } from "../../utils/scale";
import { bodyTextStyle } from "../../utils/style";
import type { Payload } from "../../types";

type GameHeaderArt = {
    iconUri: string | null;
    iconCold: boolean;
    ingameUri: string | null;
    ingameCold: boolean;
};

function cachedArt(gameId: number | null): GameHeaderArt {
    const iconUri = getCachedGameImageDataUri(gameId, "icon");
    const ingameUri = getCachedGameImageDataUri(gameId, "ingame");
    return { iconUri, iconCold: iconUri === null, ingameUri, ingameCold: ingameUri === null };
}

const NO_ART: GameHeaderArt = { iconUri: null, iconCold: false, ingameUri: null, ingameCold: false };

export function useGameHeaderArt(
    gameId: number | null,
    payload: Payload | null | undefined,
    enabled: boolean
): GameHeaderArt {
    const own = payload && payload.gameId === gameId ? payload : null;
    const iconUrl = own?.imageIcon;
    const ingameUrl = own?.imageIngame;
    const [art, setArt] = useState<GameHeaderArt>(() => cachedArt(gameId));
    const [artFor, setArtFor] = useState(gameId);

    let shown = art;
    if (artFor !== gameId) {
        shown = enabled && gameId !== null ? cachedArt(gameId) : NO_ART;
        setArtFor(gameId);
        setArt(shown);
    }

    useEffect(() => {
        if (!enabled || gameId === null) {
            setArt(NO_ART);
            return;
        }
        const cached = cachedArt(gameId);
        setArt((from) => from.iconUri === cached.iconUri && from.ingameUri === cached.ingameUri ? from : cached);
        let cancelled = false;
        for (const kind of ["icon", "ingame"] as const) {
            const url = kind === "icon" ? iconUrl : ingameUrl;
            void (async () => {
                try {
                    const result = await getGameImageCached(gameId, kind, url ?? null);
                    if (!cancelled && result?.dataUri) {
                        const dataUri = result.dataUri;
                        setArt((from) => kind === "icon" ? { ...from, iconUri: dataUri } : { ...from, ingameUri: dataUri });
                    }
                }
                catch (e) {
                    logError("GameHeaderCard getGameImageCached", e);
                }
            })();
        }
        return () => {
            cancelled = true;
        };
    }, [gameId, iconUrl, ingameUrl, enabled]);

    useEffect(() => {
        if ((art.iconCold && art.iconUri) || (art.ingameCold && art.ingameUri)) {
            setArt((from) => ({ ...from, iconCold: from.iconCold && !from.iconUri, ingameCold: from.ingameCold && !from.ingameUri }));
        }
    }, [art.iconCold, art.iconUri, art.ingameCold, art.ingameUri]);

    return shown;
}

type GameHeaderFocus = {
    key: string;
    fallback: string[];
    hints: ButtonHint[];
    onActivate: () => void;
    onButtonDown: (evt: { detail?: { button?: number } }) => void;
};

type GameHeaderCardProps = GameHeaderArt & {
    title: string | null;
    aside?: ReactNode;
    focus?: GameHeaderFocus;
    consoleName: string | null;
    completion: string | null;
    nonRa: boolean;
    expected: { icon: boolean; ingame: boolean };
    highestAwardKind: string | null | undefined;
    language: LanguageCode;
};

function CardStop(props: { focus: GameHeaderFocus; style: CSSProperties; children: ReactNode }) {
    const { focus } = props;
    const [focused, setFocused] = useState(false);
    return (
        <FocusTarget focusKey={focus.key} focusFallback={focus.fallback} style={{ display: "flex", width: "100%" }}>
            <Focusable
                onActivate={focus.onActivate}
                noFocusRing
                onGamepadFocus={() => setFocused(true)}
                onGamepadBlur={() => setFocused(false)}
                onButtonDown={focus.onButtonDown}
                style={{ ...props.style, ...focusReticle(focused, false) }}
            >
                {props.children}
            </Focusable>
        </FocusTarget>
    );
}

export function GameHeaderCard(props: GameHeaderCardProps) {
    const { language, iconUri, ingameUri, focus, expected } = props;
    const iconHeld = Boolean(focus) && expected.icon;
    const rowHeld = iconHeld || (Boolean(focus) && expected.ingame);
    const aside = focus ? undefined : props.aside;
    const standing = props.nonRa ? t(language, "Non-RA")
        : props.completion ? t(language, "Completion: {{value}}", { value: props.completion }) : "";
    const artHeight = bannerSize(64);
    const gap = textSize(8);
    const imageStyle = {
        height: `${artHeight}px`,
        borderRadius: `${textSize(8)}px`,
        display: "block",
        flexShrink: 0
    };
    const columnStyle: CSSProperties = { width: "100%", display: "flex", flexDirection: "column", gap: `${textSize(6)}px`, alignItems: "flex-start" };
    const body = (
        <>
            {(iconUri || ingameUri || aside || rowHeld) && (
                <div
                    style={{
                        display: "flex",
                        flexDirection: "row",
                        alignItems: "center",
                        gap: `${gap}px`,
                        minWidth: 0,
                        minHeight: rowHeld ? `${artHeight}px` : undefined,
                        ...(aside ? { alignSelf: "stretch" } : null)
                    }}
                >
                    {iconUri && (
                        <FadeImage
                            src={iconUri}
                            fadeOnLoad={props.iconCold}
                            style={{ ...imageStyle, width: `${artHeight}px`, objectFit: "cover" }}
                        />
                    )}
                    {!iconUri && iconHeld && <div style={{ ...imageStyle, width: `${artHeight}px` }} />}
                    {(iconUri || iconHeld) && ingameUri && (
                        <div style={{ width: "1px", alignSelf: "stretch", background: "rgba(255,255,255,0.18)", flexShrink: 0 }} />
                    )}
                    {ingameUri && (
                        <FadeImage
                            src={ingameUri}
                            fadeOnLoad={props.ingameCold}
                            style={{ ...imageStyle, width: "auto", objectFit: "contain" }}
                        />
                    )}
                    {aside}
                </div>
            )}
            <div
                style={{
                    fontSize: `${headerSize(18)}px`,
                    fontWeight: 700,
                    lineHeight: 1.2,
                    textAlign: "left",
                    wordBreak: "break-word"
                }}
            >
                {props.title ?? t(language, "No game found")}
            </div>
            <AwardStatusBadge language={language} kind={props.highestAwardKind} />
            <div style={{ ...bodyTextStyle(), textAlign: "left" }}>
                {props.consoleName ? consoleInlineName(props.consoleName) : ""}
                {props.consoleName && standing ? " • " : ""}
                {standing}
                {!props.consoleName && !standing ? "\u00a0" : ""}
            </div>
            {focus && <ButtonHints style={getCurrentControllerGlyphStyle()} hints={focus.hints} />}
        </>
    );
    if (focus) {
        return <CardStop focus={focus} style={columnStyle}>{body}</CardStop>;
    }
    return <div style={columnStyle}>{body}</div>;
}
