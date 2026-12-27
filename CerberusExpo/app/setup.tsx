import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Redirect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RoomAgentClient } from '../src/api/roomAgentClient';
import type { PcConfig, PcDisplayControl, PcProfile, SetupOptions } from '../src/api/setupModels';
import { SteamPressable, SteamSurface } from '../src/components/SteamSurface';
import { usePCRemote } from '../src/state/usePCRemote';
import { Colors, Radii } from '../src/theme';
import { triggerHaptic } from '../src/utils/haptics';

type Choice<T> = { value: T; label: string };
type IconName = React.ComponentProps<typeof Ionicons>['name'];

const CONSOLE_MODES: Choice<string>[] = [
  { value: 'off', label: 'Off' },
  { value: 'virtual-desktop', label: 'Virtual Desktop' },
  { value: 'xbox', label: 'Xbox Mode' },
  { value: 'minimize-all', label: 'Minimize All' },
];
const STREAMING_MODES: Choice<string>[] = [{ value: '', label: 'Inherit (Unchanged)' }, ...CONSOLE_MODES];
const HDR: Choice<boolean | null>[] = [
  { value: null, label: 'Leave Unchanged' },
  { value: true, label: 'Enable HDR' },
  { value: false, label: 'Disable HDR' },
];
const STEAM_CLOSE: Choice<string>[] = [
  { value: 'exit-bigpicture', label: 'Exit Big Picture' },
  { value: 'close-window', label: 'Close Steam Window' },
  { value: 'none', label: 'Do Nothing' },
];
const CHANNELS: Choice<string>[] = [
  { value: 'auto', label: 'Auto (Match Installed Build)' },
  { value: 'stable', label: 'Stable' },
  { value: 'beta', label: 'Beta' },
  { value: 'alpha', label: 'Alpha' },
  { value: 'off', label: 'Off (Disabled)' },
];
const NO_TRIGGER = 'disabled';
const KEEP: Choice<string> = { value: '', label: 'None / Keep Current' };

const slug = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Profiles find displays by part of their name. */
const overlaps = (a: string, b: string) =>
  Boolean(a && b) && (a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase()));
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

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

type LaunchEntry = { path: string; closeWindowWhenReady?: boolean; windowTitle?: string };

function launchEntries(profile: PcProfile): LaunchEntry[] {
  const section = integration(profile, 'appLauncher');
  const raw = section[findKey(section, 'launch')];
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => (typeof item === 'string' ? { path: item } : (item as LaunchEntry)));
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionHeader}>{title}</Text>
      <SteamSurface style={styles.card}>{children}</SteamSurface>
    </View>
  );
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label.toUpperCase()}</Text>
      {children}
      {help ? <Text style={styles.help}>{help}</Text> : null}
    </View>
  );
}

function Input({
  label,
  help,
  value,
  onChange,
  secure,
  numeric,
  placeholder,
}: {
  label: string;
  help?: string;
  value: string;
  onChange: (value: string) => void;
  secure?: boolean;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label} help={help}>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        secureTextEntry={secure}
        keyboardType={numeric ? 'number-pad' : 'default'}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
    </Field>
  );
}

function NumberInput({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Input
      label={label}
      help={help}
      numeric
      value={String(value)}
      onChange={(text) => onChange(Number(text.replace(/\D/g, '')))}
    />
  );
}

/** A value that opens into its choices. */
function Select<T>({
  label,
  help,
  value,
  choices,
  onChange,
}: {
  label: string;
  help?: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const chosen = choices.find((c) => c.value === value);
  return (
    <Field label={label} help={help}>
      <SteamPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.selectValue}
      >
        <Text style={styles.value}>{chosen?.label ?? String(value)}</Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textSecondary} />
      </SteamPressable>
      {open
        ? choices.map((choice) => (
            <SteamPressable
              key={String(choice.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: choice.value === value }}
              onPress={() => {
                triggerHaptic('light');
                setOpen(false);
                onChange(choice.value);
              }}
              style={styles.choice}
            >
              <Ionicons
                name={choice.value === value ? 'radio-button-on' : 'radio-button-off'}
                size={16}
                color={choice.value === value ? Colors.steamBlue : Colors.textMuted}
              />
              <Text style={styles.value}>{choice.label}</Text>
            </SteamPressable>
          ))
        : null}
    </Field>
  );
}

