import { HealthResponse, ProfileSummary } from '../api/models';

export interface SwitchWarning {
  title: string;
  message: string;
  /** The profile to switch to as asked, closing the game. */
  target: ProfileSummary;
  /** A Game Mode profile for the same screen, which the game can move to instead. */
  keep?: ProfileSummary;
}

/** What to ask before switching to the profile, or null if the switch closes no game. */
export function switchWarning(health: HealthResponse, profileId: string): SwitchWarning | null {
  const find = (id: string) => health.profiles?.find((p) => p.id.toLowerCase() === id.toLowerCase());
  const target = find(profileId);
  if (!target?.closesGame) return null;

  const keep = target.keepGameProfileId ? find(target.keepGameProfileId) : undefined;
  return {
    title: `Close ${target.closesGame}?`,
    message:
      `Switching to ${target.name} closes it. Unsaved progress is lost.` +
      (keep ? ` ${keep.name} uses the same screen and keeps it running.` : ''),
    target,
    keep,
  };
}
