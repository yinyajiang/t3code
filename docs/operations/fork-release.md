# Fork releases

In `yinyajiang/t3code`, open **Actions → Fork Release → Run workflow**. Enter a stable version such as `2026.12.1` without the `v`. Leave **Publish** off for a test run. Download the `fork-release-<version>` artifact from the run summary and verify the extracted files with `shasum -a 256 -c SHA256SUMS`.

By default, GitHub Actions builds Windows x64, Linux x64/ARM64 CLI, Windows x64 CLI, and Android ARM64, while macOS Apple Silicon (DMG, ZIP, `latest-mac.yml`, and macOS ARM64 CLI) is built locally on a Mac to avoid GitHub's hosted macOS runner queue limits.

## Standard release flow (CI + local Mac)

1. In GitHub Actions, run **Fork Release** with **Windows**, **Android**, **CLI**, and **Publish** checked (leave **mac** unchecked), or push a stable tag such as `v2026.12.1`. Because `mac` is off, CI creates a **draft** GitHub Release `v<version>` containing the Windows, Linux, Android assets and `SHA256SUMS`.
2. On an Apple Silicon Mac with Xcode 26+, Rust, and an authenticated `gh`, check out the exact commit used by CI. Start with a clean working tree and run the following command.

```bash
vp run release:fork:mac --version 2026.12.1 --publish
```

This builds the macOS Apple Silicon DMG, ZIP, `latest-mac.yml`, blockmaps, and `t3-<version>-darwin-arm64.tar.gz` (restoring package manifests afterwards), merges their hashes into the release's `SHA256SUMS`, uploads all macOS assets to `v2026.12.1`, and publishes the draft release. Omit `--publish` to build locally into `release/fork-mac-<version>/` without touching GitHub, or combine `--publish --keep-draft` to upload without publishing. Uploads require a draft with all CI assets and matching checksum entries. Published releases cannot be replaced. Use `--skip-bundle` only for local test builds.

## Notes

- Checking **mac** in `workflow_dispatch` runs the GitHub-hosted `macos-26` packager and publishes directly without a draft when **Publish** is on.
- Test builds (`Publish` off) can target any combination of platforms. Publishing requires Windows, Android, and CLI (plus a new version).
- The Windows x64 installer embeds the Linux x64 CLI for WSL. This archive is built even for a Windows-only run.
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
