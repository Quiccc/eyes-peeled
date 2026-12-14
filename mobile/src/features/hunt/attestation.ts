import * as AppIntegrity from '@expo/app-integrity';
import { CryptoDigestAlgorithm, digest, digestStringAsync } from 'expo-crypto';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { api, USE_MOCK_API } from '@/api/endpoints';
import { getTokens } from '@/auth/token-store';

/**
 * Proof that a photo upload comes from this app on a real device (server/src/services/attestation.ts):
 * a Play Integrity token on Android, an App Attest assertion on iOS. Both are bound to the exact bytes
 * uploaded and the word, through the request hash below; keep it in step with the server's
 * `requestHashFor`.
 *
 * Attestation never blocks an upload here: if the device can't produce one, the photo goes without it
 * and the server decides (ATTESTATION_MODE).
 */

/** Google Cloud project linked to the app in Play Console (App integrity). */
const GCP_PROJECT_NUMBER = process.env.EXPO_PUBLIC_GCP_PROJECT_NUMBER ?? '';

type Sha256Hex = (input: Uint8Array<ArrayBuffer> | string) => Promise<string>;

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

const expoSha256: Sha256Hex = async (input) =>
  typeof input === 'string'
    ? digestStringAsync(CryptoDigestAlgorithm.SHA256, input)
    : toHex(await digest(CryptoDigestAlgorithm.SHA256, input));

/** hex SHA-256 of "<hex SHA-256 of the photo bytes>:<word id>". */
export async function requestHash(photo: Uint8Array<ArrayBuffer>, wordId: string, sha256: Sha256Hex = expoSha256): Promise<string> {
  return sha256(`${await sha256(photo)}:${wordId}`);
}

/** The upload's `attestation` field (JSON), or null when this device couldn't produce one. */
export async function attestUpload(photoUri: string, wordId: string): Promise<string | null> {
  if (USE_MOCK_API || (Platform.OS !== 'android' && Platform.OS !== 'ios')) return null;
  try {
    const hash = await requestHash(await new File(photoUri).bytes(), wordId);
    if (Platform.OS === 'android') return JSON.stringify({ platform: 'android', token: await androidToken(hash) });
    return JSON.stringify({ platform: 'ios', ...(await iosAssertion(hash)) });
  } catch (e) {
    if (__DEV__) console.warn('[attestation] none for this upload:', e);
    return null;
  }
}

/** Get ready ahead of the first photo (Android prepares a token provider, which takes a moment). */
export function warmUpAttestation(): void {
  if (USE_MOCK_API || Platform.OS !== 'android') return;
  prepareAndroid().catch((e: unknown) => {
    if (__DEV__) console.warn('[attestation] Play Integrity not ready:', e);
  });
}

/** After the server refused an iOS key (e.g. the account changed), make a new one on the next upload. */
export async function forgetIosKey(): Promise<void> {
  const key = storageKey();
  if (key) await SecureStore.deleteItemAsync(key);
}

const errorCode = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '');

// ---- Android: Play Integrity (standard requests) ---------------------------------------

let prepared: Promise<void> | null = null;

function prepareAndroid(): Promise<void> {
  if (!GCP_PROJECT_NUMBER) return Promise.reject(new Error('EXPO_PUBLIC_GCP_PROJECT_NUMBER is not set'));
  prepared ??= AppIntegrity.prepareIntegrityTokenProviderAsync(GCP_PROJECT_NUMBER).catch((e: unknown) => {
    prepared = null; // try again next time
    throw e;
  });
  return prepared;
}

async function androidToken(hash: string): Promise<string> {
  await prepareAndroid();
  try {
    return await AppIntegrity.requestIntegrityCheckAsync(hash);
  } catch (e) {
    // The provider expires now and then: prepare a new one and ask once more.
    if (errorCode(e) !== 'ERR_APP_INTEGRITY_PROVIDER_INVALID') throw e;
    prepared = null;
    await prepareAndroid();
    return AppIntegrity.requestIntegrityCheckAsync(hash);
  }
}

// ---- iOS: App Attest ------------------------------------------------------------------

/** The player's id, from the access token: a key is registered for one player. */
function currentUserId(): string | null {
  const token = getTokens()?.accessToken;
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { sub?: unknown };
    return typeof json.sub === 'string' ? json.sub : null;
  } catch {
    return null;
  }
}

/** SecureStore keys allow letters, digits, ".", "-" and "_": a user id fits. */
function storageKey(): string | null {
  const userId = currentUserId();
  return userId ? `appAttestKey.${userId}` : null;
}

async function registerKey(storeAs: string): Promise<string> {
  const keyId = await AppIntegrity.generateKeyAsync();
  const { challenge } = await api.attestChallenge();
  let attestation: string;
  try {
    attestation = await AppIntegrity.attestKeyAsync(keyId, challenge);
  } catch (e) {
    // Apple's server was busy: the same key may be attested again.
    if (errorCode(e) !== 'ERR_APP_INTEGRITY_SERVER_UNAVAILABLE') throw e;
    attestation = await AppIntegrity.attestKeyAsync(keyId, challenge);
  }
  await api.registerAttestKey({ keyId, attestation, challenge });
  await SecureStore.setItemAsync(storeAs, keyId);
  return keyId;
}

async function iosAssertion(hash: string): Promise<{ keyId: string; assertion: string }> {
  if (!AppIntegrity.isSupported) throw new Error('App Attest is not supported on this device');
  const storeAs = storageKey();
  if (!storeAs) throw new Error('not signed in');
  let keyId = (await SecureStore.getItemAsync(storeAs)) ?? (await registerKey(storeAs));
  try {
    return { keyId, assertion: await AppIntegrity.generateAssertionAsync(keyId, hash) };
  } catch (e) {
    // App Attest keys don't survive a reinstall or a restore from backup, but SecureStore can: start over.
    if (errorCode(e) !== 'ERR_APP_INTEGRITY_INVALID_KEY') throw e;
    await SecureStore.deleteItemAsync(storeAs);
    keyId = await registerKey(storeAs);
    return { keyId, assertion: await AppIntegrity.generateAssertionAsync(keyId, hash) };
  }
}
