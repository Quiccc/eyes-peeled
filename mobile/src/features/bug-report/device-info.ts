import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import type { PhotoFile } from '@/api/endpoints';
import type { BugReportRequest } from '@/api/types';
import { currentLocale } from '@/i18n';

/** What a bug report says about the app and device, so a bug can be reproduced. No personal data. */
export type DeviceInfo = Omit<BugReportRequest, 'description'>;

export function deviceInfo(): DeviceInfo {
  const config = Constants.expoConfig;
  const build = Platform.OS === 'android' ? config?.android?.versionCode : config?.ios?.buildNumber;
  return {
    appVersion: config?.version ?? undefined,
    build: build == null ? undefined : String(build),
    platform: Platform.OS,
    // Device.osName on Android can be a build fingerprint, so the platform comes from Platform.OS.
    osVersion: Device.osVersion ?? String(Platform.Version),
    deviceModel: [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || undefined,
    locale: currentLocale(),
  };
}

/** One line for the screen: "1.0.0 (12) · android 17 · Google Pixel 10 · tr". */
export function describeDevice(d: DeviceInfo): string {
  return [
    [d.appVersion, d.build ? `(${d.build})` : null].filter(Boolean).join(' '),
    [d.platform, d.osVersion].filter(Boolean).join(' '),
    d.deviceModel,
    d.locale,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Longest side of a screenshot sent with a bug report (the server caps it at the same size). */
const SCREENSHOT_SIDE = 1600;

/** Shrink a picked screenshot and re-encode it as JPEG; re-encoding drops EXIF metadata, GPS included. */
export async function prepareScreenshot(image: { uri: string; width: number; height: number }): Promise<PhotoFile> {
  const ctx = ImageManipulator.manipulate(image.uri);
  const { width, height } = image;
  if (width > SCREENSHOT_SIDE || height > SCREENSHOT_SIDE) {
    ctx.resize(width >= height ? { width: SCREENSHOT_SIDE, height: null } : { width: null, height: SCREENSHOT_SIDE });
  } else if (!(width > 0 && height > 0)) {
    // The system didn't report a size: just cap the width.
    ctx.resize({ width: SCREENSHOT_SIDE, height: null });
  }
  const rendered = await ctx.renderAsync();
  const result = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  return { uri: result.uri, name: 'screenshot.jpg', type: 'image/jpeg' };
}
