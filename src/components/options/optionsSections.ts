import type { OptionsTab } from "../../types";

export type OptionsSectionId =
    | "system-account" | "system-general" | "system-memories" | "system-web-browser" | "system-mastery-goals"
    | "system-milestones" | "system-dnd" | "system-night-mode" | "system-standby" | "system-mapped-shortcuts"
    | "system-developer"
    | "gui-scaling-presets" | "gui-main-ui-presets" | "gui-quick-menu" | "gui-layout" | "gui-appearance"
    | "gui-formatting" | "gui-main-menu" | "gui-game-visibility" | "gui-notifications"
    | "social-behavior" | "social-friends" | "social-roster" | "social-activity-feed" | "social-comments"
    | "social-players-near-you" | "social-play-together"
    | "cache-sizes" | "cache-clear" | "cache-tracked-notes" | "cache-guides" | "cache-mastery-goals"
    | "cache-milestones-activity" | "cache-save-backups" | "cache-cheevo-check" | "cache-file-watcher"
    | "cache-dolphin" | "cache-memories" | "cache-maintenance" | "cache-reset"
    | "adv-rendering" | "adv-controls" | "adv-background-services" | "adv-steady-wifi" | "adv-behavior-legacy"
    | "adv-dynamic-loading" | "adv-stream-play" | "adv-diagnostics" | "adv-test-hooks";

export type OptionsSection = { id: OptionsSectionId; tab: OptionsTab; titleKey: string; devOnly?: true };

export const OPTIONS_SECTIONS: OptionsSection[] = [
    { id: "system-account", tab: "system", titleKey: "Account" },
    { id: "system-general", tab: "system", titleKey: "General" },
    { id: "system-memories", tab: "system", titleKey: "Memories" },
    { id: "system-web-browser", tab: "system", titleKey: "Web Browser" },
    { id: "system-mastery-goals", tab: "system", titleKey: "Mastery Goals" },
    { id: "system-milestones", tab: "system", titleKey: "Milestones" },
    { id: "system-dnd", tab: "system", titleKey: "Do Not Disturb Disabled Features" },
    { id: "system-night-mode", tab: "system", titleKey: "Night Mode" },
    { id: "system-standby", tab: "system", titleKey: "Standby Disabled Services" },
    { id: "system-mapped-shortcuts", tab: "system", titleKey: "Mapped Shortcuts" },
    { id: "system-developer", tab: "system", titleKey: "Developer Options" },
    { id: "gui-scaling-presets", tab: "gui", titleKey: "Display Scaling Presets" },
    { id: "gui-main-ui-presets", tab: "gui", titleKey: "Main UI Presets" },
    { id: "gui-quick-menu", tab: "gui", titleKey: "Customize Quick Menu" },
    { id: "gui-layout", tab: "gui", titleKey: "Layout" },
    { id: "gui-appearance", tab: "gui", titleKey: "Appearance" },
    { id: "gui-formatting", tab: "gui", titleKey: "Formatting" },
    { id: "gui-main-menu", tab: "gui", titleKey: "Main Menu / Profile" },
    { id: "gui-game-visibility", tab: "gui", titleKey: "Current Game Visibility" },
    { id: "gui-notifications", tab: "gui", titleKey: "Notifications" },
    { id: "social-behavior", tab: "social", titleKey: "Behavior" },
    { id: "social-friends", tab: "social", titleKey: "Friends" },
    { id: "social-roster", tab: "social", titleKey: "Friend Roster Service" },
    { id: "social-activity-feed", tab: "social", titleKey: "Activity Feed" },
    { id: "social-comments", tab: "social", titleKey: "Comments" },
    { id: "social-players-near-you", tab: "social", titleKey: "Players Near You" },
    { id: "social-play-together", tab: "social", titleKey: "Play Together" },
    { id: "cache-sizes", tab: "cache", titleKey: "Cache Sizes" },
    { id: "cache-clear", tab: "cache", titleKey: "Clear Caches" },
    { id: "cache-tracked-notes", tab: "cache", titleKey: "Tracked & Notes" },
    { id: "cache-guides", tab: "cache", titleKey: "Guides Data" },
    { id: "cache-mastery-goals", tab: "cache", titleKey: "Mastery Goals Data" },
    { id: "cache-milestones-activity", tab: "cache", titleKey: "Milestones & Activity Data" },
    { id: "cache-save-backups", tab: "cache", titleKey: "Save Backups" },
    { id: "cache-cheevo-check", tab: "cache", titleKey: "Cheevo Check Data" },
    { id: "cache-file-watcher", tab: "cache", titleKey: "File Watcher Data" },
    { id: "cache-dolphin", tab: "cache", titleKey: "Dolphin Mapper Data" },
    { id: "cache-memories", tab: "cache", titleKey: "Memories Data" },
    { id: "cache-maintenance", tab: "cache", titleKey: "Maintenance" },
    { id: "cache-reset", tab: "cache", titleKey: "Reset" },
    { id: "adv-rendering", tab: "advanced", titleKey: "Rendering & Performance" },
    { id: "adv-controls", tab: "advanced", titleKey: "Controls" },
    { id: "adv-background-services", tab: "advanced", titleKey: "Background Services" },
    { id: "adv-steady-wifi", tab: "advanced", titleKey: "Steady Wi-Fi" },
    { id: "adv-behavior-legacy", tab: "advanced", titleKey: "Behavior & Legacy", devOnly: true },
    { id: "adv-dynamic-loading", tab: "advanced", titleKey: "Dynamic Loading", devOnly: true },
    { id: "adv-stream-play", tab: "advanced", titleKey: "Stream Play", devOnly: true },
    { id: "adv-diagnostics", tab: "advanced", titleKey: "Diagnostics", devOnly: true },
    { id: "adv-test-hooks", tab: "advanced", titleKey: "Test Hooks", devOnly: true }
];

const KNOWN_SECTION_IDS = new Set<string>(OPTIONS_SECTIONS.map((section) => section.id));

export function knownSectionIds(values: string[]): OptionsSectionId[] {
    if (!Array.isArray(values)) {
        return [];
    }
    return values.filter((value): value is OptionsSectionId => KNOWN_SECTION_IDS.has(value));
}
