# Arka Android app

This is a lightweight Android WebView app for the Arka web messenger. It loads:

https://arka.nova-f111cb7d.workers.dev/

JavaScript, DOM storage and first-party cookies are enabled so the existing web login/session can work inside the app. HTTPS is required.

## Build with GitHub Actions

Push changes under `android/` to `main`, or open the repository's Actions tab and manually run **Build Arka Android APK**.

When the workflow finishes, open its run and download the artifact named **arka-android-debug-apk**. Extract it to get `app-debug.apk`.

This workflow creates a debug APK for testing. A release APK signed for public distribution needs a signing key and GitHub Actions secrets; do not commit a keystore or passwords to the repository.
