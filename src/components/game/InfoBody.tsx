import { Focusable } from "@decky/ui";
import { useEffect, useRef, useState } from "react";

import { getOwnGameInfo, saveOwnGameInfo } from "../../api";
import { useEsDeInfo } from "../../hooks/useEsDeInfo";
import { t, type LanguageCode } from "../../locales";
import type { OwnGameInfo, OwnInfoField } from "../../types";
import { getCurrentControllerGlyphStyle } from "../../utils/controllerGlyphs";
import { logError } from "../../utils/errors";
import { formatReleaseDate } from "../../utils/format";
import { playOkSound } from "../../utils/navSound";
import { ButtonHints, type ButtonHint } from "../ui/ButtonHints";
import { ErrorText } from "../ui/ErrorText";
import { FocusableItem } from "../ui/FocusableItem";
import { showGameInfoEdit } from "./GameInfoEditModal";

const DETAILS: { field: OwnInfoField; label: string }[] = [
    { field: "developer", label: "Developer" },
    { field: "publisher", label: "Publisher" },
    { field: "genre", label: "Genre" },
    { field: "released", label: "Released" },
    { field: "players", label: "Players" }
];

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
    const [at, setAt] = useState<OwnInfoField | null>(null);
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

    async function change(what: string, ask: () => Promise<OwnGameInfo>): Promise<{ ok: boolean }> {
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

    async function clear(field: OwnInfoField) {
        playOkSound();
        const cleared = await save(field, "");
        if (!cleared) {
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

    function leave(item: OwnInfoField) {
        setAt((was) => (was === item ? null : was));
    }

    function row(field: OwnInfoField, label: string) {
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
                    onSave: (next) => save(field, next)
                })}
                onGamepadFocus={() => setAt(field)}
                onGamepadBlur={() => leave(field)}
                disabled={!info}
                bottomSeparator="none"
            >
                <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                    <span style={{ flexShrink: 0, fontWeight: 700 }}>{t(language, label)}</span>
                    <span style={{ flex: 1, minWidth: 0, textAlign: "right", overflowWrap: "anywhere" }}>{text}</span>
                </div>
            </FocusableItem>
        );
    }

    const clearable = at !== null && info?.typed[at] ? at : null;
    const hints: ButtonHint[] = [{ button: "a", label: t(language, "Edit") }];
    if (clearable) {
        hints.push({ button: "y", label: t(language, "Clear") });
    }

    return (
        <Focusable
            flow-children="column"
            onOptionsButton={clearable ? () => void clear(clearable) : undefined}
            style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}
        >
            {row("title", "Name")}
            <div style={{ visibility: at && info ? "visible" : "hidden" }}>
                <ButtonHints style={getCurrentControllerGlyphStyle()} hints={hints} dense />
            </div>
            {failed && <ErrorText modal>{t(language, failed)}</ErrorText>}
            {DETAILS.map(({ field, label }) => row(field, label))}
        </Focusable>
    );
}
