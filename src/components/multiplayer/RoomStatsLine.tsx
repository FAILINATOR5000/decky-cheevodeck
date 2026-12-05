import { t, type LanguageCode } from "../../locales";
import type { MultiplayerRoomRow } from "../../types";
import { errorRed } from "../../utils/style";
import { RoomAccessLabel, roomAccess } from "./roomAccess";
import { roomStatusLabelKey } from "./roomStatus";

type RoomStats = Pick<MultiplayerRoomRow, "private" | "friends" | "where" | "mode" | "coreName" | "seats" | "max" | "locked"
    | "state" | "watch" | "status">;

export function RoomStatsLine(props: { row: RoomStats; language: LanguageCode }) {
    const { row, language } = props;
    const taken = row.seats.filter(Boolean).length;
    const statusKey = roomStatusLabelKey(row.status);
    return (
        <>
            <RoomAccessLabel access={roomAccess(row)} language={language} />
            {" · "}
            {t(language, row.where === "online" ? "Online" : "Local")}
            {" · "}
            {t(language, row.mode === "link" ? "Link Play" : row.mode === "stream" ? "Stream Play" : "Couch Play")}
            {row.coreName ? ` · ${row.coreName}` : ""}
            {" · "}
            {t(language, "{{taken}} of {{count}} seats", { taken, count: row.max })}
            {row.locked && <>{" · "}<span style={{ color: errorRed }}>{t(language, "mp_room_locked")}</span></>}
            {row.state === "playing" ? ` · ${t(language, "In-Game")}` : ""}
            {row.watch ? ` · ${t(language, "Watch Only")}` : ""}
            {statusKey ? ` · ${t(language, statusKey)}` : ""}
        </>
    );
}
