# ServiceBuddy Field

The shared native field companion for ServiceBuddy organizations. It uses the same Supabase account, organization-scoped leads, visits, quote calendar, and room scans as the web workspace.

## Local setup

Copy `.env.example` to `.env.local` and fill in the existing dashboard's public Supabase URL and anonymous key. Then run:

```bash
npm install
npm run typecheck
npx expo run:ios
```

Background location requires a native development or release build. It does not run in Expo Go.

The `minimatch` override keeps Expo fingerprint tooling on the patched 11.x
release while upstream still requests 10.x. Keep `node ../scripts/audit-mobile.mjs`
passing when refreshing dependencies; do not bypass the dependency audit.

## Room scanning

The quote workspace can create a private 20-minute room-scan session. Opening
the QR code or deep link launches this app's native RoomPlan capture flow on a
LiDAR-equipped iPhone or iPad running iOS 16 or later. The app uploads the USDZ
model and floor-plan preview directly to private Supabase storage, then saves
the measured room to its quote. RoomPlan is a native module and does not run in
Expo Go; use an EAS development, preview, or production build.

## Location behavior

- A teammate must tap **Start shift** and approve the operating system prompts.
- The app sends a fresh fix after meaningful movement while the shift is active.
- The native Field map refreshes opted-in teammate positions every 15 seconds for administrators and shows each reading's age and accuracy.
- The server stores only the latest position, not a route history.
- **End shift** clears the position from the company map.
- Signing out also ends an active shift.

## TestFlight release

1. Sign in with the Expo account that owns the existing ServiceBuddy Field EAS project: `npx eas-cli login`.
2. Link the project: `npx eas-cli init`.
3. Add the three public environment values to the EAS project.
4. Run `npm run build:ios` and then `npm run submit:ios`.
5. In App Store Connect, add the build to a TestFlight group and enable a public link.
6. Set `NEXT_PUBLIC_IOS_APP_URL` on the Vercel dashboard project to that TestFlight link and redeploy.

The permanent installation page is `https://servicebuddy-ui.vercel.app/mobile`.
