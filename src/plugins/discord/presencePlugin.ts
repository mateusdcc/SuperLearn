import type { SuperLearnPlugin } from "@/kernel/types";
import { getPlatform } from "@/kernel/platform";
import { useInvestigationStore } from "@/store/useInvestigationStore";
import type { DiscordPresenceRequest } from "@/types/discord";
import { describeDiscordActivity } from "./activity";
import { isDiscordApplicationId, useDiscordPresenceSettings, useDiscordPresenceStatus } from "./presenceSettings";

const UPDATE_INTERVAL = 5_000;
const RECONNECT_INTERVAL = 15_000;

function startPresence() {
  let startTimestamp: number | null = null;
  let desired: DiscordPresenceRequest | null = null;
  let lastAttemptKey: string | undefined;
  let lastAttemptAt = 0;
  let publishing = false;
  let disposed = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;

  function setStatus(status: string) {
    if (useDiscordPresenceStatus.getState().status !== status) {
      useDiscordPresenceStatus.setState({ status });
    }
  }

  function refresh() {
    const settings = useDiscordPresenceSettings.getState();
    const platform = getPlatform();
    if (settings.enabled) startTimestamp ??= Math.floor(Date.now() / 1000);
    else startTimestamp = null;
    const activity = describeDiscordActivity(useInvestigationStore.getState(), settings, startTimestamp, document.activeElement);
    if (JSON.stringify(activity) !== JSON.stringify(useDiscordPresenceStatus.getState().activity)) {
      useDiscordPresenceStatus.setState({ activity });
    }
    const applicationId = settings.applicationId.trim();
    if (!settings.enabled) setStatus("Disabled");
    else if (!platform.system.isDesktop) setStatus("Available in the desktop app");
    else if (!isDiscordApplicationId(applicationId)) setStatus("Enter a valid Discord Application ID");

    desired = settings.enabled && platform.system.isDesktop && isDiscordApplicationId(applicationId)
      ? { applicationId, activity }
      : null;
    void publish();
  }

  async function publish() {
    const system = getPlatform().system;
    if (disposed || publishing || !system.isDesktop) return;
    const request = desired;
    const key = JSON.stringify(request);
    const changed = key !== lastAttemptKey;
    if (!request && !changed) return;
    const interval = changed ? UPDATE_INTERVAL : RECONNECT_INTERVAL;
    if (request && lastAttemptKey !== "null" && Date.now() - lastAttemptAt < interval) return;

    publishing = true;
    lastAttemptKey = key;
    lastAttemptAt = Date.now();
    if (request && useDiscordPresenceStatus.getState().status !== "Connected") setStatus("Connecting to Discord…");
    try {
      await system.setDiscordPresence(request);
      if (request && key === JSON.stringify(desired)) setStatus("Connected");
    } catch (error) {
      if (request && key === JSON.stringify(desired)) {
        setStatus("Waiting for Discord · " + String(error));
      }
    } finally {
      publishing = false;
      if (disposed) void system.setDiscordPresence(null).catch(() => {});
      else if (key !== JSON.stringify(desired)) void publish();
    }
  }

  function scheduleRefresh() {
    if (refreshTimer !== undefined) return;
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      refresh();
    }, 120);
  }

  const unsubscribeSettings = useDiscordPresenceSettings.subscribe(refresh);
  const unsubscribeWorkspace = useInvestigationStore.subscribe(scheduleRefresh);
  document.addEventListener("focusin", scheduleRefresh);
  document.addEventListener("focusout", scheduleRefresh);
  const interval = setInterval(publish, 500);
  refresh();
  return () => {
    disposed = true;
    unsubscribeSettings();
    unsubscribeWorkspace();
    document.removeEventListener("focusin", scheduleRefresh);
    document.removeEventListener("focusout", scheduleRefresh);
    clearTimeout(refreshTimer);
    clearInterval(interval);
    if (!publishing) void getPlatform().system.setDiscordPresence(null).catch(() => {});
  };
}

export const discordPresencePlugin: SuperLearnPlugin = {
  manifest: { id: "superlearn.discord", name: "Discord Rich Presence", version: "1.0.0" },
  register() {},
  onStart(ctx) {
    ctx.track(startPresence());
  },
};
