# Deploying Ludo Royale

The game uses a WebSocket, so it needs a host that keeps one Node process running
(Render, Railway, Fly.io or a VPS). Vercel and other serverless hosts will not work.
Use Node 22, and run a single instance.

| Step | Command |
| --- | --- |
| Install | `npm install --legacy-peer-deps` |
| Build | `npm run build` |
| Start | `npm start` (reads `PORT`) |

## Environment variables

Required: `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`,
`JWT_SECRET`, `NEXT_PUBLIC_APP_URL` (the public https address).

Use new, long random values for the secrets. The others in `.env.example` can stay empty
until you connect those services.

## Database

The current Neon database is already set up. For a new one, with the variables exported:

```
npm run db:push
npm run db:guards
npm run db:seed      # needs SEED_SUPER_ADMIN_EMAIL and SEED_SUPER_ADMIN_PASSWORD
```

Admin console: `/admin/login`.

## Android and iOS (later, with Capacitor)

Build the app with `NEXT_PUBLIC_API_BASE` set to the deployed address.

## Android APK

The APK is a shell that opens your deployed game, so deploy first. You need Android Studio (SDK) and Java 21.

```bash
npm run apk -- https://your-domain.com
```

This writes `ludo-royale.apk` in the project folder. It is a **debug** build, fine for showing a client.
For the Play Store, open the `android` folder in Android Studio and use Build > Generate Signed App Bundle.
Keep the signing key safe: updates need the same one.

Changes to the game need only a new deploy. Rebuild the APK when the address, icon or app name changes.

