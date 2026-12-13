# macOS build and release

## Build
```bash
rokit install            # rojo (needed to bundle the Studio plugin), lune, selene
pnpm install && pnpm test
pnpm --filter @openforge/desktop package
```
Outputs in `apps/desktop/release/`: `mac-arm64/OpenForge.app`, `OpenForge-<version>-arm64.dmg`, `…-arm64.zip`.
The icon is `apps/desktop/build/icon.icns`, generated from `icon.svg` by `electron apps/desktop/build/make-icon.cjs`.

## Install
Open the DMG and drag OpenForge to Applications (Spotlight and the Dock then find it). Data lives in `~/.openforge`.

## Gatekeeper (unsigned build)
The default build is **ad-hoc signed and not notarized**; `spctl --assess` rejects it. A copy you built yourself opens normally. A downloaded copy is quarantined: macOS will refuse to open it until you allow it in System Settings → Privacy & Security ("Open Anyway"), or remove the quarantine attribute (`xattr -dr com.apple.quarantine /Applications/OpenForge.app`) if you trust where it came from. Do not ship this to the public.

## Signed and notarized (not yet exercised)
Needs a paid Apple Developer account with a **Developer ID Application** certificate:
```bash
OPENFORGE_SIGN_IDENTITY="Developer ID Application: NAME (TEAMID)" \
APPLE_ID=… APPLE_APP_SPECIFIC_PASSWORD=… APPLE_TEAM_ID=… \
pnpm --filter @openforge/desktop package
```
This turns on the hardened runtime, `build/entitlements.mac.plist` and notarization (electron-builder staples the app). The build never picks an identity from your keychain on its own.

## Test the packaged app
```bash
node scripts/packaged-smoke.mjs <path>/OpenForge.app <project-with-default.project.json> <out-dir>
```
Copy the app outside the repository first, otherwise it can find the repository's tools by accident. Needs `lune` for the Studio bridge steps.
