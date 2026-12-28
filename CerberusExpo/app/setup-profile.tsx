import React, { useState } from 'react';
import { Redirect, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import type { PcConfig, PcProfile, SetupOptions } from '../src/api/setupModels';
import { ChoiceRow, overlaps, same, SetupButtons, StatusSection, type Choice } from '../src/setup/rows';
import { lightingFor } from '../src/setup/lighting';
import { useSetupDraft } from '../src/state/useSetupDraft';
import { ButtonRow, FieldRow, Form, ItemRow, Section, ToggleRow } from '../src/ui/Form';

const CONSOLE_MODES: Choice<string>[] = [
  { value: 'off', label: 'Off' },
  { value: 'virtual-desktop', label: 'Virtual Desktop' },
  { value: 'xbox', label: 'Xbox Mode' },
  { value: 'minimize-all', label: 'Minimize All' },
];
const HDR: Choice<boolean | null>[] = [
  { value: null, label: 'Leave Unchanged' },
  { value: true, label: 'Enable HDR' },
  { value: false, label: 'Disable HDR' },
];
const KEEP: Choice<string> = { value: '', label: 'None / Keep Current' };

/** Keeps a saved value selectable when its device is off or unplugged. */
function withSaved(names: string[], saved: string): Choice<string>[] {
  const choices = [KEEP, ...names.map((n) => ({ value: n, label: n }))];
  if (saved && !names.some((n) => same(n, saved))) {
    choices.push({ value: saved, label: `${saved} (saved)` });
  }
  return choices;
}

// Integration names and keys are matched without regard to case, as the PC does.
function findKey(record: Record<string, unknown> | undefined, key: string) {
  return Object.keys(record ?? {}).find((k) => same(k, key)) ?? key;
}
function integration(profile: PcProfile, section: string): Record<string, unknown> {
  return profile.Integrations?.[findKey(profile.Integrations, section)] ?? {};
}
function withIntegration(profile: PcProfile, section: string, key: string, value: unknown): PcProfile {
  const sectionKey = findKey(profile.Integrations, section);
  const current = integration(profile, section);
  return {
    ...profile,
    Integrations: {
      ...profile.Integrations,
      [sectionKey]: { ...current, [findKey(current, key)]: value },
    },
  };
}

function has(record: Record<string, unknown>, key: string) {
  return findKey(record, key) in record;
}

type BigPicture = 'open' | 'close' | 'leave';
const BIG_PICTURE: Choice<BigPicture>[] = [
  { value: 'open', label: 'Open' },
  { value: 'close', label: 'Close' },
  { value: 'leave', label: 'Leave as is' },
];

function opensBigPicture(profile: PcProfile) {
  const steam = integration(profile, 'steam');
  return has(steam, 'bigPicture')
    ? Boolean(steam[findKey(steam, 'bigPicture')])
    : same(String(steam[findKey(steam, 'mode')] ?? ''), 'big-picture');
}

/** What switching to the profile does, with what the PC assumes for one that does not say. */
function bigPictureChoice(config: PcConfig, profile: PcProfile): BigPicture {
  if (opensBigPicture(profile)) return 'open';
  if (same(config.SteamCloseMode ?? '', 'none')) return 'leave';
  const steam = integration(profile, 'steam');
  const closes = has(steam, 'closeBigPicture')
    ? Boolean(steam[findKey(steam, 'closeBigPicture')])
    : profile.IsDefault || same(profile.Id, 'office') || config.Profiles.some((p) => p !== profile && opensBigPicture(p));
  return closes ? 'close' : 'leave';
}

// Saved as HueSync, its name from when Hue Sync was the only choice.
function syncsLights(profile: PcProfile) {
  const section = integration(profile, 'huesync');
  return Boolean(has(section, 'enabled') ? section[findKey(section, 'enabled')] : profile.HueSync);
}

type LaunchEntry = { path: string; closeWindowWhenReady?: boolean; windowTitle?: string };

function launchEntries(profile: PcProfile): LaunchEntry[] {
  const section = integration(profile, 'appLauncher');
  const raw = section[findKey(section, 'launch')];
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => (typeof item === 'string' ? { path: item } : (item as LaunchEntry)));
}

export default function SetupProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config, options } = useSetupDraft();
  const profile = config?.Profiles.find((p) => p.Id === id);
  if (!config || !options) return <Redirect href="/setup" />;
  // Just deleted, and on the way back.
  if (!profile) return null;
  return <ProfileForm profile={profile} config={config} options={options} />;
}

