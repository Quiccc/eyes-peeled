import { showAlert, showMenu } from './dialog-store';

export type { AlertOptions, DialogButton } from './dialog-store';
export { DialogHost } from './dialog-host';

/** The app's own dialogs; use these instead of React Native's `Alert`. */
export const dialog = {
  /** A message or confirmation as a centred card. Same arguments as `Alert.alert`. */
  alert: showAlert,
  /** A list of options (each with an icon) as a bottom sheet, with Cancel. */
  menu: showMenu,
};
