# Family Hub Starter

A warm, touch-friendly family life organizer starter app inspired by household dashboard products like Skylight Calendar.

## Production Setup For Family Use

This app now supports Firebase anonymous sign-in and family-scoped syncing.
Each household should use one shared family code so data stays in the same cloud space.

### 1. Configure Firebase

1. Create a Firebase project.
2. Enable Realtime Database.
3. Enable Authentication -> Sign-in method -> Anonymous.
4. Copy `.env.example` to `.env` and fill all `VITE_FIREBASE_*` values.

### 2. Apply database rules

Deploy the rules in `database.rules.json`:

```bash
firebase deploy --only database
```

### 3. Run and choose family code

```bash
npm install
npm run dev
```

On first load, enter a family code (for example `smith-home`).
All family members should use the same code to share data.

The first screen is now a parent setup flow that collects the household name and family code before the dashboard loads.

By default, family code switching is disabled (kid-safe mode).
If you want to change family code from the UI, set:

```bash
VITE_ALLOW_FAMILY_SWITCH=true
```

### 4. Deploy

The GitHub Actions workflow now deploys both Hosting and Realtime Database rules in one run.

## Prevent Environment Mix-ups

The app now namespaces local saved data by Firebase project + database + family code.
This prevents one Firebase project from accidentally loading another project's cached state.

Recommended workflow:

1. Keep `.env` values aligned with the same Firebase project you deploy to.
2. Use one shared family code for all devices in that household.
3. If the UI looks stale after deploy, hard refresh once to clear old PWA assets.

## Free Cloud Messaging (No Billing)

You can use Firebase Cloud Messaging on Spark (free) without enabling billing.

### 1. Turn on Cloud Messaging

1. In Firebase Console, open Project settings -> Cloud Messaging.
2. In Web configuration, generate a Web Push certificate key pair.
3. Copy the public key into `.env` as:

```bash
VITE_FIREBASE_VAPID_KEY=your_public_vapid_key
```

### 2. Register each device

1. Open the app on each phone/laptop.
2. Allow notification permission.
3. Keep the app open for a few seconds so it saves the FCM token.

Tokens are stored under `familyHub/families/<familyCode>/devices/<uid>`.

### 3. Send a manual push (free)

1. Go to Firebase Console -> Messaging.
2. Create a new notification campaign.
3. Choose Web app as target and send a test message.
4. Use a saved device token from Realtime Database for testing.

This gives true cloud push delivery from Firebase without a paid backend.

## Parent Send Alert (No Billing)

The Notifications screen now includes a `Send Family Alert` button.
This sends an alert through Realtime Database to all devices in the same family code.

- Works on Firebase free tier.
- No Cloud Functions required.
- Good for quick family broadcasts like "Dinner in 15 minutes".

## Multi-device Sync Notes

The app now uses isolated collection sync paths for high-change sections (`tasks`, `events`, `lists`, `groceries`, `budget`, and `meals`) to reduce cross-device overwrite conflicts while staying on Firebase free tier.

## Included

- Monthly calendar dashboard
- Daily agenda panel
- Family avatars
- Chores checklist
- Weekly meal plan
- Grocery quick list
- Add-event modal
- Pastel, rounded, tablet-friendly visual style

## Run in GitHub Codespaces

```bash
npm install
npm run dev
```

Open the forwarded local port.

## Build

```bash
npm run build
```

## Suggested next features

- Save data to localStorage
- Add Firebase or Supabase for family accounts
- Add recurring events
- Add drag-and-drop calendar events
- Add family member color filtering
- Add mobile bottom navigation
- Add meal recipe links
- Add shared grocery check-off syncing

## Design direction

Keywords: warm family dashboard, Skylight-style calendar, pastel household organizer, touch-friendly, cozy modern, rounded cards, soft shadows, large readable calendar.
