import { requireOptionalNativeModule } from 'expo-modules-core';

interface LocalNetworkNativeModule {
  requestAccess(): Promise<boolean>;
}

// iOS only; elsewhere there is nothing to ask for.
const nativeModule =
  requireOptionalNativeModule<LocalNetworkNativeModule>('LocalNetwork');

let access: Promise<void> | null = null;

/**
 * Shows the local network prompt if iOS has not asked yet, and settles once it
 * is answered. Await this before reaching the PC, or the first request fails.
 * A refusal settles too, so requests still run and report their own errors.
 */
export function ensureLocalNetworkAccess(): Promise<void> {
  access ??= nativeModule
    ? nativeModule.requestAccess().then(
        () => {},
        () => {}
      )
    : Promise.resolve();
  return access;
}
