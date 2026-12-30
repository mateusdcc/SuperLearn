import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DiscordPresenceActivity } from "@/types/discord";

export interface DiscordPresenceSettings {
  enabled: boolean;
  applicationId: string;
  showItemTitle: boolean;
  showCanvasName: boolean;
  showElapsedTime: boolean;
  customStatus: string;
}

const defaultSettings: DiscordPresenceSettings = {
  enabled: false,
  applicationId: import.meta.env.VITE_DISCORD_APPLICATION_ID || "1583945768832598048",
  showItemTitle: true,
  showCanvasName: true,
  showElapsedTime: true,
  customStatus: "",
};

// Sharing preferences belong to this installation, independent of the open vault.
export const useDiscordPresenceSettings = create<DiscordPresenceSettings>()(
  persist(() => defaultSettings, { name: "superlearn-discord-presence-v1" })
);

export function isDiscordApplicationId(value: string): boolean {
  return /^\d{17,20}$/.test(value) && BigInt(value) <= 18446744073709551615n && BigInt(value) > 0n;
}

export const useDiscordPresenceStatus = create<{
  status: string;
  activity: DiscordPresenceActivity;
}>(() => ({
  status: "Disabled",
  activity: { details: "Working on a canvas", state: "", startTimestamp: null },
}));
