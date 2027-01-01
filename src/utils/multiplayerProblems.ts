import { t, type LanguageCode } from "../locales";
import { logError } from "./errors";
import { knownStreamSize } from "./streamPlay";

export const ROOM_ENDED = ["dropped", "timed_out", "closed", "network_changed"];

const PROBLEM_TEXT: Record<string, string> = {
    not_game_mode: "Only works in Game Mode",
    no_account: "Sign in to RetroAchievements first",
    cap_reached: "Leave this page and come back to look again",
    no_scan: "Run Cheevo Check first",
    not_in_results: "This game isn't in your Cheevo Check results",
    no_shortcut: "This game has no non-Steam shortcut of its own",
    no_emulator_shortcut: "Add this game, or {{emulator}} itself, to Steam as a non-Steam game.",
    emulator_missing: "{{emulator}} isn't installed anymore, but its non-Steam shortcut is still there. Put {{emulator}} back where the shortcut points, or remove the shortcut.",
    retroarch_first_run: "Open RetroArch once so it can set itself up, then press Fix It again.",
    no_play_core: "None of the installed RetroArch cores can run this game",
    rom_missing: "This game's file isn't where Cheevo Check last saw it. Run Cheevo Check again.",
    unsupported_emulator: "This emulator isn't supported",
    core_cant_couch: "{{core}} can't do Couch Play. Works with: {{works}}",
    no_couch_core: "No installed core for this system can do Couch Play",
    couch_core_missing: "Couch Play runs {{core}} for this game, and it isn't installed",
    link_needs_gambatte: "Link Play needs Gambatte",
    link_needs_ppsspp: "Link Play needs PPSSPP",
    link_needs_gpsp: "Link Play needs gpSP. Install it in RetroArch (Main Menu → Online Updater → Core Downloader).",
    gpsp_too_old: "Link Play needs a newer gpSP. Update it in RetroArch (Online Updater → Update Installed Cores).",
    link_gba_cant_link: "gpSP can't link this game",
    link_no_game_code: "CheevoDeck can't read this game's code",
    link_needs_melondsds: "Link Play needs melonDS DS. Install it in RetroArch (Main Menu → Online Updater → Core Downloader).",
    melondsds_too_old: "Link Play needs melonDS DS 1.2.0 or newer",
    melondsds_dsi_mode: "Link Play needs DS mode in melonDS DS",
    melonds_standalone: "melonDS standalone has no RetroAchievements. A RetroArch shortcut with melonDS DS can link.",
    link_needs_dolphin: "Link Play needs Dolphin",
    link_needs_azahar_appimage: "3DS Link Play needs Azahar's AppImage. Its saves are separate from the Flatpak's.",
    azahar_first_start: "Play a 3DS game once first, so Azahar can set itself up.",
    azahar_portable: "Azahar runs in portable mode here, which can't do Link Play.",
    eden_portable: "Eden runs in portable mode here, which can't do Link Play.",
    link_gc_no_lan: "Link Play works with Mario Kart: Double Dash!!, Kirby Air Ride and 1080° Avalanche",
    dolphin_game_setting: "A Dolphin game setting for this game sets the network adapter",
    region_differs: "Your copy is from a different region than the host's",
    dolphin_flatpak_needed: "GameCube and Wii games need Dolphin's Flatpak installed for Cheevo Check",
    link_system: "Link Play works with Game Boy, Game Boy Color, Game Boy Advance, DS, 3DS, Switch, PSP, GameCube and Xbox games",
    ds_no_couch: "DS games can't do Couch Play. Use Link Play.",
    psp_no_couch: "PSP games can't do Couch Play. Use Link Play.",
    n3ds_no_couch: "3DS games can't do Couch Play. Use Link Play or Stream Play.",
    switch_no_couch: "Switch games can't do Couch Play. Use Link Play or Stream Play.",
    xbox_no_couch: "Xbox games can't do Couch Play. Use Link Play or Stream Play.",
    eden_no_keys: "Eden needs your Switch's keys to run games. Open Eden once to add them.",
    eden_needs_nightly: "Link Play needs Eden's Nightly AppImage.",
    eden_old_nightly: "This Eden Nightly is too old. It needs a build from November 2026 or later.",
    eden_compressed: "This dump is compressed, and only Eden's Nightly AppImage runs those.",
    xemu_no_drive: "xemu needs an Xbox hard drive image to run games, and it doesn't have one yet.",
    xemu_drive_gone: "xemu's hard drive image isn't at {{path}}. If it's on an SD card or another drive, connect that first. All your Xbox saves are in it.",
    xemu_drive_busy: "xemu's hard drive image is still in use. Close xemu, or wait until your save is restored, then try again.",
    xemu_no_files: "xemu needs an Xbox boot ROM and BIOS to run games. Put them at {{path}} and {{bios}}.",
    xemu_no_bootrom: "xemu needs an Xbox boot ROM to run games. Put it at {{path}}.",
    xemu_bad_bootrom: "The Xbox boot ROM at {{path}} is a bad copy. Replace it with a good one.",
    xemu_no_bios: "xemu needs an Xbox BIOS to run games. Put it at {{path}}.",
    duckstation_no_multiplayer: "DuckStation can't do Couch Play. A RetroArch shortcut with Beetle PSX HW can.",
    pcsx2_no_multiplayer: "PCSX2 has no Link Play or Couch Play",
    override: "A RetroArch override for this game sets {{key}}",
    remap: "A RetroArch remap for this game sets the controller type",
    flatpak_permission: "The emulator can't read CheevoDeck's session files",
    saves_by_core: "Your RetroArch saves are sorted by core, so {{core}} can't see your save. Use {{shortcutCore}}.",
    other_game: "Close the running game first",
    couch_real_wiimote: "Couch Play can't use real Wii Remotes. Choose a Play Mapping with emulated controllers for this game.",
    rom_mismatch: "Your copy is a different version of the game from the host's. Couch Play needs the same version.",
    host_unchecked: "The host couldn't check its game file",
    host_setup: "The host is still setting up this game. You can Ready once they're done.",
    host_never: "This game won't work for the host. They can pick another game with Change Game.",
    room_switching: "The room is moving to the chosen game.",
    needs_dolphin: "Dolphin's Flatpak isn't installed. Cheevo Check needs it to read GameCube and Wii files, even when you play with Dolphin's AppImage.",
    crc_mismatch: "Your copy matches the host's game but not their exact file. Couch Play on NES needs the exact same file.",
    link_gb_both: "Link Play needs a Game Boy game on both",
    link_needs_gambatte_both: "Link Play needs Gambatte on both devices",
    different_game: "The host is playing a different game",
    host_core_missing: "The host uses {{core}}, which isn't installed here. Install it in RetroArch (Main Menu → Online Updater → Core Downloader).",
    match_host_core: "The host uses {{core}}. Switch to it to join.",
    no_guests: "Waiting for players",
    nobody_ready: "Waiting for someone to ready up",
    not_lobby: "In-Game",
    room_gone: "The room no longer exists.",
    no_room: "The room no longer exists.",
    bad_code: "Wrong password",
    friends_only: "This room is for the host's friends only.",
    friends_off: "Turn on Play Together Friends to host a Friend Only room.",
    locked_out: "Too many wrong passwords. Try again in a minute.",
    full: "That room is full",
    room_locked: "The host locked this room.",
    chat_refused: "Couldn't send that message",
    no_dolphin_emulator_shortcut: "Add Dolphin itself to Steam ROM Manager",
    dolphin_version_mismatch: "The host uses Dolphin {{version}}. Every device needs the same Dolphin version.",
    no_rmg_shortcut: "N64 Couch Play needs RMG itself in Steam. Add it with Steam ROM Manager.",
    rmg_version_mismatch: "The host uses RMG {{version}}. Every device needs the same RMG version.",
    rmg_server: "Couldn't start the N64 netplay server on this device",
    azahar_room: "Azahar's room didn't start on the host.",
    eden_room: "Eden's room didn't start on the host.",
    xemu_link: "Link Play didn't start on this device. Try again. If it keeps happening, restart your device.",
    ppsspp_version_mismatch: "The host uses PPSSPP {{version}}. Every device needs the same PPSSPP version.",
    not_found: "No room found at that address",
    bad_address: "Not a valid address",
    host_gone: "Lost the host",
    dropped: "The host dropped you from the room",
    timed_out: "Your seat was freed while this device was away",
    closed: "The host closed the room",
    network_changed: "Your network changed. Host again.",
    args_dropped: "This shortcut didn't pass CheevoDeck's settings to the emulator",
    launch_failed: "The game didn't start. Try again. If it keeps happening, start it once from your library to check it runs.",
    shortcut_unread: "Steam didn't share this game's shortcut settings in time. Try again.",
    shortcut_unset: "Steam didn't accept CheevoDeck's settings for this game's shortcut. Try again.",
    shortcut_gone: "Steam can't find this game's shortcut anymore. Run Steam ROM Manager again.",
    host_start_failed: "The host's game didn't start. Ready up to try again.",
    seat_not_taken: "The host's game didn't let you in. Try again.",
    seated: "Close the game to change it",
    unavailable: "Couldn't open a room on this network",
    lobby_unreachable: "Couldn't reach the online lobby",
    update_required: "Update CheevoDeck to use Play Together.",
    guest_needs_update: "{{name}} needs to update CheevoDeck to play this game.",
    no_lobby: "Set a lobby server in Options first",
    lan_only: "This game links over LAN, so it plays Local only.",
    invite_expired: "That invite expired",
    stream_not_set_up: "Stream Play needs Sunshine and Moonlight. Press Set Up Streaming below to install them (about {{size}}).",
    stream_host_needs_amd: "Hosting Stream Play needs an AMD graphics chip, and this device doesn't have one. You can still join Stream Play rooms, and Couch Play and Link Play aren't affected.",
    sunshine_running: "Sunshine is already running on this device. Close it before hosting a Stream Play room.",
    sunshine_running_guest: "Sunshine is already running on this device. Close it before joining a Stream Play room.",
    stream_needs_update: "Streaming needs a CheevoDeck update.",
    sunshine_failed: "Streaming didn't start on this device. Try again. If it keeps happening, restart your device.",
    host_too_slow: "The host's internet connection is too slow to handle another connection.",
    stream_busy: "The streaming server is busy right now. Try again in a few minutes.",
    stream_unreachable: "Couldn't connect to the host's stream. Try Join & Play again.",
    busy: "A game or another room is still going. Finish it first, then try again.",
    not_ready: "The room isn't ready for that yet. Try again in a moment.",
    no_game: "This game isn't in your Cheevo Check results",
    not_visible: "Leave this page and come back to look again",
    needs_code: "This room has a password",
    tunnel_failed: "Couldn't connect to the host through the online lobby. Try again.",
    write_failed: "CheevoDeck couldn't write the files this game needs. Try again. If it keeps happening, restart your device.",
    gate: "This game can't be played this way on this device",
    failed: "Something went wrong. Try again."
};

