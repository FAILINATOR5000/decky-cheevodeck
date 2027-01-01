import { logError } from "../errors";

export async function steamStillLaunching(appid: number): Promise<boolean> {
    try {
        const actions: { gameid: string; strActionName: string }[] = await SteamClient.Apps.GetActiveGameActions();
        const overview = appStore.GetAppOverviewByAppID(appid) as { gameid?: string } | null;
        const ids = [String(appid), String(overview?.gameid)];
        return actions.some((action) => action.strActionName === "LaunchApp" && ids.includes(String(action.gameid)));
    }
    catch (e) {
        logError("steam: reading the launches under way", e);
        return false;
    }
}
