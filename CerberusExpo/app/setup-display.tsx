import React from 'react';
import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import type { PcDisplayControl } from '../src/api/setupModels';
import { lightingFor, lightingProviders, withLighting } from '../src/setup/lighting';
import { ChoiceRow, same, SetupButtons, StatusSection } from '../src/setup/rows';
import { useSetupDraft } from '../src/state/useSetupDraft';
import { ButtonRow, FieldRow, Form, NoteRow, Section } from '../src/ui/Form';

const slug = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** Network control of one of the PC's displays. */
export default function SetupDisplayScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const { config, options, inputs, working, edit, run, learnInputs, reloadOptions } = useSetupDraft();
  if (!config || !options) return <Redirect href="/setup" />;

  const tv = config.Displays.find((d) => same(d.Name, name));
  const providers = lightingProviders(options);
  const lighting = lightingFor(config, options, name);
  const update = (patch: Partial<PcDisplayControl>) =>
    edit((c) => ({ ...c, Displays: c.Displays.map((d) => (same(d.Name, name) ? { ...d, ...patch } : d)) }));
  const setControl = (Control: string) =>
    edit((c) => {
      const others = c.Displays.filter((d) => !same(d.Name, name));
      if (!Control) return { ...c, Displays: others };
      if (others.length < c.Displays.length) return c;
      const added = {
        Id: slug(name) || 'display',
        Name: name,
        Control,
        Host: '',
        MacAddress: '',
        ClientKey: '',
        Input: 'HDMI_1',
      };
      return { ...c, Displays: [...others, added] };
    });

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <SetupButtons at={name} />
      <Form>
        <Section footer="Lets Cerberus power this display on and off, change its volume and select this PC's input.">
          <ChoiceRow
            title="Network Control"
            value={tv?.Control ?? ''}
            choices={[
              { value: '', label: 'None' },
              { value: 'lg', label: 'LG webOS TV' },
            ]}
            onChange={setControl}
          />
        </Section>

        {providers.length > 0 ? (
          <Section title="Lighting" footer="The lights beside this display, used by profiles that sync lights.">
            <ChoiceRow
              title="Lights"
              value={lighting?.id ?? ''}
              choices={[{ value: '', label: 'None' }, ...providers.map((p) => ({ value: p.id, label: p.name }))]}
              onChange={(id) => edit((c) => withLighting(c, options, name, id))}
            />
            {lighting && lighting.connected !== null ? (
              <ButtonRow
                title={lighting.connected ? `Reconnect ${lighting.name}` : `Connect ${lighting.name}`}
                icon="link"
                disabled={working}
                onPress={() =>
                  void run(name, 'Connecting…', async (pc) => {
                    await pc.connectLighting(lighting.id);
                    await reloadOptions();
                    return 'Connected.';
                  })
                }
              />
            ) : null}
          </Section>
        ) : null}

        {tv ? (
          <Section
            title="IP Address"
            footer="Give the TV a fixed address in your router so it does not change. On the TV, also turn on General > Devices > External Devices > TV On With Mobile (names vary by model)."
          >
            <FieldRow
              label="IP Address"
              placeholder="192.168.1.50"
              keyboard="url"
              value={tv.Host}
              onChange={(Host) => update({ Host: Host.trim() })}
            />
          </Section>
        ) : null}
        {tv ? (
          <Section title="MAC Address" footer="Used to wake the TV. Pairing fills this in.">
            <FieldRow
              label="MAC Address"
              placeholder="Filled in by pairing"
              autoCapitalize="characters"
              value={tv.MacAddress}
              onChange={(MacAddress) => update({ MacAddress })}
            />
          </Section>
        ) : null}
        {tv ? (
          <Section title="Pairing">
            <ChoiceRow
              title="This PC's HDMI Input"
              value={tv.Input}
              choices={(inputs[tv.Id] ?? [1, 2, 3, 4].map((n) => ({ id: `HDMI_${n}`, label: `HDMI ${n}` }))).map(
                (i) => ({ value: i.id, label: i.label })
              )}
              onChange={(Input) => update({ Input })}
            />
            <NoteRow text={tv.ClientKey ? 'Paired' : 'Not paired'} />
            <ButtonRow
              title="Pair"
              icon="link"
              disabled={working || !tv.Host}
              onPress={() =>
                void run(name, 'Accept the prompt on the TV with its remote…', async (pc) => {
                  const pairing = await pc.pairTv(tv);
                  update({
                    ClientKey: pairing.clientKey,
                    ...(pairing.macAddress ? { MacAddress: pairing.macAddress } : null),
                  });
                  if (pairing.inputs.length > 0) learnInputs(tv.Id, pairing.inputs);
                  return "Paired. Choose this PC's input, then Save.";
                })
              }
            />
            <ButtonRow
              title="Turn On & Switch Input"
              icon="power"
              disabled={working || !tv.ClientKey}
              onPress={() =>
                void run(name, 'Turning the TV on…', async (pc) => {
                  await pc.testTv(tv, true);
                  return 'The TV is on and showing the chosen input.';
                })
              }
            />
            <ButtonRow
              title="Turn Off"
              icon="moon.fill"
              disabled={working || !tv.ClientKey}
              onPress={() =>
                void run(name, 'Turning the TV off…', async (pc) => {
                  await pc.testTv(tv, false);
                  return 'Sent power off.';
                })
              }
            />
          </Section>
        ) : null}
        <StatusSection at={name} />
      </Form>
    </>
  );
}
