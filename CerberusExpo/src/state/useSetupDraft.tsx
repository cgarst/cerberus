/** The PC settings being edited, shared by the setup screen and the pages it opens. */
import React, { createContext, useContext, useRef, useState } from 'react';
import { RoomAgentClient } from '../api/roomAgentClient';
import type { PcConfig, SetupOptions } from '../api/setupModels';
import { usePCRemote } from './usePCRemote';

type Choice = { id: string; label: string };

/** What an action is doing or did, shown where it was started. */
export interface SetupStatus {
  at: string;
  text: string;
  error?: boolean;
}

interface Draft {
  config: PcConfig | null;
  options: SetupOptions | null;
  loadError: string | null;
  status: SetupStatus | null;
  working: boolean;
  dirty: boolean;
  /** HDMI input names learned from pairing, by display id. */
  inputs: Record<string, Choice[]>;
}

const EMPTY: Draft = {
  config: null,
  options: null,
  loadError: null,
  status: null,
  working: false,
  dirty: false,
  inputs: {},
};

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function useDraft() {
  const vm = usePCRemote();
  const server = vm.servers.find((s) => s.id === vm.activeServerId);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  // Answers that arrive after the draft was reopened are dropped.
  const opened = useRef(0);
  const client = () => new RoomAgentClient(server!);
  const patch = (next: Partial<Draft>) => setDraft((d) => ({ ...d, ...next }));

  // Read once per load, so that polling never overwrites what is being edited.
  const load = () => {
    const generation = opened.current;
    const pc = client();
    patch({ loadError: null });
    Promise.all([pc.fetchConfig(), pc.fetchSetupOptions()]).then(
      ([config, options]) => {
        if (generation === opened.current) patch({ config, options, dirty: false });
      },
      (err) => {
        if (generation !== opened.current) return;
        setDraft((d) => ({
          ...d,
          loadError: messageOf(err),
          status: d.config ? { at: 'setup', text: messageOf(err), error: true } : d.status,
        }));
      }
    );
  };

  const run = async (at: string, progress: string, action: (pc: RoomAgentClient) => Promise<string>) => {
    const generation = opened.current;
    const report = (working: boolean, text: string, error?: boolean) => {
      if (generation === opened.current) patch({ working, status: { at, text, error } });
    };
    report(true, progress);
    try {
      report(false, await action(client()));
    } catch (err) {
      report(false, messageOf(err), true);
    }
  };

  return {
    ...draft,
    open: () => {
      opened.current++;
      setDraft(EMPTY);
      load();
    },
    reload: load,
    // Unlike reload, this leaves the settings being edited alone.
    reloadOptions: async () => {
      const generation = opened.current;
      const options = await client().fetchSetupOptions();
      if (generation === opened.current) patch({ options });
    },
    run,
    edit: (change: (config: PcConfig) => PcConfig) =>
      setDraft((d) => (d.config ? { ...d, config: change(d.config), dirty: true } : d)),
    learnInputs: (id: string, choices: Choice[]) => setDraft((d) => ({ ...d, inputs: { ...d.inputs, [id]: choices } })),
    save: (at: string) =>
      void run(at, 'Saving…', async (pc) => {
        await pc.saveConfig(draft.config!);
        load();
        return 'Configuration saved and applied.';
      }),
  };
}

const Context = createContext<ReturnType<typeof useDraft> | null>(null);

export function SetupDraftProvider({ children }: { children: React.ReactNode }) {
  return <Context.Provider value={useDraft()}>{children}</Context.Provider>;
}

export function useSetupDraft() {
  return useContext(Context)!;
}
