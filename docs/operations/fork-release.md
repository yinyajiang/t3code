# Fork releases

In `yinyajiang/t3code`, open **Actions → Fork Release → Run workflow**. Enter a stable version such as `45.1.0` without the `v`. Leave **Publish** off for a test run. Download the `fork-release-<version>` artifact from the run summary and verify the extracted files with `shasum -a 256 -c SHA256SUMS`.

Test builds can target any combination of platforms. Publishing requires all four targets and a new version. A partial release can leave the updater or SSH installer without the matching files. Selecting **Publish** creates a GitHub release at the selected commit. Pushing a stable tag such as `v45.1.0` builds and publishes all targets automatically. Configure Android signing before pushing a tag.

- The Windows x64 installer embeds the Linux x64 CLI for WSL. This archive is built even for a Windows-only run.
- The CLI option includes Linux x64 and ARM64, macOS ARM64 and Windows x64. It runs the shared Mac and Windows packaging jobs. Only selected installers appear in the final artifact.
- Install the Apple Silicon DMG manually. This workflow uses no Apple Developer ID or notarization. The Windows installer also lacks a publisher signature.
- The Android ARM64 APK uses `com.yinyajiang.t3code` and disables upstream Expo updates. Its version code is the workflow run number. A new run increments it. Rerunning the same run keeps it.

## One-time Android signing setup

For test builds without secrets, the workflow generates a temporary key. Switching keys requires uninstalling the previous APK, which removes its local data. Set up a lasting key before installing a build you want to upgrade in place.

Use a JDK and an authenticated GitHub CLI. Run this once in a private directory outside the repository, then back up the keystore and password separately. Reuse the same key for every release.

```bash
umask 077
keytool -genkeypair -storetype PKCS12 -keystore t3-release.p12 \
  -alias t3 -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=T3 Fork'
openssl base64 -A -in t3-release.p12 | gh secret set FORK_ANDROID_KEYSTORE_BASE64 --repo yinyajiang/t3code
gh secret set FORK_ANDROID_KEYSTORE_PASSWORD --repo yinyajiang/t3code
```

Enter the keystore password at the final prompt. To use an existing key, supply a PKCS12 keystore with alias `t3` and the same password for the keystore and the key.
