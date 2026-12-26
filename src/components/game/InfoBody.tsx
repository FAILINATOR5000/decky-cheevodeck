import { Focusable } from "@decky/ui";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { clearGamePicture, getOwnGameInfo, regroupDiscs, saveOwnGameInfo, setGamePicture } from "../../api";
import { useEsDeInfo } from "../../hooks/useEsDeInfo";
import { t, type LanguageCode } from "../../locales";
import type { OwnGameInfo, OwnInfoField, PictureSlot, PictureSource } from "../../types";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { logError } from "../../utils/errors";
import { formatReleaseDate } from "../../utils/format";
import { playOkSound } from "../../utils/navSound";
import { modalBodyStyle } from "../../utils/style";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { ConfirmRow } from "../ui/ConfirmRow";
import { ErrorText } from "../ui/ErrorText";
import { FocusableItem } from "../ui/FocusableItem";
import { showGameInfoEdit } from "./GameInfoEditModal";
import { PictureBox } from "./PictureBox";
import { choosePicture } from "./PictureSourceModal";

const NAV_ENTER_FIRST = 0;

type InfoItem = OwnInfoField | PictureSlot;

const PICTURES: { slot: PictureSlot; label: string }[] = [
    { slot: "icon", label: "Icon" },
    { slot: "ingame", label: "Gameplay/Action" },
    { slot: "boxart", label: "Box Art" }
];

const DETAILS: { field: OwnInfoField; label: string }[] = [
    { field: "developer", label: "Developer" },
    { field: "publisher", label: "Publisher" },
    { field: "genre", label: "Genre" },
    { field: "released", label: "Released" },
    { field: "players", label: "Players" }
];

const SUMMARY_LINES: CSSProperties = {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 4,
    overflow: "hidden",
    overflowWrap: "anywhere"
};

const PICTURE_ERRORS: Record<string, string> = {
    network: "Couldn't reach the server. Check your internet connection and try again.",
    animated: "Only still images are currently supported."
};

type InfoBodyProps = {
    language: LanguageCode;
    gameId: number;
    title: string;
    initial?: OwnGameInfo;
    onLoaded: (info: OwnGameInfo) => void;
};

