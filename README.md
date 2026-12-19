# Trip Memory Vault

An offline-first Android archive for trips you've already taken. Start with a title, add a photo to more than one trip, or record a memory whose exact date you no longer know. The archive keeps the original file and separates its metadata from your corrections.

**Development status** · Android development builds use Expo, React Native and a local Kotlin module. Test with synthetic content. A passing host suite alone cannot establish that a device will import your photos or recover a large archive.

## Explore the app

- **Trips** holds drafts, saved trips, stops, timelines, photos and written memories. Search by text or filter by tags.
- **Map** shows confirmed visits. Trip maps also support photo pins and optional road previews.
- **Dreams** keeps places you want to see separate from confirmed visits.
- **My Life** brings together places, companions and chapters.

## Run locally

Use Node.js 24, pnpm 11 (the project specifies 11.19.0), Git, JDK 17 and the Android SDK with platform 36. Set `JAVA_HOME` and `ANDROID_HOME`. On Windows use a short checkout path such as `C:\dev\tmv` to keep native build paths within Ninja's limits.

```sh
git clone https://github.com/tensorforgee/TripMemoryVaut.git tmv
cd tmv
pnpm install --frozen-lockfile
pnpm exec expo prebuild --platform android --no-install
pnpm android
```

Connect a disposable Android device or start an emulator before `pnpm android`. Use Android 9 (API 28) or later for photo import and preview generation. HEIC and HEIF availability depends on the device decoder. Expo Go lacks the native archive module. To reconnect an installed development build, run `pnpm start`.

No account or map key is needed to start. Leave `EXPO_PUBLIC_MAP_STYLE_URL` unset to use the local map fallback. A configured HTTPS style allows network requests. Values prefixed with `EXPO_PUBLIC_` ship with the app. Keep secrets out of them. [Road previews](docs/trip-map-v2.md) have separate consent and credential handling.

## Verify a checkout

Run from the repository root. Prebuild supplies the public debug keystore used by the negative signing test. The tests also check Git ignore rules, so use a Git checkout.

```sh
pnpm install --frozen-lockfile
pnpm exec expo prebuild --platform android --no-install
pnpm typecheck
pnpm exec tsc -p tsconfig.tests.json
pnpm exec tsc -p tests/release/tsconfig.native.json
node --test --test-concurrency=2 "tests/**/*.test.mjs"
```

The host suite exercises database upgrades, data ownership, search, media deduplication, archive validation and rollback. The native TypeScript check compiles the harness. Follow the [device QA guide](tests/release/README.md) to actually run it, then check [Android release requirements](docs/release-hardening.md).

## How the archive protects a trip

| Boundary | Responsibility |
| --- | --- |
| [Routes](app) and [features](src/features) | Expo Router screens call feature repositories. Suggestions remain separate from confirmed visits. |
| [SQLite](src/core/database) | Foreign keys, WAL and serialized writes protect related rows. The migration ledger currently reaches schema 15. |
| [Media import](src/services/import) and [Kotlin module](modules/archive-media) | Hash the selected bytes and generate bounded previews. Trips can share an original while retaining independent associations. |
| [Portable archive](src/services/archive/portable.ts) | Write format 5 and read formats 1–5. Verify payloads and require an empty destination before restoring. |

**Recovery example.** A restore can stop after copying an original but before committing the database transaction. On retry, the restore checks the existing file's size and SHA-256 before reusing it. The transaction checks that the destination is still empty before inserting the records. See the [archive format](docs/portable-vault.md) and [migration design](docs/database-foundation.md).

Exports can contain private notes, coordinates and original photo metadata. The app does not encrypt the export. Store a verified copy outside the device and test recovery in an empty vault before relying on it.

[Architecture](docs/architecture.md) · [Photo import](docs/media-import.md) · [Local search](docs/local-search.md) · [Memory records](docs/travel-memories.md) · [Tags](docs/tags-organization.md)
