# Store forms and review notes

Taken from the code and the privacy policy on 23 December 2026. If the app starts collecting something new, change this file, the policy and both forms together. Wording in the consoles may differ slightly.

## Play Console: Data safety

- Collects or shares user data: **Yes**
- Encrypted in transit: **Yes** (HTTPS only)
- Users can request deletion: **Yes**, at `https://eyespeeled.app/delete-account`
- Account creation: **OAuth** (Google sign-in; Apple on iOS)

"Shared" leaves out service providers that only work for us (Anthropic, Hostinger, Expo, RevenueCat). Ads are the shared part.

| Data type | Collected | Shared | Required? | Purposes |
|---|---|---|---|---|
| Name (only if Google or Apple passes it on) | Yes | No | Optional | Account management |
| User IDs (account id, username) | Yes | No | Required | App functionality, account management, fraud prevention |
| Purchase history (Premium yes/no) | Yes | No | Optional | App functionality |
| Photos (finds, profile picture, bug screenshots) | Yes | No | Required | App functionality, fraud prevention |
| App interactions (finds, points, streaks, ad views) | Yes | Yes (AdMob) | Required | App functionality, advertising, analytics |
| Other user-generated content (bug reports, report notes) | Yes | No | Optional | App functionality |
| Crash logs and diagnostics (Google Mobile Ads SDK) | Yes | Yes (AdMob) | Required | Advertising, analytics |
| Device or other IDs (advertising ID, push token) | Yes | Yes (advertising ID, AdMob) | Required | App functionality, advertising, fraud prevention |
| Approximate location (AdMob estimates it from the IP address) | Yes | Yes (AdMob) | Required | Advertising |

Not collected: email, precise location, contacts, messages, files, health, browsing. The AdMob rows follow Google's own disclosure for the Mobile Ads SDK: compare with https://developers.google.com/admob/android/privacy/play-data-disclosure before submitting.

## App Store Connect: App Privacy

As published on 25 December 2026. The AdMob rows follow the privacy manifest inside Google Mobile Ads SDK 13.10.0; check it again when that SDK is updated. "Ads" means both Third-Party Advertising and Developer's Advertising or Marketing.

| Data type | Purposes | Linked to the user | Used for tracking |
|---|---|---|---|
| Name | App Functionality | Yes | No |
| Photos or Videos | App Functionality | Yes | No |
| Customer Support (bug reports) | App Functionality | Yes | No |
| Other User Content (notes on player reports) | App Functionality | Yes | No |
| User ID | App Functionality | Yes | No |
| Purchases | App Functionality, Analytics (RevenueCat) | Yes | No |
| Device ID (push token, advertising ID) | App Functionality, Ads, Analytics | Yes | **Yes** |
| Advertising Data | Ads, Analytics | Yes | **Yes** |
| Product Interaction (finds, points, streaks, ad views) | App Functionality, Ads, Analytics | Yes | No |
| Coarse Location (AdMob estimates it from the IP address) | Ads, Analytics | Yes | No |
| Performance Data | Ads, Analytics | No | No |
| Other Diagnostic Data | Ads, Analytics | No | No |
| Crash Data | Analytics | No | No |

Google's manifest doesn't mark Advertising Data as tracking; we say Yes to be on the safe side. Tracking only happens after the player accepts the tracking prompt.

## Content rating (IARC on Play, age rating on the App Store)

- Violence, sexual content, language, drugs, gambling, horror: **None**
- Users interact or share content: **Yes** (photos are shown to friends, usernames and profile pictures to everyone; no chat)
- Reporting and blocking: **Yes**. Moderation: **Yes**
- Shares the user's location with others: **No**
- Digital purchases: **Yes**. Ads: **Yes**
- Unrestricted web access: **No**

## Target audience

- Ages **13 and over** (13–15, 16–17, 18+). Do **not** tick any group under 13: the terms require 13, and the ad setup isn't made for children.
- "Could the store listing appeal to children?": the mascot is a cartoon, so expect the question. The game isn't designed for children under 13.

## Review notes: Google Play

> Sign-in: tap "Continue with Google" and use the account below. It has no 2-step verification.
> Account: `<dedicated Google account>` / `<password>`
>
> How to play: open Today and tap a word. Take a photo of that object with the in-app camera. The photo is checked in a few seconds and scores points. If the object isn't at hand, a rejected photo shows the retry screen.
> The camera is the core of the game, so photos can't be uploaded from the gallery.
> Friends' photos: Friends → Feed. Report or block: ⋯ on a photo or profile. We review reports within 24 hours.
> Delete account: Profile → Delete account.
> Premium (`premium_lifetime`) is a one-time purchase: Profile → Get Premium, or the locked fourth word.

Before submitting: create that Google account, sign in once, pick a username, and add a friend with a find so the feed isn't empty. **Launch day's wipe deletes it**, so recreate it afterwards.

## Review notes: App Store

> Sign-in: Sign in with Apple, using your own Apple Account. No demo account is needed.
>
> How to play: open Today and tap a word. Take a photo of that object with the camera. The photo is checked in a few seconds and scores points.
> Third-party AI (5.1.2(i)): photos are checked by an outside AI service. The app says so and asks for permission before the first photo; without it, the camera doesn't open. The privacy policy, linked from that screen, names the provider.
> User-generated content (1.2): photos are checked automatically before they count, and among players, only friends can see them. Every photo and profile has Report and Block (⋯). We act on reports within 24 hours. Terms with zero tolerance for objectionable content are accepted at sign-in: https://eyespeeled.app/terms. Contact: support@eyespeeled.app.
> Account deletion (5.1.1(v)): Profile → Delete account. It also revokes the Sign in with Apple token.
> In-app purchase: `premium_lifetime`, a non-consumable that removes ads and unlocks a fourth daily word. Restore: Profile → Restore purchases.
> Tracking: the prompt appears right after sign-in, once a username is chosen. The game works the same if it is refused.

The token revocation line is only true once the Apple key is on the server.
