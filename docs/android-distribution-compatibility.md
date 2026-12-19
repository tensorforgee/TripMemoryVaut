# Android distribution compatibility

## Current source

Android 9 (API 28) is the minimum for installation. The target remains API 36.
Photo import and preview regeneration use [ImageDecoder](https://developer.android.com/reference/android/graphics/ImageDecoder)
for JPEG, PNG and supported HEIC/HEIF stills. An API 24–27 device could previously
install the app but could not decode even a JPEG. Existing installs on those
versions cannot update to this build. Keep the old app installed until a
portable export has been verified on a supported device.

The Expo plugin writes `android.minSdkVersion` in generated Gradle properties.
Regenerate Android with `pnpm exec expo prebuild --platform android --no-install`
before building. Run `node --test tests/release/config.test.mjs` and check the
actual bundle with `scripts/verify-android-bundle.ps1`. The verifier independently
requires min 28 and target 36. An older bundle will fail that check.

Before distribution, verify installation rejection on API 27 and exercise import,
preview regeneration, v5 restore and offline reopen on API 28 and current Android.
HEIC support still depends on the device decoder. The older results below do
not certify a new bundle.

## Historical evidence — 21 October 2026

**PASS — ANDROID COMPATIBILITY VERIFIED**

- **Actual SDKs:** signed AAB and build evidence confirm min **24**, target **36**,
  compile **36**. Package `com.tripmemoryvault.app`, version **0.1.0**, code **1**.
  API 36 satisfies the [current Play targeting requirement](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en).
- **Native packaging:** inspected all **100 libraries across four ABIs**. All 50
  64-bit libraries pass 16 KB LOAD/congruence and RELRO checks; 32-bit libraries
  retain 4 KB alignment. AAB requests `PAGE_ALIGNMENT_16K`; APK zipalign passes.
- **Runtime:** existing x86_64 Android 17/API 37 emulator confirmed
  `PAGE_SIZE=16384`. Launch, SQLite, native photo import, pin CRUD, disposable
  v1/v2/v3 restore and offline reopening pass. Normal UI folder restore, local
  MapLibre rendering, pin creation and offline photo viewing pass. Remote tiles
  timed out; offline fallback rendered. One cached-process kill interrupted the
  first folder-picker attempt; retry succeeded. Physical 16 KB and Android 16
  specifically remain untested.
- **API 24–27:** recommend API **28+ for full functionality**. Keep min 24
  unchanged; older devices are limited/unverified, with no photo import or
  preview regeneration. Disclose this before distribution; do not promise full
  functionality across all installable devices.
- **Release:** trusted signatures, permissions and privacy checks pass; 15
  relevant tests pass; full K1 release lint: **0 errors, 27 existing warnings**.
  Backup/cleartext remain disabled.
- **Store gates:** Play Console acceptance, upload-key registration, unused
  version code, listing/privacy policy/Data Safety completion and older-device
  disclosure remain unverified or pending.

Evidence: `.expo/android-distribution-qa/`. No feature changes, full packaging
rebuild, production-data changes, commits or pushes.

READY FOR NEXT STEP
