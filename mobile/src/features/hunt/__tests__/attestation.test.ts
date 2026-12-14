import { requestHash } from '../attestation';

jest.mock('@expo/app-integrity', () => ({}));
jest.mock('@/api/endpoints', () => ({ api: {}, USE_MOCK_API: true }));

// Jest runs in Node: its crypto stands in for expo-crypto.
type NodeCrypto = { createHash(alg: string): { update(d: Uint8Array | string): { digest(enc: 'hex'): string } } };
const { createHash } = jest.requireActual<NodeCrypto>('crypto');
const nodeSha256 = async (input: Uint8Array | string) => createHash('sha256').update(input).digest('hex');

describe('requestHash', () => {
  // The same vector is checked on the server (server/test/anti-cheat.test.ts): the two must agree,
  // or no upload would ever verify.
  it('matches the server for a known photo and word', async () => {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9]);
    expect(await requestHash(photo, '11111111-2222-3333-4444-555555555555', nodeSha256)).toBe(
      'f00a71da85452583defa7cb12e79e8566cc6198dec38f5e9fa9e61a1cea4fbe0',
    );
  });
});
