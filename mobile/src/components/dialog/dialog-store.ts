import type { ActionSheetItem } from '@/components/action-sheet';

/**
 * The app's own dialogs, in place of the system `Alert`. Callers can be plain functions (mutation
 * `onError`s, the safety menu), so this is a module-level store that `DialogHost` (mounted once in the
 * root layout) renders. One dialog shows at a time; others wait in line, so a chain like
 * menu → "Block alex?" → "Couldn't block" plays one after another.
 */

export type DialogButton = {
  text: string;
  /** `cancel` sits last and is what a backdrop tap or Android back does; `destructive` is red. */
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

export type AlertOptions = {
  /** Close on a backdrop tap / Android back. Defaults to true when there is a cancel button. */
  cancelable?: boolean;
  /** Runs when the dialog closes without a button press. */
  onDismiss?: () => void;
};

export type DialogEntry =
  | {
      kind: 'alert';
      id: number;
      title: string;
      message?: string;
      /** Empty: the host shows a single "OK". */
      buttons: DialogButton[];
      cancelable: boolean;
      onDismiss?: () => void;
    }
  | { kind: 'menu'; id: number; title: string; items: ActionSheetItem[] };

export type DialogState = {
  current: DialogEntry | null;
  /** The current dialog is animating out; its action runs once that finishes. */
  closing: boolean;
};

let state: DialogState = { current: null, closing: false };
let queue: DialogEntry[] = [];
let pendingAction: (() => void) | undefined;
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: DialogState) {
  state = next;
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getState(): DialogState {
  return state;
}

type NewEntry =
  | Omit<Extract<DialogEntry, { kind: 'alert' }>, 'id'>
  | Omit<Extract<DialogEntry, { kind: 'menu' }>, 'id'>;

function show(entry: NewEntry) {
  const withId = { ...entry, id: nextId++ } as DialogEntry;
  if (state.current) queue.push(withId);
  else set({ current: withId, closing: false });
}

/** A message or confirmation as a centred card. */
export function showAlert(title: string, message?: string, buttons: DialogButton[] = [], options: AlertOptions = {}) {
  const hasCancel = buttons.some((b) => b.style === 'cancel');
  show({
    kind: 'alert',
    title,
    message,
    buttons,
    cancelable: options.cancelable ?? (hasCancel || buttons.length === 0),
    onDismiss: options.onDismiss,
  });
}

/** A list of options as a bottom sheet; a Cancel button is added. */
export function showMenu({ title, items }: { title: string; items: ActionSheetItem[] }) {
  show({ kind: 'menu', title, items });
}

/** Start closing the current dialog; `action` runs once it has gone. Ignored while already closing. */
export function close(action?: () => void) {
  if (!state.current || state.closing) return;
  pendingAction = action;
  set({ current: state.current, closing: true });
}

/** A backdrop tap or Android back: the cancel button's action, or `onDismiss`, if the dialog allows it. */
export function dismiss() {
  const entry = state.current;
  if (!entry || state.closing) return;
  if (entry.kind === 'menu') return close();
  if (!entry.cancelable) return;
  const cancel = entry.buttons.find((b) => b.style === 'cancel');
  close(cancel ? cancel.onPress : entry.onDismiss);
}

/** Called by the host when the close animation ends: shows the next dialog, then runs the action. */
export function finishClose() {
  if (!state.closing) return;
  const action = pendingAction;
  pendingAction = undefined;
  set({ current: queue.shift() ?? null, closing: false });
  action?.();
}

/** Tests only. */
export function resetDialogs() {
  state = { current: null, closing: false };
  queue = [];
  pendingAction = undefined;
}