export function InfoBody(props: InfoBodyProps) {
    const { language, gameId, title, onLoaded } = props;
    const [info, setInfo] = useState<OwnGameInfo | null>(props.initial ?? null);
    const [failed, setFailed] = useState("");
    const [at, setAt] = useState<InfoItem | null>(null);
    const [making, setMaking] = useState<PictureSlot | null>(null);
    const { info: esDe } = useEsDeInfo(gameId, true);
    const changesRef = useRef(0);

    useEffect(() => {
        const changes = changesRef.current;
        getOwnGameInfo(gameId)
            .then((found) => {
                if (found.ok && changes === changesRef.current) {
                    setInfo(found);
                }
            })
            .catch((e) => logError("game info: couldn't read this game's own name and details", e));
    }, [gameId]);

    useEffect(() => {
        if (info) {
            onLoaded(info);
        }
    }, [info]);

    async function change(what: string, ask: () => Promise<OwnGameInfo>): Promise<{ ok: boolean; error?: string }> {
        changesRef.current += 1;
        setFailed("");
        try {
            const changed = await ask();
            if (changed.ok) {
                setInfo(changed);
            }
            return changed;
        }
        catch (e) {
            logError(`game info: couldn't change the ${what}`, e);
            return { ok: false };
        }
    }

    async function save(field: OwnInfoField, text: string) {
        const saved = await change(field, () => saveOwnGameInfo(gameId, field, text));
        return saved.ok;
    }

    async function setPicture(slot: PictureSlot, source: PictureSource, value: string) {
        setMaking(slot);
        const kept = await change(slot, () => setGamePicture(gameId, slot, source, value));
        setMaking(null);
        if (!kept.ok) {
            setFailed(PICTURE_ERRORS[kept.error ?? ""] ?? "Couldn't use that image.");
        }
    }

    async function clear(item: InfoItem) {
        const slot = PICTURES.find((each) => each.slot === item)?.slot;
        const cleared = await change(item, () => (
            slot ? clearGamePicture(gameId, slot) : saveOwnGameInfo(gameId, item as OwnInfoField, "")
        ));
        if (!cleared.ok) {
            setFailed("Couldn't save");
        }
    }

    async function regroup() {
        const marked = await change("discs", () => regroupDiscs(gameId));
        if (!marked.ok) {
            setFailed("Couldn't save");
        }
    }

    function shown(field: OwnInfoField): string {
        if (!info) {
            return "";
        }
        if (field === "title") {
            return info.title || title;
        }
        const typed = info.typed[field];
        if (typed || !esDe) {
            return typed ?? "";
        }
        return field === "released" ? formatReleaseDate(esDe.released, esDe.releasedAtGranularity) : esDe[field];
    }

    function leave(item: InfoItem) {
        setAt((was) => (was === item ? null : was));
    }

    function row(field: OwnInfoField, label: string, children?: ReactNode) {
        const text = shown(field);
        return (
            <FocusableItem
                key={field}
                focusKey={`pgs:info:${field}`}
                focusFallback={["pgs:tab:info"]}
                onClick={() => showGameInfoEdit({
                    language,
                    label: t(language, label),
                    initial: text,
                    multiline: field === "summary",
                    onSave: (next) => save(field, next)
                })}
                onGamepadFocus={() => setAt(field)}
                onGamepadBlur={() => leave(field)}
                disabled={!info}
                bottomSeparator="none"
            >
                {children ?? (
                    <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                        <span style={{ flexShrink: 0, fontWeight: 700 }}>{t(language, label)}</span>
                        <span style={{ flex: 1, minWidth: 0, textAlign: "right", overflowWrap: "anywhere" }}>{text}</span>
                    </div>
                )}
            </FocusableItem>
        );
    }

    const summary = shown("summary");
    const held: Partial<Record<InfoItem, string | null>> = { ...info?.typed, ...(making ? null : info?.pictures) };
    const clearable = at !== null && held[at] ? at : null;
    const onPicture = PICTURES.some(({ slot }) => slot === at);
    const hints: ButtonHint[] = [{ button: "a", label: t(language, onPicture ? "Choose" : "Edit") }];
    if (clearable) {
        hints.push({ button: "y", label: t(language, "Clear") });
    }

    return (
        <Focusable
            flow-children="column"
            onOptionsButton={clearable ? () => {
                playOkSound();
                void clear(clearable);
            } : undefined}
            style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}
        >
            {row("title", "Name")}
            <Focusable
                flow-children="row"
                resetNavOnEntry
                navEntryPreferPosition={NAV_ENTER_FIRST}
                style={{ display: "flex", gap: "14px", padding: "6px" }}
            >
                {PICTURES.map(({ slot, label }) => (
                    <PictureBox
                        key={slot}
                        language={language}
                        gameId={gameId}
                        slot={slot}
                        label={t(language, label)}
                        token={info?.pictures[slot] ?? null}
                        loading={making === slot}
                        disabled={!info}
                        onChoose={info && !making ? () => choosePicture({
                            language,
                            slot,
                            title: shown("title"),
                            held: Boolean(info.pictures[slot]),
                            onPicked: (source, value) => void setPicture(slot, source, value),
                            onClear: () => void clear(slot)
                        }) : undefined}
                        onEnter={() => setAt(slot)}
                        onLeave={() => leave(slot)}
                    />
                ))}
            </Focusable>
            <div style={{ visibility: at && info ? "visible" : "hidden" }}>
                <ButtonHints style={getCurrentControllerGlyphStyle()} hints={hints} dense />
            </div>
            {failed && <ErrorText modal>{t(language, failed)}</ErrorText>}
            {row("summary", "Summary", (
                <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "4px", textAlign: "left" }}>
                    <span style={{ fontWeight: 700 }}>{t(language, "Summary")}</span>
                    {summary !== "" && <span style={{ ...modalBodyStyle(), ...SUMMARY_LINES }}>{summary}</span>}
                </div>
            ))}
            {DETAILS.map(({ field, label }) => row(field, label))}
            {info?.discs && (
                <ConfirmRow
                    focusKey="pgs:info:regroup"
                    focusFallback={["pgs:tab:info"]}
                    idleLabel={t(language, "Regroup Discs")}
                    armedLabel={t(language, "Press again to confirm")}
                    disabled={info.regrouping}
                    onConfirm={regroup}
                    bottomSeparator="none"
                    help={t(language, "help_regroup_discs")}
                    modalHelp
                />
            )}
        </Focusable>
    );
}