const WARNING_TEXT: Record<string, string> = {
    core_override: "Using {{core}} for this session. Your shortcut stays on {{shortcutCore}}.",
    core_swap_couch: "Using {{core}} for this session, as it works better for Couch Play. Your shortcut stays on {{shortcutCore}}.",
    saves_by_core: "Your RetroArch saves are sorted by core, so {{core}} won't see your usual save.",
    crc_mismatch: "Your ROM file differs from the host's. The game may desync.",
    version_mismatch: "Your RetroArch or core version differs from the host's.",
    revision_differs: "Your copy is a different version of the game from the host's.",
    game_differs: "Your game is different from the host's. Different games only link if they were made to, like Pokémon versions.",
    n3ds_download_play: "This game has a Download Play part. Azahar may crash when you make a room in the game.",
    duckstation_switch: "DuckStation can't do Couch Play, so core has been switched to {{core}}. Your save won't transfer; better option is Stream Play for this.",
    stream_player_two: "Player 2 in {{emulator}} isn't set to a controller, so your guests' controls won't reach the game. Set Player 2 to the second controller (SDL-1) in {{emulator}}'s controller settings.",
    eden_player_two: "Player 2 in Eden isn't set to a controller, so your guests' controls won't reach the game. Set Player 2 up in Eden's controller settings.",
    stream_multitap_unbound: "Players 3 and up in {{emulator}} can't be set up, because Player 1 isn't set to a controller (SDL-0) to copy from. Set Player 1 to the first controller in {{emulator}}'s controller settings.",
    core_build_differs: "Your {{core}} build differs from the host's. Update cores on every device (Main Menu → Online Updater → Update Installed Cores)."
};

