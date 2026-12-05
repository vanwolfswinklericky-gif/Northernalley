# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## App Store reviewer access

Reviewer access is disabled unless `REVIEWER_AUTH_ENABLED=true` is set in the
backend environment. It creates a separate, read-only app session; it does not
authenticate a Privy SDK session or permit wallet signing, payments, profile
changes, or other writes.

Configure these backend environment variables (never commit them):

- `REVIEWER_AUTH_ENABLED=true`
- `REVIEWER_EMAIL` — the dedicated review account email
- `REVIEWER_PASSWORD_HASH` — generated using the command below
- `REVIEWER_USER_ID` — the existing Privy user ID (`did:privy:...`)
- `REVIEWER_WALLET_ADDRESS` — that user's assigned EVM wallet address
- `REVIEWER_JWT_SECRET` — an independent random secret of at least 32 bytes

Generate the signing secret locally with:

```bash
node -p "require('node:crypto').randomBytes(48).toString('base64url')"
```

Generate a password hash in an interactive terminal. Password input is hidden;
use a unique reviewer password (do not reuse a password shared in chat):

```bash
node scripts/generate-reviewer-password-hash.js
```

Copy only the resulting hash into `REVIEWER_PASSWORD_HASH`. On successful
reviewer login the backend maps the configured Privy user and wallet to the
app's user record if needed, and rejects configuration that conflicts with an
existing wallet mapping. The reviewer enters the configured email and password
using **App Review sign in** on the sign-in screen. Sessions expire after eight
hours and are stored in platform secure storage on iOS and Android.

Disable reviewer access by setting `REVIEWER_AUTH_ENABLED=false` and redeploying
the backend. Rotate the reviewer password hash and JWT secret after review.
