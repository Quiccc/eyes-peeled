import { useSyncExternalStore } from 'react';

/**
 * Set once the server answers 426: this build is below MIN_APP_VERSION and nothing works until the player
 * updates. It stays set until the app restarts, which installing an update does.
 */
let required = false;
const listeners = new Set<() => void>();

export function setUpdateRequired(): void {
  if (required) return;
  required = true;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isUpdateRequired = () => required;

export function useUpdateRequired(): boolean {
  return useSyncExternalStore(subscribe, isUpdateRequired);
}