const UNSIZED_SETUP = "Stream Play needs Sunshine and Moonlight. Press Set Up Streaming below to install them.";

export function problemText(language: LanguageCode, code: string, detail?: Record<string, string>): string {
    if (code === "stream_not_set_up") {
        const size = detail?.size && detail.size !== "?" ? detail.size : knownStreamSize();
        return size ? t(language, PROBLEM_TEXT.stream_not_set_up, { size }) : t(language, UNSIZED_SETUP);
    }
    if (code === "rom_mismatch" && detail?.versionName) {
        return t(language, "Your copy is a different version of the game from the host's. Couch Play needs the same version: {{version}}",
            { version: detail.versionName });
    }
    const text = t(language, PROBLEM_TEXT[code] ?? PROBLEM_TEXT.failed, detail);
    if (text.includes("{{")) {
        logError(`multiplayer: ${code} left a placeholder unfilled`, new Error(text));
    }
    return text;
}

const STREAM_HOST_TEXT: Record<string, string> = {
    no_scan: "Run Cheevo Check first to host",
    not_in_results: "To host, this game needs to be in your Cheevo Check results",
    rom_missing: "This game's file isn't where Cheevo Check last saw it. Run Cheevo Check again to host.",
    no_emulator_shortcut: "To host, add this game, or {{emulator}} itself, to Steam as a non-Steam game."
};

