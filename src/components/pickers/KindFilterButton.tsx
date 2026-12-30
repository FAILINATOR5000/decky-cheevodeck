import { DialogButton } from "@decky/ui";

import { t, type LanguageCode } from "../../locales";
import type { GameKindFilter } from "../../types";
import { setGameKindFilter } from "../../utils/myGames";
import { isNonRaGame } from "../../utils/raGame";
import { fieldButtonStyle } from "../../utils/style";
import { FocusTarget } from "../ui/FocusTarget";

const KIND_BUTTON_WIDTH = "100px";
const NEXT_KIND: Record<GameKindFilter, GameKindFilter> = { ra: "nonRa", nonRa: "all", all: "ra" };

function kindLabel(language: LanguageCode, kind: GameKindFilter): string {
    if (kind === "ra") {
        return "RA";
    }
    return t(language, kind === "nonRa" ? "Non-RA" : "All");
}

export function rowsOfKind<T extends { gameId: number }>(rows: T[], kind: GameKindFilter | null): T[] {
    return kind === "all" ? rows : rows.filter((row) => isNonRaGame(row.gameId) === (kind === "nonRa"));
}

export function allNonRa(rows: { gameId: number | null }[]): boolean {
    return rows.length > 0 && rows.every((row) => isNonRaGame(row.gameId));
}

export function KindFilterButton(props: { language: LanguageCode; kind: GameKindFilter; focusKey: string }) {
    const { language, kind } = props;
    return (
        <FocusTarget focusKey={props.focusKey}>
            <DialogButton
                onClick={() => setGameKindFilter(NEXT_KIND[kind])}
                style={{ ...fieldButtonStyle, minWidth: KIND_BUTTON_WIDTH }}
            >
                {kindLabel(language, kind)}
            </DialogButton>
        </FocusTarget>
    );
}
