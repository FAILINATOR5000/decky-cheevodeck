import { useEffect, useState } from "react";

import { dolphinGameMappings, setDolphinGameMapping } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { DolphinGameMappings, DolphinGameMappingSlot } from "../../types";
import { logError } from "../../utils/errors";
import { modalSize } from "../../utils/scale";
import { modalBodyStyle, warnAmber } from "../../utils/style";
import { MappingCardBody } from "../mapping/MappingCardBody";
import { showMappingPicker } from "../mapping/MappingPickerModal";
import { FocusableItem } from "../ui/FocusableItem";

const SLOTS: { slot: DolphinGameMappingSlot; label: string; help: string }[] = [
    { slot: "play", label: "Play Mapping", help: "Used for Play, Couch Play and Link Play." },
    { slot: "stream", label: "Stream Play Mapping", help: "Used when you host Stream Play." }
];

export function DolphinMappingsBody(props: { language: LanguageCode; gameId: number; slot?: DolphinGameMappingSlot }) {
    const { language, gameId } = props;
    const slots = props.slot ? SLOTS.filter((each) => each.slot === props.slot) : SLOTS;
    const [info, setInfo] = useState<DolphinGameMappings | null>(null);

    useEffect(() => {
        dolphinGameMappings(gameId)
            .then((next) => {
                if (next.ok) {
                    setInfo(next);
                }
            })
            .catch((e) => logError("dolphin mappings: couldn't read this game's mappings", e));
    }, [gameId]);

    const mappings = info?.mappings ?? [];

    function choose(slot: DolphinGameMappingSlot, mappingId: string) {
        setDolphinGameMapping(gameId, slot, mappingId)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => was && { ...was, play: saved.play ?? "", stream: saved.stream ?? "" });
                }
            })
            .catch((e) => logError("dolphin mappings: couldn't save the game's mapping", e));
    }

    function openPicker(slot: DolphinGameMappingSlot, label: string) {
        showMappingPicker({
            language,
            title: t(language, label),
            mappings: slot === "stream" ? mappings.filter((mapping) => mapping.players.length > 1) : mappings,
            chosen: info?.[slot] ?? "",
            onPick: (mappingId) => choose(slot, mappingId)
        });
    }

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
            {info?.automap && (
                <div style={{ ...modalBodyStyle(), color: warnAmber, opacity: 1 }}>
                    {t(language, "EmuDeck's AutoMap sets this game's controls when it launches, so these mappings aren't used. Turn off AutoMap for Dolphin in EmuDeck to use them.")}
                </div>
            )}
            {slots.map(({ slot, label, help }) => {
                const chosen = mappings.find((mapping) => mapping.id === info?.[slot]);
                return (
                    <div key={slot} style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px" }}>
                        <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700 }}>{t(language, label)}</div>
                        <div style={modalBodyStyle()}>{t(language, help)}</div>
                        <FocusableItem
                            focusKey={`dolphinmappings:slot:${slot}`}
                            outerStyle={{ width: "100%", minWidth: 0 }}
                            disabled={!info}
                            onClick={() => openPicker(slot, label)}
                            bottomSeparator="none"
                        >
                            {chosen
                                ? <MappingCardBody mapping={chosen} language={language} modal />
                                : <span style={{ width: "100%", textAlign: "left", fontWeight: 700 }}>{t(language, "None")}</span>}
                        </FocusableItem>
                    </div>
                );
            })}
            {info && mappings.length === 0 && (
                <div style={modalBodyStyle()}>
                    {t(language, "No mappings for this console yet. Make one in the Dolphin Mapper.")}
                </div>
            )}
        </div>
    );
}