function ProfileForm({ profile, config, options }: { profile: PcProfile; config: PcConfig; options: SetupOptions }) {
  const router = useRouter();
  const { edit, run, working, dirty } = useSetupDraft();
  const windows = options.platform === 'windows';
  const set = (patch: Partial<PcProfile>) => replace({ ...profile, ...patch });
  const replace = (next: PcProfile) =>
    edit((c) => ({ ...c, Profiles: c.Profiles.map((p) => (p.Id === next.Id ? next : p)) }));

  const display =
    options.displays.find((d) => same(d.name, profile.Monitor)) ??
    options.displays.find((d) => overlaps(d.name, profile.Monitor));
  const modes = display?.modes ?? [];
  const lighting = lightingFor(config, options, profile.Monitor);

  const resolution = `${profile.Width}x${profile.Height}`;
  const resolutions = new Map<string, string>([['0x0', 'Keep Current']]);
  for (const [w, h] of modes) resolutions.set(`${w}x${h}`, `${w} x ${h}`);
  if (profile.Width > 0 && !resolutions.has(resolution)) {
    resolutions.set(resolution, `${profile.Width} x ${profile.Height} (saved)`);
  }

  const rates = new Set(
    modes.filter(([w, h]) => !profile.Width || (w === profile.Width && h === profile.Height)).map((m) => m[2])
  );
  if (profile.RefreshRate > 0) rates.add(profile.RefreshRate);

  const gameMode = Boolean(integration(profile, 'gameMode')[findKey(integration(profile, 'gameMode'), 'enabled')]);
  const setBigPicture = (choice: BigPicture) =>
    edit((c) => ({
      ...c,
      // Asking for a close overrides the old "none" close mode.
      SteamCloseMode: choice === 'close' && same(c.SteamCloseMode ?? '', 'none') ? 'exit-bigpicture' : c.SteamCloseMode,
      Profiles: c.Profiles.map((p) =>
        p.Id === profile.Id
          ? withIntegration(withIntegration(p, 'steam', 'bigPicture', choice === 'open'), 'steam', 'closeBigPicture', choice === 'close')
          : p
      ),
    }));
  // The override would win over the switch, so it goes.
  const setSyncLights = (on: boolean) => {
    const sectionKey = findKey(profile.Integrations, 'huesync');
    const { [findKey(integration(profile, 'huesync'), 'enabled')]: _, ...rest } = integration(profile, 'huesync');
    set({
      HueSync: on,
      Integrations: profile.Integrations?.[sectionKey]
        ? { ...profile.Integrations, [sectionKey]: rest }
        : profile.Integrations,
    });
  };

  const launches = launchEntries(profile);
  const setLaunches = (entries: LaunchEntry[]) =>
    replace(
      withIntegration(
        profile,
        'appLauncher',
        'launch',
        entries.map((e) => (e.closeWindowWhenReady || e.windowTitle ? e : e.path))
      )
    );
  const controlled = config.Displays.some((d) => overlaps(d.Name, profile.Monitor));

  const remove = () => {
    edit((c) => {
      const rest = c.Profiles.filter((p) => p.Id !== profile.Id);
      if (!rest.some((p) => p.IsDefault)) rest[0] = { ...rest[0], IsDefault: true, Disabled: false };
      return { ...c, Profiles: rest };
    });
    router.back();
  };

  return (
    <>
      <Stack.Screen options={{ title: profile.Name }} />
      <SetupButtons at={profile.Id} />
      <Form>
        <StatusSection at={profile.Id} />
        <Section
          title="Profile"
          footer={profile.IsDefault ? undefined : 'A disabled profile keeps its settings, but cannot be switched to.'}
        >
          <FieldRow
            labeled
            label="Name"
            placeholder="Profile name"
            autoCapitalize="sentences"
            value={profile.Name}
            onChange={(Name) => set({ Name })}
          />
          {profile.IsDefault ? null : (
            <ToggleRow title="Enabled" value={!profile.Disabled} onChange={(on) => set({ Disabled: !on })} />
          )}
        </Section>

        <Section title="Display & Audio">
          <ChoiceRow
            title="Target Display"
            value={profile.Monitor}
            choices={withSaved(options.displays.map((d) => d.name), profile.Monitor)}
            onChange={(Monitor) => set({ Monitor })}
          />
          {controlled ? (
            <ToggleRow
              title="Turn it off when leaving this profile or powering down"
              value={profile.PowerOffDisplayOnExit}
              onChange={(PowerOffDisplayOnExit) => set({ PowerOffDisplayOnExit })}
            />
          ) : null}
          <ChoiceRow
            title="Target Audio Device"
            value={profile.Audio}
            choices={withSaved(options.audioDevices, profile.Audio)}
            onChange={(Audio) => set({ Audio })}
          />
          <ChoiceRow
            title="Resolution"
            value={resolution}
            choices={[...resolutions].map(([value, label]) => ({ value, label }))}
            onChange={(value) => {
              const [Width, Height] = value.split('x').map(Number);
              const offered = modes.filter(([w, h]) => w === Width && h === Height).map((m) => m[2]);
              const RefreshRate =
                offered.length === 0 || offered.includes(profile.RefreshRate)
                  ? profile.RefreshRate
                  : Math.max(...offered);
              set({ Width, Height, RefreshRate });
            }}
          />
          <ChoiceRow
            title="Refresh Rate"
            value={profile.RefreshRate}
            choices={[
              { value: 0, label: 'Keep Current' },
              ...[...rates].sort((a, b) => b - a).map((r) => ({ value: r, label: `${r} Hz` })),
            ]}
            onChange={(RefreshRate) => set({ RefreshRate })}
          />
          <ChoiceRow title="HDR Mode" value={profile.Hdr} choices={HDR} onChange={(Hdr) => set({ Hdr })} />
        </Section>

        <Section
          title="Environment"
          footer={!windows && gameMode ? 'Game Mode always uses Big Picture.' : undefined}
        >
          {windows ? (
            <ChoiceRow
              title="Console Environment Mode"
              value={profile.ConsoleEnvironmentMode || 'off'}
              choices={CONSOLE_MODES}
              onChange={(ConsoleEnvironmentMode) => set({ ConsoleEnvironmentMode })}
            />
          ) : (
            <ToggleRow
              title="Switch to Steam Game Mode"
              value={gameMode}
              onChange={(on) => replace(withIntegration(profile, 'gameMode', 'enabled', on))}
            />
          )}
          {!windows && gameMode ? null : (
            <ChoiceRow
              title="Steam Big Picture on Switch"
              value={bigPictureChoice(config, profile)}
              choices={BIG_PICTURE}
              onChange={setBigPicture}
            />
          )}
        </Section>

        {lighting ? (
          <Section
            title="Lights"
            footer={`Uses ${lighting.name}${profile.Monitor ? ` on ${profile.Monitor}` : ''}. Choose it in the display's settings.`}
          >
            <ToggleRow title="Sync Lights" value={syncsLights(profile)} onChange={setSyncLights} />
          </Section>
        ) : null}

        {windows ? (
          <ItemList
            title="Close Apps"
            items={profile.CloseApps ?? []}
            suggestions={options.apps}
            placeholder="Add a process name"
            onChange={(CloseApps) => set({ CloseApps })}
          />
        ) : null}
        <ItemList
          title="Launch Apps"
          items={launches.map((l) => l.path)}
          suggestions={options.apps}
          placeholder="Add a program path or name"
          onChange={(paths) => setLaunches(paths.map((path) => launches.find((l) => l.path === path) ?? { path }))}
        />
        {windows && launches.length > 0 ? (
          <Section title="Close Window When Ready" footer="The app keeps running in the tray.">
            {launches.map((entry) => (
              <ToggleRow
                key={entry.path}
                title={entry.path}
                value={Boolean(entry.closeWindowWhenReady)}
                onChange={(on) =>
                  setLaunches(launches.map((l) => (l === entry ? { ...l, closeWindowWhenReady: on } : l)))
                }
              />
            ))}
          </Section>
        ) : null}

        <Section footer={dirty ? 'Save before activating.' : undefined}>
          <ButtonRow
            title="Activate"
            icon="play.fill"
            disabled={working || dirty || profile.Disabled}
            onPress={() =>
              void run(profile.Id, `Activating ${profile.Name}…`, async (pc) => {
                await pc.switchMode(profile.Id);
                return `Activated ${profile.Name}.`;
              })
            }
          />
          <ButtonRow
            title="Set Default"
            icon="star"
            disabled={profile.IsDefault}
            onPress={() =>
              edit((c) => ({
                ...c,
                Profiles: c.Profiles.map((p) => ({
                  ...p,
                  IsDefault: p.Id === profile.Id,
                  Disabled: p.Id === profile.Id ? false : p.Disabled,
                })),
              }))
            }
          />
          <ButtonRow
            title="Delete Profile"
            icon="trash"
            destructive
            disabled={config.Profiles.length <= 1}
            onPress={remove}
          />
        </Section>
      </Form>
    </>
  );
}

/** A list of names or paths, typed in or picked from what the PC suggests. */
function ItemList({
  title,
  items,
  suggestions,
  placeholder,
  onChange,
}: {
  title: string;
  items: string[];
  suggestions: string[];
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const [text, setText] = useState('');
  const query = text.trim().toLowerCase();
  const matches = query
    ? suggestions.filter((s) => s.toLowerCase().includes(query) && !items.includes(s)).slice(0, 6)
    : [];
  const add = (item: string) => {
    if (item && !items.some((i) => same(i, item))) onChange([...items, item]);
    setText('');
  };
  return (
    <Section title={title}>
      {items.map((item) => (
        <ItemRow key={item} title={item} onRemove={() => onChange(items.filter((i) => i !== item))} />
      ))}
      <FieldRow
        label={`Add to ${title}`}
        placeholder={placeholder}
        value={text}
        onChange={setText}
        onSubmit={() => add(text.trim())}
        onBlur={() => {
          // Picking a suggestion also takes the focus away.
          if (matches.length === 0) add(text.trim());
        }}
      />
      {matches.map((match) => (
        <ButtonRow key={match} title={match} icon="plus" onPress={() => add(match)} />
      ))}
    </Section>
  );
}
