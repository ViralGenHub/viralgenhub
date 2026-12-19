export type PushStatus =
  | 'on' // permission granted and the device is registered
  | 'off' // the person turned notifications off in the app
  | 'denied' // blocked in the phone settings
  | 'unavailable' // this build cannot get a push token (Android build without Firebase)
  | 'error'; // permission granted but the token could not be registered

/** Honest one-line state shown under the Notifications row in Settings. Null when nothing needs saying. */
export function pushStatusHint(status: PushStatus): string | null {
  switch (status) {
    case 'unavailable':
      return 'Notifications are not available on this build.';
    case 'denied':
      return 'Notifications are blocked in your phone settings. Turn the switch on to open them.';
    case 'error':
      return 'This phone could not be registered for notifications. Check your connection and try again.';
    default:
      return null;
  }
}
