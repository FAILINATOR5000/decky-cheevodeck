import { useEffect, useRef } from "react";

import { useMultiplayerRoomMarker } from "../../utils/multiplayerRoomState";

export function RoomCloser(props: { role: "none" | "host" | "guest"; close: () => void }) {
    const marker = useMultiplayerRoomMarker();
    const opened = useRef(marker);
    const game = useRef(marker.gameId);
    const { role, close } = props;
    useEffect(() => {
        const was = opened.current;
        if (!game.current) {
            game.current = marker.gameId;
        }
        const gameChanged = marker.gameId !== 0 && marker.gameId !== game.current;
        const ended = role !== "none" && marker.role === null;
        const guest = role === "guest";
        const roundStarted = guest && (marker.round > was.round || (was.state === "lobby" && marker.state !== "lobby"));
        if (gameChanged || ended || roundStarted || (guest && marker.rev !== was.rev)) {
            close();
        }
    }, [marker, role, close]);
    return null;
}