export function streamHostProblemText(language: LanguageCode, code: string, detail?: Record<string, string>): string {
    const text = STREAM_HOST_TEXT[code];
    return text ? t(language, text, detail) : problemText(language, code, detail);
}

export function gateText(language: LanguageCode, target: string, gate: string, detail?: Record<string, string>,
    guest = false): string {
    const text = target === "stream" && !guest ? streamHostProblemText(language, gate, detail) : problemText(language, gate, detail);
    if (gate === "no_shortcut" || gate === "no_emulator_shortcut") {
        return `${text}\n\n${t(language, "A shortcut only counts when it opens the same file Cheevo Check found.")}`;
    }
    return text;
}

export function warningText(language: LanguageCode, code: string, detail?: Record<string, string>): string {
    return t(language, WARNING_TEXT[code] ?? WARNING_TEXT.version_mismatch, detail);
}

const ROOM_GAME_WHY: Record<string, string> = {
    vote_wait_lobby: "Wait until everyone is back in the lobby.",
    vote_games: "Pick at least two games.",
    vote_open: "A vote is open. Cancel it first to use Random Pick.",
    vote_four: "You can pick up to four games.",
    vote_none: "The vote is over.",
    vote_over: "The vote is over.",
    vote_in_game: "Voting is closed while the game is running.",
    vote_voted: "You've already voted.",
    pick_not_vote: "This was a Random Pick, not a vote.",
    pick_landing: "Wait for the Random Pick to land.",
    c4_start_ready: "Press Start Match to begin.",
    ttt_two_players: "This match already has two players. Wait for it to finish, or press Clear to start a new one.",
    ttt_waiting: "Wait for another player to take a turn.",
    not_your_turn: "It's {{name}}'s turn.",
    square_taken: "That square is taken.",
    column_full: "That column is full.",
    rev_illegal: "You can't play there.",
    chk_illegal: "You can't play there.",
    chk_no_move: "That piece has no move.",
    chk_must_jump: "Another piece has a jump to take.",
    chk_pick: "Press A on one of your pieces to pick it up.",
    c4_full: "This match is full. Wait for it to finish, or press Clear to start a new one.",
    c4_waiting: "You've joined. Wait for {{name}} to start the match.",
    c4_join: "Press “Join Match” to play.",
    c4_need_two: "Wait for at least one more player to join.",
    match_over: "This match is over. Press Clear to play again.",
    unavailable: "Couldn't reach the host. Try again.",
    host_gone: "Couldn't reach the host. Try again."
};

export function roomGameWhy(language: LanguageCode, code: string, vars?: Record<string, string>): string {
    const text = ROOM_GAME_WHY[code];
    return text ? t(language, text, vars) : problemText(language, code, vars);
}
