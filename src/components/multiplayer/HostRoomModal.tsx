import { DialogButton, Field, Focusable, ModalRoot, SliderField, TextField } from "@decky/ui";
import { useEffect, useRef, useState } from "react";

import { multiplayerFriends, multiplayerHost, multiplayerSetVisible } from "../../api";
import { overrideRecord, topEntryId } from "../../focusRecords";
import { t, type LanguageCode } from "../../locales";
import type { MultiplayerAccess, MultiplayerMode, MultiplayerWhere } from "../../types";
import { logError } from "../../utils/errors";
import {
    multiplayerChoices,
    rememberMultiplayerBroadcast,
    rememberMultiplayerHostPicks,
    rememberMultiplayerSwap,
    rememberMultiplayerVoice
} from "../../utils/multiplayerChoices";
import { changeSteadyWifi, steadyWifiChoice } from "../../utils/multiplayerRoomState";
import { screenSize } from "../../utils/multiplayerSession";
import { showManagedModal } from "../../utils/modalRegistry";
import { startReadingLine } from "../../utils/readingLine";
import { modalSize } from "../../utils/scale";
import { achievementGreen, compactButtonStyle, modalBodyStyle, warnAmber } from "../../utils/style";
import { helpDescription } from "../ui/InfoText";
import { SaveOnStart } from "../ui/SaveOnStart";
import { SnapshotHotkey } from "../ui/SnapshotHotkey";
import { ToggleRow } from "../ui/ToggleRow";
import { DialogLine, useDialogLine } from "./DialogLine";
import { confirmFriendsService } from "./FriendsServiceConfirm";
import { ROOM_ACCESS, RoomAccessLabel } from "./roomAccess";
import { ROOM_STATUSES } from "./roomStatus";

const NAME_MAX = 24;
const PASSWORD_MAX = 32;
const MIN_SEATS = 2;
const MAX_SEATS = 10;

type HostRequest = {
    mode: MultiplayerMode;
    gameId: number;
    hardcore: boolean;
    core: string;
    share: boolean;
    watch: boolean;
    checkFrames: number;
};

type HostPlace = {
    online: boolean;
    lanOnly: boolean;
    noInternet: boolean;
};

const WHERES: { code: MultiplayerWhere; labelKey: string }[] = [
    { code: "local", labelKey: "Local" },
    { code: "online", labelKey: "Online" }
];

type HostRoomModalProps = {
    language: LanguageCode;
    request: HostRequest;
    place: HostPlace;
    describe: (code: string, detail?: Record<string, string>) => string;
    close: () => void;
};

