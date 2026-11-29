/** Legal pages linked from the sign-in screen (served from deploy/site/ by Caddy). */
export const TERMS_URL = 'https://eyespeeled.app/terms';
export const PRIVACY_URL = 'https://eyespeeled.app/privacy';

/** The link a player shares to invite friends: opens the app on their profile (deploy/site/add.html otherwise). */
export const inviteUrl = (username: string) => `https://eyespeeled.app/add/${encodeURIComponent(username)}`;
