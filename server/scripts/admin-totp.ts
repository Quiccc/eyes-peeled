/**
 * Make a secret for the admin panel's authenticator code (security-report.md F26).
 *   npm run admin:totp
 * Put the secret in ADMIN_TOTP_SECRET (deploy/.env), add it to an authenticator app by pasting it or
 * opening the otpauth:// link as a QR code, then restart the api. Keep a copy offline: without it, you
 * need shell access to the server to sign in to the panel again.
 */
import { newTotpSecret, totpCode, totpStep, totpUri } from '../src/lib/totp';

const secret = newTotpSecret();
console.log(`ADMIN_TOTP_SECRET=${secret}`);
console.log(`\nAuthenticator link (make a QR code from it, or type the secret in by hand):\n${totpUri(secret, 'admin', 'Eyes Peeled')}`);
console.log(`\nThe code right now should be ${totpCode(secret, totpStep(new Date()))}.`);
