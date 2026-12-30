import { useState } from "react";
import { SwitchToggle, TextInput } from "@/components/ui/primitives";
import { getPlatform } from "@/kernel/platform";
import { isDiscordApplicationId, useDiscordPresenceSettings, useDiscordPresenceStatus } from "@/plugins/discord/presenceSettings";
import { SettingRow } from "../primitives";
import type { SettingSearchEntry } from "../types";

type ToggleKey = "enabled" | "showItemTitle" | "showCanvasName" | "showElapsedTime";

function toggleEntry(key: ToggleKey, title: string, description: string): SettingSearchEntry {
  function Toggle() {
    const checked = useDiscordPresenceSettings((settings) => settings[key]);
    return (
      <SettingRow title={title} description={description}>
        <SwitchToggle
          aria-label={title}
          checked={checked}
          onCheckedChange={(value) => useDiscordPresenceSettings.setState({ [key]: value })}
        />
      </SettingRow>
    );
  }
  return { id: key, section: "discord", title, description, render: () => <Toggle key={key} /> };
}

function ApplicationIdSetting() {
  const saved = useDiscordPresenceSettings((settings) => settings.applicationId);
  const [value, setValue] = useState(saved);
  const invalid = value.trim() !== "" && !isDiscordApplicationId(value.trim());
  return (
    <SettingRow title="Discord Application ID" description="SuperLearn's registered Application ID is preconfigured. You can override it with another application's ID.">
      <div className="w-52 space-y-1">
        <TextInput
          aria-label="Discord Application ID"
          aria-invalid={invalid}
          inputMode="numeric"
          maxLength={20}
          value={value}
          placeholder="Application ID"
          onChange={(event) => setValue(event.target.value)}
          onBlur={() => {
            const applicationId = value.trim();
            setValue(applicationId);
            useDiscordPresenceSettings.setState({ applicationId });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
        {invalid && <p className="text-[11px] text-red-600">Enter a valid numeric ID.</p>}
        <a className="text-[11px] text-blue-600 hover:underline" href="https://discord.com/developers/applications" target="_blank" rel="noreferrer">
          Discord Developer Portal
        </a>
      </div>
    </SettingRow>
  );
}

function CustomStatusSetting() {
  const customStatus = useDiscordPresenceSettings((settings) => settings.customStatus);
  return (
    <SettingRow title="Custom status text" description="Add your own text after the canvas path, or display it alone when the path is hidden.">
      <TextInput
        aria-label="Custom status text"
        className="w-52"
        maxLength={128}
        placeholder="Researching with SuperLearn"
        value={customStatus}
        onChange={(event) => useDiscordPresenceSettings.setState({ customStatus: event.target.value })}
      />
    </SettingRow>
  );
}

function ActivityPreview() {
  const { status, activity } = useDiscordPresenceStatus();
  const showElapsedTime = useDiscordPresenceSettings((settings) => settings.showElapsedTime);
  return (
    <div className="mt-4 rounded-xl border border-border bg-zinc-50 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-xs font-medium">Activity preview</p>
        <span role="status" className="max-w-[65%] text-right text-[11px] text-muted-foreground">{status}</span>
      </div>
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-sm font-semibold text-white">SL</div>
        <div className="min-w-0 space-y-0.5 text-xs">
          <p className="font-semibold">SuperLearn</p>
          <p className="break-words" data-testid="discord-presence-details">{activity.details}</p>
          <p className="break-words text-muted-foreground" data-testid="discord-presence-state">{activity.state}</p>
          {showElapsedTime && <p className="text-[11px] text-muted-foreground">Elapsed time</p>}
        </div>
      </div>
      {!getPlatform().system.isDesktop && <p className="mt-3 text-[11px] text-muted-foreground">Discord publishing requires the SuperLearn desktop app.</p>}
    </div>
  );
}

const entries: SettingSearchEntry[] = [
  toggleEntry("enabled", "Discord Rich Presence", "Share your current activity with Discord when the desktop client is running."),
  {
    id: "discord-application-id",
    section: "discord",
    title: "Discord Application ID",
    description: "Configure the application registered in the Discord Developer Portal.",
    render: () => <ApplicationIdSetting key="discord-application-id" />,
  },
  toggleEntry("showItemTitle", "Share item titles", "Include the title of the note, PDF, source or other selected canvas item in your public activity."),
  toggleEntry("showCanvasName", "Share canvas path", "Include the full breadcrumb from the root canvas through nested canvases in your public activity."),
  toggleEntry("showElapsedTime", "Show elapsed time", "Display how long Rich Presence has been enabled this session."),
  {
    id: "discord-custom-status",
    section: "discord",
    title: "Custom status text",
    description: "Customize the second activity line.",
    render: () => <CustomStatusSetting key="discord-custom-status" />,
  },
  {
    id: "discord-preview",
    section: "discord",
    title: "Activity preview",
    description: "Preview your activity and see the Discord connection status.",
    render: () => <ActivityPreview key="discord-preview" />,
  },
];

export function buildDiscordSettings(): SettingSearchEntry[] {
  return entries;
}
