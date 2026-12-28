/** Rows and helpers shared by the PC setup pages. */
import React from 'react';
import { useSetupDraft } from '../state/useSetupDraft';
import { Colors } from '../theme';
import { FieldRow, NoteRow, PickerRow, Section } from '../ui/Form';
import { HeaderButtons } from '../ui/headerButtons';

export type Choice<T> = { value: T; label: string };

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Profiles find displays by part of their name. */
export const overlaps = (a: string, b: string) =>
  Boolean(a && b) && (a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase()));

/** A menu of values of any plain type. */
export function ChoiceRow<T>({
  title,
  value,
  choices,
  onChange,
}: {
  title: string;
  value: T;
  choices: Choice<T>[];
  onChange: (value: T) => void;
}) {
  // A saved value the PC no longer offers still shows.
  const all = choices.some((c) => c.value === value) ? choices : [...choices, { value, label: String(value) }];
  return (
    <PickerRow
      menu
      title={title}
      value={JSON.stringify(value)}
      options={all.map((c) => ({ id: JSON.stringify(c.value), label: c.label }))}
      onChange={(id) => onChange(JSON.parse(id) as T)}
    />
  );
}

export function NumberRow({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <FieldRow
      labeled
      label={label}
      placeholder="0"
      keyboard="number-pad"
      value={String(value)}
      onChange={(text) => onChange(Number(text.replace(/\D/g, '')))}
    />
  );
}

/** Save and Reload, in the navigation bar of every setup page. */
export function SetupButtons({ at }: { at: string }) {
  const { working, dirty, reload, save } = useSetupDraft();
  return (
    <HeaderButtons
      items={[
        { label: 'Reload', icon: 'arrow.clockwise', disabled: working, onPress: reload },
        { label: 'Save', icon: 'checkmark', disabled: working || !dirty, onPress: () => save(at) },
      ]}
    />
  );
}

/** The outcome of the last action started here. */
export function StatusSection({ at }: { at: string }) {
  const { status } = useSetupDraft();
  if (status?.at !== at) return null;
  return (
    <Section>
      <NoteRow text={status.text} color={status.error ? Colors.red : Colors.steamGreenBright} />
    </Section>
  );
}