function HostRoomModal(props: HostRoomModalProps) {
    const { language, request, place, describe, close } = props;
    const picks = multiplayerChoices();
    const localOnly = place.lanOnly || place.noInternet;
    const [where, setWhere] = useState<MultiplayerWhere>(
        () => (place.online && !localOnly ? picks.where : "local")
    );
    const [name, setName] = useState(() => t(language, "Room"));
    const [seats, setSeats] = useState(picks.seats);
    const [access, setAccess] = useState<MultiplayerAccess>(picks.access);
    const [password, setPassword] = useState("");
    const [status, setStatus] = useState(picks.status);
    const [voice, setVoice] = useState(picks.voice);
    const [swap, setSwap] = useState(picks.swap);
    const [broadcast, setBroadcast] = useState(picks.broadcast);
    const [friendsOn, setFriendsOn] = useState(true);
    const [steadyWifi, setSteadyWifi] = useState(steadyWifiChoice);
    const [hosting, setHosting] = useState(false);
    const stopReading = useRef<() => void>(() => { });
    useEffect(() => () => stopReading.current(), []);
    const { line, setLine, fail } = useDialogLine(language, { tone: "hint", text: "" });
    const [entryId] = useState(topEntryId);
    const nameRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const input = nameRef.current?.querySelector("input");
        input?.focus();
        input?.select();
    }, []);

    useEffect(() => {
        multiplayerFriends()
            .then((state) => setFriendsOn(state.on !== false))
            .catch((e) => logError("multiplayerFriends", e));
    }, []);

    const broadcastShown = place.online && where === "online" && access !== "private";

    function changeBroadcast(next: boolean) {
        if (next && !friendsOn) {
            confirmFriendsService(language, () => {
                setFriendsOn(true);
                setBroadcast(true);
            });
            return;
        }
        setBroadcast(next);
    }

    async function host() {
        if (hosting) {
            return;
        }
        if (access === "private" && !password) {
            fail("Couldn't Host the Room", t(language, "A Private room needs a password."));
            return;
        }
        setHosting(true);
        setLine({ tone: "busy", text: t(language, "Hosting...") });
        rememberMultiplayerHostPicks(status, place.online && !localOnly ? where : picks.where, access, seats);
        rememberMultiplayerVoice(voice);
        rememberMultiplayerSwap(swap);
        rememberMultiplayerBroadcast(broadcast);
        stopReading.current = request.mode === "couch"
            ? startReadingLine(language, (text) => setLine({ tone: "busy", text }))
            : () => { };
        try {
            await multiplayerSetVisible(true, true);
            const hosted = await multiplayerHost(request.mode, request.gameId, request.hardcore, request.core,
                request.share, name.trim(), seats, access === "private" ? password : "", status, where, request.watch,
                access === "friends", voice, screenSize(), request.checkFrames, steadyWifi,
                request.mode === "stream" && swap, broadcastShown && broadcast);
            stopReading.current();
            if (hosted.ok) {
                overrideRecord(entryId, { focusKey: "multiplayer:host" });
                close();
                return;
            }
            fail("Couldn't Host the Room", describe(hosted.gate ?? hosted.error ?? "unavailable", hosted.detail));
        }
        catch (e) {
            stopReading.current();
            logError("multiplayerHost", e);
            fail("Couldn't Host the Room", describe("unavailable"));
        }
        setHosting(false);
    }

    return (
        <ModalRoot onCancel={close} onEscKeypress={close}>
            <SnapshotHotkey language={language} />
            <SaveOnStart canSave={!hosting} label={t(language, "Host")} onSave={() => void host()}>
                <div style={{ fontSize: `${modalSize(20)}px`, fontWeight: 700, marginBottom: "12px" }}>
                    {t(language, "Host a Room")}
                </div>
                <div ref={nameRef} data-focus-key="multiplayer:hostroom:name">
                    <TextField
                        label={t(language, "Room name")}
                        value={name}
                        disabled={hosting}
                        onChange={(e: any) => setName(String(e?.target?.value ?? "").slice(0, NAME_MAX))}
                    />
                </div>
                <div data-focus-key="multiplayer:hostroom:players">
                    <SliderField
                        label={t(language, "Players")}
                        value={seats}
                        min={MIN_SEATS}
                        max={MAX_SEATS}
                        step={1}
                        showValue
                        bottomSeparator="standard"
                        disabled={hosting}
                        onChange={setSeats}
                    />
                </div>
                <div style={{ ...modalBodyStyle(15), fontWeight: 600, opacity: 1, margin: "10px 0 6px 0" }}>
                    {t(language, "Who Can Join")}
                </div>
                <Focusable
                    flow-children="row"
                    style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
                >
                    {ROOM_ACCESS.map((entry) => (
                        <div
                            key={entry.code}
                            data-focus-key={`multiplayer:hostroom:access:${entry.code}`}
                            style={entry.code === access ? { outline: `2px solid ${achievementGreen}`, borderRadius: "4px" } : undefined}
                        >
                            <DialogButton
                                onClick={() => {
                                    setAccess(entry.code);
                                    setLine({ tone: "hint", text: "" });
                                }}
                                disabled={hosting}
                                style={compactButtonStyle}
                            >
                                <RoomAccessLabel access={entry.code} language={language} />
                            </DialogButton>
                        </div>
                    ))}
                </Focusable>
                <div style={{ ...modalBodyStyle(), marginTop: "6px" }}>
                    {t(language, "help_multiplayer_access")}
                </div>
                {access === "private" && (
                    <Field
                        childrenLayout="below"
                        bottomSeparator="standard"
                        description={helpDescription(t(language, "help_multiplayer_password"), true)}
                    >
                        <div data-focus-key="multiplayer:hostroom:password">
                            <TextField
                                label={t(language, "Password")}
                                value={password}
                                type="password"
                                bIsPassword
                                disabled={hosting}
                                onChange={(e: any) => {
                                    setPassword(String(e?.target?.value ?? "").slice(0, PASSWORD_MAX));
                                    setLine({ tone: "hint", text: "" });
                                }}
                            />
                        </div>
                    </Field>
                )}
                <div style={{ ...modalBodyStyle(15), fontWeight: 600, opacity: 1, margin: "10px 0 6px 0" }}>
                    {t(language, "Room status")}
                </div>
                <Focusable
                    flow-children="grid"
                    style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "8px", alignItems: "center" }}
                >
                    {ROOM_STATUSES.map((entry) => (
                        <div
                            key={entry.labelKey}
                            data-focus-key={`multiplayer:hostroom:status:${entry.code || "none"}`}
                            style={entry.code === status ? { outline: `2px solid ${achievementGreen}`, borderRadius: "4px" } : undefined}
                        >
                            <DialogButton
                                onClick={() => setStatus(entry.code)}
                                disabled={hosting}
                                style={compactButtonStyle}
                            >
                                {t(language, entry.labelKey)}
                            </DialogButton>
                        </div>
                    ))}
                </Focusable>
                {place.online && (
                    <>
                        <div style={{ ...modalBodyStyle(15), fontWeight: 600, opacity: 1, margin: "12px 0 6px 0" }}>
                            {t(language, "Where")}
                        </div>
                        <Focusable
                            flow-children="row"
                            style={{ display: "flex", flexDirection: "row", gap: "8px", alignItems: "center" }}
                        >
                            {WHERES.map((entry) => (
                                <div
                                    key={entry.code}
                                    data-focus-key={`multiplayer:hostroom:where:${entry.code}`}
                                    style={entry.code === where ? { outline: `2px solid ${achievementGreen}`, borderRadius: "4px" } : undefined}
                                >
                                    <DialogButton
                                        onClick={() => setWhere(entry.code)}
                                        disabled={hosting || (entry.code === "online" && localOnly)}
                                        style={compactButtonStyle}
                                    >
                                        {t(language, entry.labelKey)}
                                    </DialogButton>
                                </div>
                            ))}
                        </Focusable>
                        <div style={{ ...modalBodyStyle(), marginTop: "6px", color: localOnly ? warnAmber : undefined, opacity: localOnly ? 1 : undefined }}>
                            {place.lanOnly
                                ? t(language, "This game links over LAN, so it plays Local only.")
                                : place.noInternet
                                    ? t(language, "No internet here, so it plays Local only.")
                                    : t(language, "help_multiplayer_where")}
                        </div>
                    </>
                )}
                <div style={{ marginTop: "12px" }}>
                    <ToggleRow
                        label={t(language, "Voice Chat")}
                        value={voice}
                        onChange={setVoice}
                        disabled={hosting}
                        bottomSeparator="none"
                        modalHelp
                        help={t(language, "Everyone starts with their mic muted.")}
                        focusKey="multiplayer:hostroom:voice"
                    />
                    <ToggleRow
                        label={t(language, "Steady Wi-Fi")}
                        value={steadyWifi}
                        onChange={(next) => {
                            setSteadyWifi(next);
                            void changeSteadyWifi(next);
                        }}
                        disabled={hosting}
                        bottomSeparator="none"
                        modalHelp
                        help={t(language, "For everyone in the room who's on Wi-Fi: stops scanning for networks and power saving during a round, so the game doesn't stutter. Wired players aren't touched, and everything goes back afterwards.")}
                        focusKey="multiplayer:hostroom:steadywifi"
                    />
                    {request.mode === "stream" && (
                        <ToggleRow
                            label={t(language, "Enable swapping your controls with a guest")}
                            value={swap}
                            onChange={setSwap}
                            disabled={hosting}
                            bottomSeparator="none"
                            modalHelp
                            help={t(language, "Allows you to select a guest from the table and swap your controls mid-game, giving them control of your character in a one player game or swapping characters in multiplayer games.")}
                            focusKey="multiplayer:hostroom:swap"
                        />
                    )}
                    {broadcastShown && (
                        <ToggleRow
                            label={t(language, "Activity Broadcast")}
                            value={broadcast}
                            onChange={changeBroadcast}
                            controlled
                            disabled={hosting}
                            bottomSeparator="none"
                            modalHelp
                            help={t(language, "Notifies subscribers when the room opens and each time you switch games.")}
                            focusKey="multiplayer:hostroom:broadcast"
                        />
                    )}
                </div>
                <Focusable
                    style={{ display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "16px" }}
                    flow-children="row"
                >
                    <DialogLine {...line} beside />
                    <div data-focus-key="multiplayer:hostroom:host">
                        <DialogButton onClick={() => void host()} disabled={hosting}>
                            {t(language, "Host")}
                        </DialogButton>
                    </div>
                    <div data-focus-key="multiplayer:hostroom:cancel">
                        <DialogButton onClick={close}>
                            {t(language, "Cancel")}
                        </DialogButton>
                    </div>
                </Focusable>
            </SaveOnStart>
        </ModalRoot>
    );
}

export function openHostRoom(
    language: LanguageCode,
    request: HostRequest,
    place: HostPlace,
    describe: (code: string, detail?: Record<string, string>) => string
) {
    showManagedModal((close) => (
        <HostRoomModal language={language} request={request} place={place} describe={describe} close={close} />
    ));
}