function Toggle({
  label,
  help,
  value,
  onChange,
}: {
  label: string;
  help?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.toggleRow}>
        <Text style={[styles.value, styles.grow]}>{label}</Text>
        <Switch
          accessibilityLabel={label}
          value={value}
          onValueChange={onChange}
          trackColor={{ false: '#323a45', true: Colors.steamBlue }}
          thumbColor="#ffffff"
        />
      </View>
      {help ? <Text style={styles.help}>{help}</Text> : null}
    </View>
  );
}

function Action({
  label,
  icon,
  danger,
  disabled,
  onPress,
}: {
  label: string;
  icon: IconName;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const color = danger ? Colors.red : Colors.steamBlue;
  return (
    <SteamPressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        triggerHaptic('light');
        onPress();
      }}
      style={[styles.action, disabled && styles.disabled]}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </SteamPressable>
  );
}

/** A list of names or paths, typed in or picked from what the PC suggests. */
function ItemList({
  label,
  items,
  suggestions,
  placeholder,
  onChange,
}: {
  label: string;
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
    <Field label={label}>
      {items.map((item) => (
        <View key={item} style={styles.toggleRow}>
          <Text style={[styles.value, styles.grow]}>{item}</Text>
          <SteamPressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item}`}
            hitSlop={8}
            onPress={() => onChange(items.filter((i) => i !== item))}
          >
            <Ionicons name="close" size={18} color={Colors.red} />
          </SteamPressable>
        </View>
      ))}
      <TextInput
        accessibilityLabel={`Add to ${label}`}
        value={text}
        onChangeText={setText}
        onSubmitEditing={() => add(text.trim())}
        onBlur={() => {
          // Picking a suggestion also takes the focus away.
          if (matches.length === 0) add(text.trim());
        }}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      {matches.map((match) => (
        <SteamPressable key={match} onPress={() => add(match)} style={styles.choice}>
          <Ionicons name="add" size={16} color={Colors.steamBlue} />
          <Text style={styles.value}>{match}</Text>
        </SteamPressable>
      ))}
    </Field>
  );
}

function ProfileEditor({
  profile,
  config,
  options,
  onChange,
}: {
  profile: PcProfile;
  config: PcConfig;
  options: SetupOptions;
  onChange: (profile: PcProfile) => void;
}) {
  const windows = options.platform === 'windows';
  const set = (patch: Partial<PcProfile>) => onChange({ ...profile, ...patch });
  const display =
    options.displays.find((d) => same(d.name, profile.Monitor)) ??
    options.displays.find((d) => overlaps(d.name, profile.Monitor));
  const modes = display?.modes ?? [];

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

  const launches = launchEntries(profile);
  const setLaunches = (entries: LaunchEntry[]) =>
    onChange(
      withIntegration(
        profile,
        'appLauncher',
        'launch',
        entries.map((e) => (e.closeWindowWhenReady || e.windowTitle ? e : e.path))
      )
    );
  const controlled = config.Displays.some((d) => overlaps(d.Name, profile.Monitor));

  return (
    <>
      <Input label="Profile Name" value={profile.Name} onChange={(Name) => set({ Name })} />
      {profile.IsDefault ? null : (
        <Toggle
          label="Enabled"
          help="A disabled profile keeps its settings, but cannot be switched to."
          value={!profile.Disabled}
          onChange={(on) => set({ Disabled: !on })}
        />
      )}
      <Select
        label="Target Display"
        value={profile.Monitor}
        choices={withSaved(options.displays.map((d) => d.name), profile.Monitor)}
        onChange={(Monitor) => set({ Monitor })}
      />
      {controlled ? (
        <Toggle
          label="Turn it off when leaving this profile or powering down"
          value={profile.PowerOffDisplayOnExit}
          onChange={(PowerOffDisplayOnExit) => set({ PowerOffDisplayOnExit })}
        />
      ) : null}
      <Select
        label="Target Audio Device"
        value={profile.Audio}
        choices={withSaved(options.audioDevices, profile.Audio)}
        onChange={(Audio) => set({ Audio })}
      />
      <Select
        label="Resolution"
        value={resolution}
        choices={[...resolutions].map(([value, label]) => ({ value, label }))}
        onChange={(value) => {
          const [Width, Height] = value.split('x').map(Number);
          const offered = modes.filter(([w, h]) => w === Width && h === Height).map((m) => m[2]);
          const RefreshRate =
            offered.length === 0 || offered.includes(profile.RefreshRate) ? profile.RefreshRate : Math.max(...offered);
          set({ Width, Height, RefreshRate });
        }}
      />
      <Select
        label="Refresh Rate"
        value={profile.RefreshRate}
        choices={[
          { value: 0, label: 'Keep Current' },
          ...[...rates].sort((a, b) => b - a).map((r) => ({ value: r, label: `${r} Hz` })),
        ]}
        onChange={(RefreshRate) => set({ RefreshRate })}
      />
      <Select label="HDR Mode" value={profile.Hdr} choices={HDR} onChange={(Hdr) => set({ Hdr })} />
      {windows ? (
        <>
          <Select
            label="Console Environment Mode"
            value={profile.ConsoleEnvironmentMode || 'off'}
            choices={CONSOLE_MODES}
            onChange={(ConsoleEnvironmentMode) => set({ ConsoleEnvironmentMode })}
          />
          <ItemList
            label="Close Apps"
            items={profile.CloseApps ?? []}
            suggestions={options.apps}
            placeholder="Process name"
            onChange={(CloseApps) => set({ CloseApps })}
          />
        </>
      ) : (
        <Toggle
          label="Switch to Steam Game Mode"
          value={Boolean(integration(profile, 'gameMode')[findKey(integration(profile, 'gameMode'), 'enabled')])}
          onChange={(on) => onChange(withIntegration(profile, 'gameMode', 'enabled', on))}
        />
      )}
      <ItemList
        label="Launch Apps"
        items={launches.map((l) => l.path)}
        suggestions={options.apps}
        placeholder="Program path or name"
        onChange={(paths) => setLaunches(paths.map((path) => launches.find((l) => l.path === path) ?? { path }))}
      />
      {windows
        ? launches.map((entry) => (
            <Toggle
              key={entry.path}
              label={`Close ${entry.path} window when ready (keep in tray)`}
              value={Boolean(entry.closeWindowWhenReady)}
              onChange={(on) =>
                setLaunches(launches.map((l) => (l === entry ? { ...l, closeWindowWhenReady: on } : l)))
              }
            />
          ))
        : null}
    </>
  );
}

type Server = ConstructorParameters<typeof RoomAgentClient>[0];

export default function SetupScreen() {
  const { settingsLoaded, activeServerId, servers, updateSetting } = usePCRemote();
  const server = servers.find((s) => s.id === activeServerId);
  if (!settingsLoaded) return null;
  if (!server) return <Redirect href="/" />;
  return (
    <SetupForm
      key={activeServerId}
      server={server}
      onToken={(token) => updateSetting('bearerToken', token)}
    />
  );
}

function SetupForm({ server, onToken }: { server: Server; onToken: (token: string) => void }) {
  const insets = useSafeAreaInsets();
  const [config, setConfig] = useState<PcConfig | null>(null);
  const [options, setOptions] = useState<SetupOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const [working, setWorking] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [openProfile, setOpenProfile] = useState<number | null>(null);
  const [openDisplay, setOpenDisplay] = useState<string | null>(null);
  const [inputLabels, setInputLabels] = useState<Record<string, Choice<string>[]>>({});
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [reloads, setReloads] = useState(0);

  // Read once per load, so that polling never overwrites what is being edited.
  const client = useMemo(() => new RoomAgentClient(server), [server]);
  useEffect(() => {
    let cancelled = false;
    Promise.all([client.fetchConfig(), client.fetchSetupOptions()])
      .then(([loaded, found]) => {
        if (cancelled) return;
        setConfig(loaded);
        setOptions(found);
        setLoadError(null);
        setDirty(false);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
    // A new token alone must not discard what is being edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloads]);

  if (!config || !options) {
    return (
      <View style={[styles.scroll, styles.loading]}>
        <Text style={styles.value}>{loadError ?? 'Loading…'}</Text>
        {loadError ? <Action label="Try Again" icon="refresh" onPress={() => setReloads(reloads + 1)} /> : null}
      </View>
    );
  }

  const windows = options.platform === 'windows';
  const set = (patch: Partial<PcConfig>) => {
    setConfig({ ...config, ...patch });
    setDirty(true);
  };
  const setProfiles = (Profiles: PcProfile[]) => set({ Profiles });

  const run = async (progress: string, action: () => Promise<string>) => {
    setWorking(true);
    setStatus({ text: progress });
    try {
      setStatus({ text: await action() });
    } catch (err) {
      setStatus({ text: messageOf(err), error: true });
    } finally {
      setWorking(false);
    }
  };

  const save = () =>
    void run('Saving…', async () => {
      await client.saveConfig(config);
      setReloads((n) => n + 1);
      return 'Configuration saved and applied.';
    });

  const addProfile = () => {
    const taken = new Set(config.Profiles.map((p) => p.Id));
    let n = config.Profiles.length + 1;
    while (taken.has(`profile-${n}`)) n++;
    setOpenProfile(config.Profiles.length);
    setProfiles([
      ...config.Profiles,
      {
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
      },
    ]);
  };

  const removeProfile = (index: number) => {
    const rest = config.Profiles.filter((_, i) => i !== index);
    if (!rest.some((p) => p.IsDefault)) rest[0] = { ...rest[0], IsDefault: true, Disabled: false };
    setOpenProfile(null);
    setProfiles(rest);
  };

  const trigger = config.XboxReceiverTriggerEnabled ? config.ControllerTriggerProfileId : NO_TRIGGER;

  return (
    <View style={styles.scroll}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingLeft: 14 + insets.left, paddingRight: 14 + insets.right },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.container}>
          <Section title="ROOM PROFILES">
            {config.Profiles.map((profile, index) => (
              <View key={profile.Id} style={styles.group}>
                <Action
                  label={
                    profile.IsDefault
                      ? `${profile.Name} (default)`
                      : profile.Disabled
                        ? `${profile.Name} (disabled)`
                        : profile.Name
                  }
                  icon={openProfile === index ? 'chevron-down' : 'chevron-forward'}
                  onPress={() => setOpenProfile(openProfile === index ? null : index)}
                />
                {openProfile === index ? (
                  <>
                    <ProfileEditor
                      profile={profile}
                      config={config}
                      options={options}
                      onChange={(next) => setProfiles(config.Profiles.map((p, i) => (i === index ? next : p)))}
                    />
                    <Action
                      label="Activate"
                      icon="play"
                      disabled={working || dirty || profile.Disabled}
                      onPress={() =>
                        void run(`Activating ${profile.Name}…`, async () => {
                          await client.switchMode(profile.Id);
                          return `Activated ${profile.Name}.`;
                        })
                      }
                    />
                    <Action
                      label="Set Default"
                      icon="star-outline"
                      disabled={profile.IsDefault}
                      onPress={() =>
                        setProfiles(
                          config.Profiles.map((p, i) => ({
                            ...p,
                            IsDefault: i === index,
                            Disabled: i === index ? false : p.Disabled,
                          }))
                        )
                      }
                    />
                    <Action
                      label="Delete"
                      icon="trash-outline"
                      danger
                      disabled={config.Profiles.length <= 1}
                      onPress={() => removeProfile(index)}
                    />
                  </>
                ) : null}
              </View>
            ))}
            <Action label="Add Profile" icon="add" onPress={addProfile} />
          </Section>

          <Section title="DISPLAYS">
            {options.displays.map((entry) => {
              const tv = config.Displays.find((d) => same(d.Name, entry.name));
              const open = openDisplay === entry.name;
              const update = (patch: Partial<PcDisplayControl>) =>
                set({ Displays: config.Displays.map((d) => (d === tv ? { ...d, ...patch } : d)) });
              const inputs = tv
                ? (inputLabels[tv.Id] ??
                  [1, 2, 3, 4].map((n) => ({ value: `HDMI_${n}`, label: `HDMI ${n}` })))
                : [];
              const state = !entry.connected ? 'not detected' : entry.active ? 'in use' : 'connected';
              return (
                <View key={entry.name} style={styles.group}>
                  <Action
                    label={`${entry.name}${tv ? ' • LG' : ''} (${state})`}
                    icon={open ? 'chevron-down' : 'chevron-forward'}
                    onPress={() => setOpenDisplay(open ? null : entry.name)}
                  />
                  {open ? (
                    <>
                      <Select
                        label="Network Control"
                        help="Lets Cerberus power this display on and off, change its volume and select this PC's input."
                        value={tv?.Control ?? ''}
                        choices={[
                          { value: '', label: 'None' },
                          { value: 'lg', label: 'LG webOS TV' },
                        ]}
                        onChange={(Control) => {
                          if (!Control) set({ Displays: config.Displays.filter((d) => d !== tv) });
                          else if (!tv) {
                            set({
                              Displays: [
                                ...config.Displays,
                                {
                                  Id: slug(entry.name) || 'display',
                                  Name: entry.name,
                                  Control,
                                  Host: '',
                                  MacAddress: '',
                                  ClientKey: '',
                                  Input: 'HDMI_1',
                                },
                              ],
                            });
                          }
                        }}
                      />
                      {tv ? (
                        <>
                          <Input
                            label="IP Address"
                            help="Give the TV a fixed address in your router so it does not change. On the TV, also turn on General > Devices > External Devices > TV On With Mobile (names vary by model)."
                            value={tv.Host}
                            placeholder="192.168.1.50"
                            onChange={(Host) => update({ Host: Host.trim() })}
                          />
                          <Input
                            label="MAC Address"
                            help="Used to wake the TV. Pairing fills this in."
                            value={tv.MacAddress}
                            placeholder="Filled in by pairing"
                            onChange={(MacAddress) => update({ MacAddress })}
                          />
                          <Select
                            label="This PC's HDMI Input"
                            value={tv.Input}
                            choices={inputs}
                            onChange={(Input) => update({ Input })}
                          />
                          <Field label="Pairing">
                            <Text style={styles.value}>{tv.ClientKey ? 'Paired.' : 'Not paired.'}</Text>
                          </Field>
                          <Action
                            label="Pair"
                            icon="link"
                            disabled={working || !tv.Host}
                            onPress={() =>
                              void run('Accept the prompt on the TV with its remote…', async () => {
                                const pairing = await client.pairTv(tv);
                                update({
                                  ClientKey: pairing.clientKey,
                                  MacAddress: pairing.macAddress || tv.MacAddress,
                                });
                                if (pairing.inputs.length > 0) {
                                  setInputLabels((known) => ({
                                    ...known,
                                    [tv.Id]: pairing.inputs.map((i) => ({ value: i.id, label: i.label })),
                                  }));
                                }
                                return "Paired. Choose this PC's input, then Save.";
                              })
                            }
                          />
                          <Action
                            label="Turn On & Switch Input"
                            icon="power"
                            disabled={working || !tv.ClientKey}
                            onPress={() =>
                              void run('Turning the TV on…', async () => {
                                await client.testTv(tv, true);
                                return 'The TV is on and showing the chosen input.';
                              })
                            }
                          />
                          <Action
                            label="Turn Off"
                            icon="power-outline"
                            disabled={working || !tv.ClientKey}
                            onPress={() =>
                              void run('Turning the TV off…', async () => {
                                await client.testTv(tv, false);
                                return 'Sent power off.';
                              })
                            }
                          />
                        </>
                      ) : null}
                    </>
                  ) : null}
                </View>
              );
            })}
          </Section>

          <Section title="NETWORK & TRIGGERS">
            <NumberInput
              label="Web Port"
              help="After changing it, change the port in this app's Settings too."
              value={config.Port}
              onChange={(Port) => set({ Port })}
            />
            <Select
              label="Controller Trigger Profile"
              help={
                windows
                  ? 'Profile activated automatically when an Xbox controller connects.'
                  : 'Profile activated automatically when a controller connects, unless a Steam game is running.'
              }
              value={trigger}
              choices={[
                { value: NO_TRIGGER, label: 'Disabled' },
                ...config.Profiles.filter((p) => !p.Disabled || p.Id === trigger).map((p) => ({
                  value: p.Id,
                  label: p.Disabled ? `${p.Name} (disabled)` : p.Name,
                })),
              ]}
              onChange={(id) =>
                set({ ControllerTriggerProfileId: id, XboxReceiverTriggerEnabled: id !== NO_TRIGGER })
              }
            />
          </Section>

          <Section title={windows ? 'DISPLAY & CONSOLE ENVIRONMENT' : 'DISPLAY'}>
            <NumberInput
              label="Display Settle Delay (ms)"
              help="Delay after switching to a non-default display before running Launch Apps (0–30000)."
              value={config.DisplaySettleDelayMs}
              onChange={(DisplaySettleDelayMs) => set({ DisplaySettleDelayMs })}
            />
            {windows ? (
              <>
                <Toggle
                  label="Run Launch Apps on Console Environment Switch"
                  value={config.RunIntegrationsOnConsoleEnvironmentSwitch}
                  onChange={(RunIntegrationsOnConsoleEnvironmentSwitch) =>
                    set({ RunIntegrationsOnConsoleEnvironmentSwitch })
                  }
                />
                <Select
                  label="GameStream Console Mode"
                  value={config.StreamingConsoleEnvironmentMode ?? ''}
                  choices={STREAMING_MODES}
                  onChange={(StreamingConsoleEnvironmentMode) => set({ StreamingConsoleEnvironmentMode })}
                />
                <Toggle
                  label="Auto-detect GameStream start and end"
                  value={config.StreamingAutoDetectEnabled}
                  onChange={(StreamingAutoDetectEnabled) => set({ StreamingAutoDetectEnabled })}
                />
                <Toggle
                  label="Revert Console Environment when GameStream ends"
                  value={config.StreamingRevertConsoleEnvironmentOnEnd}
                  onChange={(StreamingRevertConsoleEnvironmentOnEnd) =>
                    set({ StreamingRevertConsoleEnvironmentOnEnd })
                  }
                />
              </>
            ) : null}
          </Section>

          {windows ? (
            <>
              <Section title="POWER & IDLE SAFEGUARDS">
                <NumberInput
                  label="Wake Guard (seconds)"
                  help="After waking in a non-default profile, revert if no request arrives in this time (0 = off)."
                  value={config.WakeGuardSeconds}
                  onChange={(WakeGuardSeconds) => set({ WakeGuardSeconds })}
                />
                <NumberInput
                  label="Idle Revert Timeout (minutes)"
                  help="Minutes without input before reverting to the default profile (0 = off)."
                  value={config.IdleRevertMinutes}
                  onChange={(IdleRevertMinutes) => set({ IdleRevertMinutes })}
                />
                <Toggle
                  label="Sleep PC after idle revert"
                  value={config.IdleSleepAfterRevert}
                  onChange={(IdleSleepAfterRevert) => set({ IdleSleepAfterRevert })}
                />
              </Section>
              <Section title="STEAM INTEGRATION">
                <Input label="Steam Executable Path" value={config.SteamPath} onChange={(SteamPath) => set({ SteamPath })} />
                <Select
                  label="Steam Close Mode"
                  value={config.SteamCloseMode}
                  choices={STEAM_CLOSE}
                  onChange={(SteamCloseMode) => set({ SteamCloseMode })}
                />
              </Section>
              <Section title="UPDATES">
                <Select
                  label="Update Channel"
                  value={config.UpdateChannel}
                  choices={CHANNELS}
                  onChange={(UpdateChannel) => set({ UpdateChannel })}
                />
                <Toggle
                  label="Check for updates automatically"
                  value={config.CheckForUpdatesOnStartup}
                  onChange={(CheckForUpdatesOnStartup) => set({ CheckForUpdatesOnStartup })}
                />
              </Section>
            </>
          ) : null}

          <Section title="APP SHORTCUTS">
            <Input
              label="Shortcut Folder"
              help="Leave blank to use the Desktop folder."
              value={config.ShortcutsDirectory}
              onChange={(ShortcutsDirectory) => set({ ShortcutsDirectory })}
            />
          </Section>

          <Section title="ACCESS PASSWORD">
            <Input label="Current Password" secure value={currentPassword} onChange={setCurrentPassword} />
            <Input label="New Password" secure value={newPassword} onChange={setNewPassword} />
            <Action
              label="Change Password"
              icon="key-outline"
              disabled={working || !currentPassword || !newPassword}
              onPress={() =>
                void run('Changing the password…', async () => {
                  onToken(await client.changePassword(currentPassword, newPassword));
                  setCurrentPassword('');
                  setNewPassword('');
                  return 'Password changed. Other devices must sign in again.';
                })
              }
            />
            <Action
              label="Revoke Other Devices"
              icon="log-out-outline"
              danger
              disabled={working}
              onPress={() =>
                void run('Revoking…', async () => {
                  onToken(await client.revokeDevices());
                  return 'Other devices must sign in again.';
                })
              }
            />
          </Section>
        </View>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: 10 + insets.bottom }]}>
        {status ? (
          <Text style={[styles.status, status.error && styles.statusError]}>{status.text}</Text>
        ) : null}
        <View style={styles.footerRow}>
          <Action label="Reload" icon="refresh" disabled={working} onPress={() => setReloads(reloads + 1)} />
          <Action label="Save" icon="save-outline" disabled={working || !dirty} onPress={save} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: Colors.bg },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  scrollContent: { paddingVertical: 14, alignItems: 'center' },
  container: { width: '100%', maxWidth: 560, gap: 18, paddingBottom: 16 },
  section: { gap: 8 },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: Colors.textSecondary,
    paddingHorizontal: 2,
  },
  card: { borderRadius: Radii.md },
  group: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  field: { paddingHorizontal: 14, paddingVertical: 10, gap: 4 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: Colors.textSecondary },
  help: { fontSize: 12, color: Colors.textMuted },
  input: { fontSize: 14, color: Colors.textBright, paddingVertical: 4 },
  value: { fontSize: 14, color: Colors.text },
  grow: { flex: 1 },
  selectValue: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  actionText: { fontSize: 14, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  footer: { borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.chrome, paddingHorizontal: 14, paddingTop: 8 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', gap: 24 },
  status: { fontSize: 12, textAlign: 'center', color: Colors.steamGreenBright },
  statusError: { color: Colors.red },
});
