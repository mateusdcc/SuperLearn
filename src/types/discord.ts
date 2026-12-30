export interface DiscordPresenceActivity {
  details: string;
  state: string;
  startTimestamp: number | null;
}

export interface DiscordPresenceRequest {
  applicationId: string;
  activity: DiscordPresenceActivity;
}
