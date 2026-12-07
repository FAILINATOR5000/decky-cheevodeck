import { useEffect, useState } from "react";

import { dolphinGameMappings, setDolphinGameMapping, setDolphinGamePassthrough } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { DolphinGameMappings, DolphinGameMappingSlot } from "../../types";
import { REAL_WIIMOTE } from "../../utils/dolphin";
import { logError } from "../../utils/errors";
import { modalSize } from "../../utils/scale";
import { modalBodyStyle, warnAmber } from "../../utils/style";
import { MappingCardBody } from "../mapping/MappingCardBody";
import { showMappingPicker } from "../mapping/MappingPickerModal";
import { FocusableItem } from "../ui/FocusableItem";
import { ToggleRow } from "../ui/ToggleRow";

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
    const passthroughShown = !props.slot && info?.system === "wii" && info.passthroughSupported === true;
    const passthrough = passthroughShown && info?.passthrough === true;

    function choose(slot: DolphinGameMappingSlot, mappingId: string) {
        setDolphinGameMapping(gameId, slot, mappingId)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => was && { ...was, play: saved.play ?? "", stream: saved.stream ?? "" });
                }
            })
            .catch((e) => logError("dolphin mappings: couldn't save the game's mapping", e));
    }

    function changePassthrough(next: boolean) {
        setDolphinGamePassthrough(gameId, next)
            .then((saved) => {
                if (saved.ok) {
                    setInfo((was) => was && { ...was, passthrough: saved.passthrough === true });
                }
            })
            .catch((e) => logError("dolphin mappings: couldn't save the game's Bluetooth passthrough", e));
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
            {passthroughShown && (
                <ToggleRow
                    label={t(language, "Bluetooth Passthrough")}
                    value={passthrough}
                    controlled
                    bottomSeparator="none"
                    focusKey="dolphinmappings:passthrough"
                    focusFallback={["dolphinmappings:slot:play", "dolphinmappings:slot:stream"]}
                    onChange={changePassthrough}
                    help={t(language, "help_dolphin_game_passthrough")}
                    modalHelp
                />
            )}
            {slots.map(({ slot, label, help }) => {
                const chosen = mappings.find((mapping) => mapping.id === info?.[slot]);
                const playUsesPassthrough = slot === "play" && passthrough;
                const realRemotes = slot === "play" && Boolean(chosen?.players.some((player) => player.controllerType === REAL_WIIMOTE));
                return (
                    <div key={slot} style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "6px" }}>
                        <div style={{ fontSize: `${modalSize(16)}px`, fontWeight: 700 }}>{t(language, label)}</div>
                        <div style={modalBodyStyle()}>
                            {t(language, playUsesPassthrough ? "Play uses Bluetooth Passthrough for this game. Couch Play and Link Play still use this mapping." : help)}
                        </div>
                        <FocusableItem
                            focusKey={`dolphinmappings:slot:${slot}`}
                            focusFallback={slot === "play"
                                ? ["dolphinmappings:passthrough", "dolphinmappings:slot:stream"]
                                : ["dolphinmappings:slot:play", "dolphinmappings:passthrough"]}
                            outerStyle={{ width: "100%", minWidth: 0 }}
                            disabled={!info}
                            onClick={() => openPicker(slot, label)}
                            bottomSeparator="none"
                        >
                            {chosen
                                ? <MappingCardBody mapping={chosen} language={language} modal showTag />
                                : <span style={{ width: "100%", textAlign: "left", fontWeight: 700 }}>{t(language, "None")}</span>}
                        </FocusableItem>
                        {realRemotes && (
                            <div style={modalBodyStyle()}>
                                {t(language, "Heads-up: real Wii Remotes don't work in Couch Play, because Dolphin's NetPlay doesn't support them. This mapping is fine for Play.")}
                            </div>
                        )}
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
