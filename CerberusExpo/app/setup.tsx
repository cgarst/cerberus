import React, { useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import type { Gamescope, PcConfig, PcProfile, SetupOptions } from '../src/api/setupModels';
import { ChoiceRow, NumberRow, same, SetupButtons, StatusSection, type Choice } from '../src/setup/rows';
import { usePCRemote } from '../src/state/usePCRemote';
import { useSetupDraft } from '../src/state/useSetupDraft';
import { ButtonRow, FieldRow, Form, NavRow, NoteRow, Section, ToggleRow } from '../src/ui/Form';

const STREAMING_MODES: Choice<string>[] = [
  { value: '', label: 'Inherit (Unchanged)' },
  { value: 'off', label: 'Off' },
  { value: 'virtual-desktop', label: 'Virtual Desktop' },
  { value: 'xbox', label: 'Xbox Mode' },
  { value: 'minimize-all', label: 'Minimize All' },
];
const CHANNELS: Choice<string>[] = [
  { value: 'auto', label: 'Auto (Match Installed Build)' },
  { value: 'stable', label: 'Stable' },
  { value: 'beta', label: 'Beta' },
  { value: 'alpha', label: 'Alpha' },
  { value: 'off', label: 'Off (Disabled)' },
];
const GAMESCOPES: Choice<Gamescope>[] = [
  { value: 'system', label: 'System' },
  { value: 'punktfunk', label: 'punktfunk' },
];
const NO_TRIGGER = 'disabled';

export default function SetupScreen() {
  const { settingsLoaded, activeServerId, servers } = usePCRemote();
  if (!settingsLoaded) return null;
  if (!servers.some((s) => s.id === activeServerId)) return <Redirect href="/" />;
  return <SetupForm key={activeServerId} />;
}

function SetupForm() {
  const draft = useSetupDraft();
  const { config, options, loadError, open, reload } = draft;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => open(), []);

  if (!config || !options) {
    return (
      <Form>
        <Section>
          <NoteRow text={loadError ?? 'Loading…'} />
          {loadError ? <ButtonRow title="Try Again" icon="arrow.clockwise" onPress={reload} /> : null}
        </Section>
      </Form>
    );
  }
  return <Loaded config={config} options={options} />;
}

