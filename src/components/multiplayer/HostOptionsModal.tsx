import { DialogButton, Focusable, ModalRoot, PanelSectionRow } from "@decky/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { multiplayerRoomStatus } from "../../api";
import { t, type LanguageCode } from "../../locales";
import type { MultiplayerGuestStatus, MultiplayerRoomRow } from "../../types";
import { showManagedModal } from "../../utils/modalRegistry";
import { playOkSound } from "../../utils/navSound";
import { logError } from "../../utils/errors";
import { useMultiplayerRoomMarker } from "../../utils/multiplayerRoomState";
import { modalSize, textSize } from "../../utils/scale";
import { bodyTextStyle, modalBodyStyle } from "../../utils/style";
import { ButtonPrompt } from "../ui/ButtonPrompt";
import { FocusTarget } from "../ui/FocusTarget";
import { HeadingStop, focusReticle } from "../ui/HeadingStop";
import { RoomAccessLabel, roomAccess } from "./roomAccess";

const ADAPTER_LABELS: Record<string, string> = {
    team: "Multiplayer Adapter: Team Player",
    "4way": "Multiplayer Adapter: 4-Way Play",
    port1: "Multitap: Port 1",
    port2: "Multitap: Port 2"
};

type HostOptionsProps = {
    language: LanguageCode;
    room: MultiplayerRoomRow;
    status: MultiplayerGuestStatus | null;
};

type HostOptionRow = { id: string; label: ReactNode; value?: ReactNode };

function hostOptionRows(language: LanguageCode, room: MultiplayerRoomRow, status: MultiplayerGuestStatus | null) {
    const onOff = (on: boolean) => t(language, on ? "On" : "Off");
    const rows: HostOptionRow[] = [];
    const couch = room.mode === "couch";
    const shared = !couch || room.emulator === "retroarch";
    if (couch && room.core !== "rmg-standalone") {
        rows.push({ id: "hardcore", label: t(language, "Hardcore"), value: onOff(status?.hardcore ?? room.hardcore) });
    }
    if (couch && shared) {
        rows.push({ id: "share", label: t(language, "Share Controls"), value: onOff(room.share) });
    }
    if (shared) {
        rows.push({ id: "watch", label: t(language, "Watch Only"), value: onOff(room.watch) });
    }
    const adapter = ADAPTER_LABELS[status?.adapter ?? ""];
    if (couch && adapter) {
        rows.push({ id: "adapter", label: t(language, adapter) });
    }
    if (room.coreName) {
        rows.push({ id: "core", label: t(language, "Runs with: {{core}}", { core: room.coreName }) });
    }
    rows.push({ id: "voice", label: t(language, "Voice Chat"), value: onOff(room.voice) });
    rows.push({ id: "steadywifi", label: t(language, "Steady Wi-Fi"), value: onOff(Boolean(room.steadyWifi)) });
    rows.push({
        id: "access",
        label: t(language, "Who Can Join"),
        value: <RoomAccessLabel access={roomAccess(room)} language={language} />
    });
    rows.push({ id: "locked", label: t(language, "Lock Room"), value: onOff(room.locked) });
    rows.push({ id: "players", label: t(language, "Players"), value: `${room.seats.filter(Boolean).length}/${room.max}` });
    return rows;
}

function HostOptionsModal(props: HostOptionsProps & { close: () => void }) {
    const { language, close } = props;
    const marker = useMultiplayerRoomMarker();
    const [shown, setShown] = useState({ room: props.room, status: props.status });
    const closed = useRef(false);
    useEffect(() => {
        let alive = true;
        multiplayerRoomStatus()
            .then((next) => {
                if (!alive) {
                    return;
                }
                if (next.role === "guest") {
                    setShown({ room: next.room, status: next.status });
                }
                else if (next.ok && !closed.current) {
                    closed.current = true;
                    close();
                }
            })
            .catch((e) => logError("host's options: couldn't read the room", e));
        return () => {
            alive = false;
        };
    }, [marker, close]);
    const { room, status } = shown;
    const rows = hostOptionRows(language, room, status);
    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: "8px", minWidth: 0 }}>
                <HeadingStop focusKey="hostoptions:title" autoFocus tint={false} style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700 }}>
                    {t(language, "Host's Options")}
                </HeadingStop>
                <div style={{ ...modalBodyStyle(), overflowWrap: "anywhere" }}>{room.title}</div>
                <div style={{ display: "flex", flexDirection: "column", gap: "2px", marginTop: "4px" }}>
                    {rows.map((row) => (
                        <HeadingStop
                            key={row.id}
                            focusKey={`hostoptions:row:${row.id}`}
                            tint={false}
                            style={{
                                width: "100%",
                                padding: "4px 6px",
                                boxSizing: "border-box",
                                fontSize: `${modalSize(14)}px`,
                                lineHeight: 1.35
                            }}
                        >
                            <div style={{ width: "100%", display: "flex", alignItems: "center", gap: "12px" }}>
                                <span style={{ flex: 1, minWidth: 0, fontWeight: 700, overflowWrap: "anywhere" }}>{row.label}</span>
                                {row.value !== undefined && <span style={{ flexShrink: 0 }}>{row.value}</span>}
                            </div>
                        </HeadingStop>
                    ))}
                </div>
                <Focusable flow-children="row" style={{ display: "flex", marginTop: "6px" }}>
                    <FocusTarget focusKey="hostoptions:close" style={{ display: "flex", flex: 1, minWidth: 0 }}>
                        <DialogButton onClick={close} style={{ width: "100%" }}>{t(language, "Close")}</DialogButton>
                    </FocusTarget>
                </Focusable>
            </Focusable>
        </ModalRoot>
    );
}

export function HostOptionsNote(props: HostOptionsProps & { focusFallback: string[] }) {
    const { language, focusFallback, ...shown } = props;
    const [focused, setFocused] = useState(false);

    function open() {
        playOkSound();
        showManagedModal((close) => <HostOptionsModal language={language} {...shown} close={close} />);
    }

    return (
        <PanelSectionRow>
            <div style={{ width: "100%", padding: "4px 0" }}>
                <FocusTarget focusKey="multiplayer:hostoptions" focusFallback={focusFallback} style={{ display: "flex", width: "100%" }}>
                    <Focusable
                        onActivate={open}
                        noFocusRing
                        onGamepadFocus={() => setFocused(true)}
                        onGamepadBlur={() => setFocused(false)}
                        style={{ width: "100%", padding: "4px 6px", boxSizing: "border-box", ...focusReticle(focused, false) }}
                    >
                        <div style={bodyTextStyle()}>{t(language, "The host sets most of the options for this room.")}</div>
                        <div style={{ ...bodyTextStyle(), lineHeight: 1, marginTop: "6px" }}>
                            <ButtonPrompt language={language} textKey="{{button}} View Host's Options" button="a" fontSize={textSize(12)} inline />
                        </div>
                    </Focusable>
                </FocusTarget>
            </div>
        </PanelSectionRow>
    );
}
