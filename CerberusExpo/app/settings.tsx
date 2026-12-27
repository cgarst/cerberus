import React, { useState } from 'react';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { getServerLabel, isBroadcastSeconds, LaunchScreen, ServerProfile } from '../src/state/storage';
import { useConfigBackup } from '../src/state/useConfigBackup';
import { usePCRemote } from '../src/state/usePCRemote';
import { confirm } from '../src/ui/dialogs';
import { ButtonRow, FieldRow, Form, NavRow, PickerRow, Section, ToggleRow } from '../src/ui/Form';

export default function SettingsScreen() {
  const vm = usePCRemote();
  const router = useRouter();
  if (!vm.settingsLoaded) return null;

  const open = (id: string) => router.push({ pathname: '/pc', params: { id } });
  const remove = async (server: ServerProfile) => {
    const message = `Remove ${getServerLabel(server)} and its saved sign-in from this device?`;
    if (await confirm('Remove PC', message, 'Remove')) vm.removeServer(server.id);
  };
  // The web page is served by its PC: there is nothing to wake, message or back up.
  const native = Platform.OS !== 'web';

  return (
    <Form>
      <Section title="PCs">
        {vm.servers.map((server) => (
          <NavRow
            key={server.id}
            title={getServerLabel(server)}
            onPress={() => open(server.id)}
            onRemove={vm.servers.length > 1 ? () => void remove(server) : undefined}
          />
        ))}
        <ButtonRow title="Add PC" icon="plus" onPress={() => open(vm.addServer())} />
      </Section>
      {native ? (
        <Section title="Startup">
          <PickerRow
            title="Open To"
            value={vm.launchScreen}
            options={[
              { id: 'last-pc', label: 'Last PC' },
              { id: 'manage-pcs', label: 'Manage PCs' },
            ]}
            onChange={(id) => vm.updateSetting('launchScreen', id as LaunchScreen)}
          />
        </Section>
      ) : null}
      <Section title="Display">
        {native ? (
          <ToggleRow
            title="Keep Display On"
            value={vm.keepDisplayOn}
            onChange={(value) => vm.updateSetting('keepDisplayOn', value)}
          />
        ) : null}
        <ToggleRow title="Show Power Buttons" value={vm.showPower} onChange={(value) => vm.updateSetting('showPower', value)} />
      </Section>
      {native ? <Broadcast /> : null}
      {native ? <Backup /> : null}
      <Section title="Testing">
        <ToggleRow title="Demo Mode (Simulated PC)" value={vm.isDemoMode} onChange={(value) => vm.updateSetting('isDemoMode', value)} />
      </Section>
    </Form>
  );
}

function Broadcast() {
  const vm = usePCRemote();
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Section title="Broadcast" footer="How long a broadcast message stays on screen, from 3 to 300 seconds.">
      <FieldRow
        label="Duration in seconds"
        placeholder="10"
        keyboard="number-pad"
        value={typed ?? String(vm.broadcastSeconds)}
        onChange={(text) => {
          setTyped(text);
          const seconds = Number(text);
          if (isBroadcastSeconds(seconds)) vm.updateSetting('broadcastSeconds', seconds);
        }}
        onBlur={() => setTyped(null)}
      />
    </Section>
  );
}

function Backup() {
  const { backUp, restore } = useConfigBackup(() => {});
  return (
    <Section title="Backup" footer="Sign-ins are not included in backup files.">
      <ButtonRow title="Back Up to File" icon="square.and.arrow.up" onPress={() => void backUp()} />
      <ButtonRow title="Restore from File" icon="square.and.arrow.down" onPress={() => void restore()} />
    </Section>
  );
}