function Loaded({ config, options }: { config: PcConfig; options: SetupOptions }) {
  const router = useRouter();
  const { edit } = useSetupDraft();
  const windows = options.platform === 'windows';
  const set = (patch: Partial<PcConfig>) => edit((c) => ({ ...c, ...patch }));
  const openProfile = (id: string) => router.push({ pathname: '/setup-profile', params: { id } });

  const addProfile = () => {
    const taken = new Set(config.Profiles.map((p) => p.Id));
    let n = config.Profiles.length + 1;
    while (taken.has(`profile-${n}`)) n++;
    const profile: PcProfile = {
      Id: `profile-${n}`,
      Name: `Profile ${n}`,
      IsDefault: false,
      Monitor: '',
      Audio: '',
      Width: 0,
      Height: 0,
      RefreshRate: 0,
      Hdr: null,
      PowerOffDisplayOnExit: true,
      ConsoleEnvironmentMode: 'off',
      CloseApps: [],
      Integrations: {},
    };
    edit((c) => ({ ...c, Profiles: [...c.Profiles, profile] }));
    openProfile(profile.Id);
  };

  const trigger = config.XboxReceiverTriggerEnabled ? config.ControllerTriggerProfileId : NO_TRIGGER;

  return (
    <>
      <SetupButtons at="setup" />
      <Form>
        <StatusSection at="setup" />
        <Section title="Room Profiles">
          {config.Profiles.map((profile) => (
            <NavRow
              key={profile.Id}
              title={
                profile.IsDefault
                  ? `${profile.Name} (default)`
                  : profile.Disabled
                    ? `${profile.Name} (disabled)`
                    : profile.Name
              }
              onPress={() => openProfile(profile.Id)}
            />
          ))}
          <ButtonRow title="Add Profile" icon="plus" onPress={addProfile} />
        </Section>

        <Section title="Displays">
          {options.displays.map((entry) => {
            const tv = config.Displays.find((d) => same(d.Name, entry.name));
            const state = !entry.connected ? 'not detected' : entry.active ? 'in use' : 'connected';
            return (
              <NavRow
                key={entry.name}
                title={`${entry.name}${tv ? ' • LG' : ''} (${state})`}
                onPress={() => router.push({ pathname: '/setup-display', params: { name: entry.name } })}
              />
            );
          })}
        </Section>

        <Section title="Network" footer="After changing the web port, change it in this app's Settings too.">
          <NumberRow label="Web Port" value={config.Port} onChange={(Port) => set({ Port })} />
        </Section>

        <Section
          title="Controller Trigger"
          footer={
            windows
              ? 'The profile activated automatically when an Xbox controller connects.'
              : 'The profile activated automatically when a controller connects, unless a Steam game is running.'
          }
        >
          <ChoiceRow
            title="Profile"
            value={trigger}
            choices={[
              { value: NO_TRIGGER, label: 'Disabled' },
              ...config.Profiles.filter((p) => !p.Disabled || p.Id === trigger).map((p) => ({
                value: p.Id,
                label: p.Disabled ? `${p.Name} (disabled)` : p.Name,
              })),
            ]}
            onChange={(id) => set({ ControllerTriggerProfileId: id, XboxReceiverTriggerEnabled: id !== NO_TRIGGER })}
          />
        </Section>

        <Section
          title="Display Settle Delay"
          footer="Milliseconds to wait after switching to a non-default display before running Launch Apps (0–30000)."
        >
          <NumberRow
            label="Delay (ms)"
            value={config.DisplaySettleDelayMs}
            onChange={(DisplaySettleDelayMs) => set({ DisplaySettleDelayMs })}
          />
        </Section>

        {windows ? (
          <Section title="Console Environment">
            <ToggleRow
              title="Run Launch Apps on Console Environment Switch"
              value={config.RunIntegrationsOnConsoleEnvironmentSwitch}
              onChange={(RunIntegrationsOnConsoleEnvironmentSwitch) =>
                set({ RunIntegrationsOnConsoleEnvironmentSwitch })
              }
            />
            <ChoiceRow
              title="GameStream Console Mode"
              value={config.StreamingConsoleEnvironmentMode ?? ''}
              choices={STREAMING_MODES}
              onChange={(StreamingConsoleEnvironmentMode) => set({ StreamingConsoleEnvironmentMode })}
            />
            <ToggleRow
              title="Auto-detect GameStream start and end"
              value={config.StreamingAutoDetectEnabled}
              onChange={(StreamingAutoDetectEnabled) => set({ StreamingAutoDetectEnabled })}
            />
            <ToggleRow
              title="Revert Console Environment when GameStream ends"
              value={config.StreamingRevertConsoleEnvironmentOnEnd}
              onChange={(StreamingRevertConsoleEnvironmentOnEnd) => set({ StreamingRevertConsoleEnvironmentOnEnd })}
            />
          </Section>
        ) : null}

        {windows ? (
          <Section
            title="Wake Guard"
            footer="Seconds. After waking in a non-default profile, revert if no request arrives in this time (0 = off)."
          >
            <NumberRow
              label="Seconds"
              value={config.WakeGuardSeconds}
              onChange={(WakeGuardSeconds) => set({ WakeGuardSeconds })}
            />
          </Section>
        ) : null}
        {windows ? (
          <Section title="Idle Revert" footer="Minutes without input before reverting to the default profile (0 = off).">
            <NumberRow
              label="Minutes"
              value={config.IdleRevertMinutes}
              onChange={(IdleRevertMinutes) => set({ IdleRevertMinutes })}
            />
            <ToggleRow
              title="Sleep PC after idle revert"
              value={config.IdleSleepAfterRevert}
              onChange={(IdleSleepAfterRevert) => set({ IdleSleepAfterRevert })}
            />
          </Section>
        ) : null}
        {windows ? (
          <Section title="Steam">
            <FieldRow
              label="Steam Executable Path"
              placeholder="C:\Program Files (x86)\Steam\steam.exe"
              value={config.SteamPath}
              onChange={(SteamPath) => set({ SteamPath })}
            />
          </Section>
        ) : null}
        {windows ? (
          <Section title="Updates">
            <ChoiceRow
              title="Update Channel"
              value={config.UpdateChannel}
              choices={CHANNELS}
              onChange={(UpdateChannel) => set({ UpdateChannel })}
            />
            <ToggleRow
              title="Check for updates automatically"
              value={config.CheckForUpdatesOnStartup}
              onChange={(CheckForUpdatesOnStartup) => set({ CheckForUpdatesOnStartup })}
            />
          </Section>
        ) : null}

        {options.gamescope ? <GamescopeSections {...options.gamescope} /> : null}
        {options.nestedDesktop ? <NestedDesktopSections installed={options.nestedDesktop.installed} /> : null}

        <Section title="App Shortcuts" footer="Leave blank to use the Desktop folder.">
          <FieldRow
            label="Shortcut Folder"
            placeholder="Shortcut folder"
            value={config.ShortcutsDirectory}
            onChange={(ShortcutsDirectory) => set({ ShortcutsDirectory })}
          />
        </Section>

        <AccessSections />
      </Form>
    </>
  );
}

