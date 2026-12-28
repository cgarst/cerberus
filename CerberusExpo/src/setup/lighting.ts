import type { PcConfig, SetupOptions } from '../api/setupModels';
import { same } from './rows';

export type LightingProvider = NonNullable<SetupOptions['lighting']>[number];

/** What this PC can drive lights with. Services without the list only have Hue Sync, on Windows. */
export function lightingProviders(options: SetupOptions): LightingProvider[] {
  return (
    options.lighting ??
    (options.platform === 'windows' ? [{ id: 'hueSync', name: 'Hue Sync', isDefault: true, connected: null }] : [])
  );
}

const contains = (name: string, part: string) => name.toLowerCase().includes(part.toLowerCase());

/** The saved names that mean this display, matched the way the service matches them. */
function savedNames(config: PcConfig, display: string) {
  const names = Object.keys(config.DisplayLighting ?? {});
  if (!display) return [];
  const exact = names.filter((n) => same(n, display));
  return exact.length ? exact : names.filter((n) => contains(n, display) || contains(display, n));
}

/** The provider driving a display's lights, if it has any. */
export function lightingFor(config: PcConfig, options: SetupOptions, display: string) {
  const names = savedNames(config, display);
  const chosen = names.length === 1 ? config.DisplayLighting![names[0]] : '';
  return lightingProviders(options).find((p) => (chosen ? same(p.id, chosen) : p.isDefault));
}

/** Sets a display's lights to the provider with this id, or to none for ''. */
export function withLighting(config: PcConfig, options: SetupOptions, display: string, id: string): PcConfig {
  const DisplayLighting = { ...config.DisplayLighting };
  for (const name of savedNames(config, display)) if (same(name, display)) delete DisplayLighting[name];
  const fallback = lightingProviders(options).find((p) => p.isDefault);
  // The default needs no entry, and neither does "none" where there is no default.
  if ((fallback?.id ?? '') !== id) DisplayLighting[display] = id || 'none';
  return { ...config, DisplayLighting };
}
