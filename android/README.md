# Pi, Your Personal Ai — Native Android App

This folder holds the standalone native Android app (`com.abhiraj.pipocket`).
It uses the Android system WebView, so it never launches or needs Google Chrome.

## What it does

- Opens `https://pi-pocket-conversation-nook.vercel.app/` full screen, edge to edge,
  with dark cosmic bars (`#07070D`).
- Uses the golden ॐ `Pi` icon from `public/icons/pi-512.png` as the launcher icon.
- Keeps JavaScript, DOM Storage and IndexedDB on. Cache mode is `LOAD_DEFAULT`,
  so web changes on Vercel show on the next load without reinstalling the app.
- Handles the Android Back button: goes back in the web history, then exits.
- Checks the GitHub Release `latest-android-apk` on launch. When a newer
  `versionCode` is published, a golden banner shows inside the app:
  "New Native App Update Available — Tap to Download & Update".
  A tap downloads the APK with Android DownloadManager and opens the native
  Android installer. It never opens a browser.

## Build

```sh
cd android
./gradlew assembleRelease
```

The APK lands in `android/app/build/outputs/apk/release/app-release.apk`.
You can also run the "Build Android APK" workflow on GitHub (Actions tab).
It builds the APK, uploads the artifact `Pi-Your-Personal-Ai-apk`, and updates
the `latest-android-apk` GitHub Release with `Pi-Your-Personal-Ai.apk`.

## Version and update checks

- `versionCode` and `versionName` come from `version.properties` for local builds.
- The workflow passes `-PversionCode=<run number>` and `-PversionName=1.0.<run number>`,
  and writes `versionCode=<n>` and `versionName=<v>` into the release notes.
- The app reads those two lines from the `latest-android-apk` release to know
  when an update is ready.

## Signing

The project includes a release keystore (`app/pi-pocket-release.keystore`) so
every workflow run signs with the same key and updates install over old builds.
To use your own key, add these repository secrets:

- `ANDROID_KEYSTORE_BASE64` — base64 of your `.keystore` file
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

The workflow uses the secrets when they exist, and the built-in keystore otherwise.

## Change the web address

The default address is `https://pi-pocket-conversation-nook.vercel.app/`.
Override it at build time with `-PpiHomeUrl=https://your-site.example/`.