function GamescopeSections({ current, streamScreenReady }: NonNullable<SetupOptions['gamescope']>) {
  const { working, run, reloadOptions } = useSetupDraft();
  const use = (next: Gamescope) => {
    if (next === current || working) return;
    void run('gamescope', 'Switching…', async (pc) => {
      const message = await pc.setGamescope(next);
      await reloadOptions();
      return message;
    });
  };
  const hdr = "punktfunk's gamescope lets streams of Game Mode be in HDR. A change applies when Game Mode next starts.";
  const screen = streamScreenReady
    ? ''
    : ' To have streams use the client\u2019s resolution, run scripts/install-punktfunk-stream.sh on the PC.';
  return (
    <>
      <Section title="Game Mode Compositor" footer={hdr + screen}>
        <ChoiceRow title="Gamescope" value={current} choices={GAMESCOPES} onChange={use} />
      </Section>
      <StatusSection at="gamescope" />
    </>
  );
}

function NestedDesktopSections({ installed }: { installed: boolean }) {
  const { working, run, reloadOptions } = useSetupDraft();
  const set = (install: boolean) =>
    void run('nested', install ? 'Installing…' : 'Uninstalling…', async (pc) => {
      const message = await pc.setNestedDesktop(install);
      await reloadOptions();
      return message;
    });
  return (
    <>
      <Section
        title="Nested Desktop"
        footer="A desktop that runs as a title in Game Mode, so that using it needs no session switch."
      >
        <NoteRow text={installed ? 'Installed' : 'Not installed'} />
        <ButtonRow
          title={installed ? 'Reinstall' : 'Install'}
          icon="arrow.down.circle"
          disabled={working}
          onPress={() => set(true)}
        />
        {installed ? (
          <ButtonRow title="Uninstall" icon="trash" destructive disabled={working} onPress={() => set(false)} />
        ) : null}
      </Section>
      <StatusSection at="nested" />
    </>
  );
}

function AccessSections() {
  const { updateSetting } = usePCRemote();
  const { working, run } = useSetupDraft();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  return (
    <>
      <Section title="Access Password">
        <FieldRow secure label="Current Password" placeholder="Current password" value={current} onChange={setCurrent} />
        <FieldRow secure label="New Password" placeholder="New password" value={next} onChange={setNext} />
        <ButtonRow
          title="Change Password"
          icon="key.fill"
          disabled={working || !current || !next}
          onPress={() =>
            void run('password', 'Changing the password…', async (pc) => {
              updateSetting('bearerToken', await pc.changePassword(current, next));
              setCurrent('');
              setNext('');
              return 'Password changed. Other devices must sign in again.';
            })
          }
        />
        <ButtonRow
          title="Revoke Other Devices"
          icon="rectangle.portrait.and.arrow.right"
          destructive
          disabled={working}
          onPress={() =>
            void run('password', 'Revoking…', async (pc) => {
              updateSetting('bearerToken', await pc.revokeDevices());
              return 'Other devices must sign in again.';
            })
          }
        />
      </Section>
      <StatusSection at="password" />
    </>
  );
}
