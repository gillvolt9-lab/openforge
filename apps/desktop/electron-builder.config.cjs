// OpenForge Desktop packaging.
//
// Default (no env): arm64 .app/.dmg/.zip, AD-HOC signed, not notarized. Never picks up any
// signing identity from the keychain on its own (reproducible, no personal team id embedded).
//
// Distribution build (needs an Apple Developer ID Application certificate):
//   OPENFORGE_SIGN_IDENTITY="Developer ID Application: Name (TEAMID)" \
//   APPLE_ID=... APPLE_APP_SPECIFIC_PASSWORD=... APPLE_TEAM_ID=... pnpm --filter @openforge/desktop package
// That enables the hardened runtime and notarization. Not exercised in this repository: no Developer ID was available.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

const identity = process.env.OPENFORGE_SIGN_IDENTITY || null;
const notarize = !!(identity && process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID);

module.exports = {
  appId: "dev.openforge.desktop",
  productName: "OpenForge",
  copyright: "Copyright © 2026 OpenForge contributors",
  directories: { output: "release", buildResources: "build" },
  files: ["out/**", "package.json", "!out/**/*.map"],
  asar: true,
  // External tools (Lune, Blender, the agent-facing gateway) need plain files outside the asar.
  asarUnpack: ["out/gateway/**", "out/assets/**", "out/resources/**"],
  npmRebuild: false,
  mac: {
    category: "public.app-category.developer-tools",
    target: [{ target: "dmg", arch: ["arm64"] }, { target: "zip", arch: ["arm64"] }],
    icon: "build/icon.icns",
    identity, // null => electron-builder skips its own signing; afterSign below applies an ad-hoc signature
    hardenedRuntime: !!identity,
    gatekeeperAssess: false,
    entitlements: "build/entitlements.mac.plist",
    entitlementsInherit: "build/entitlements.mac.plist",
    notarize,
    extendInfo: { LSApplicationCategoryType: "public.app-category.developer-tools", NSHumanReadableCopyright: "Copyright © 2026 OpenForge contributors" },
  },
  // Windows and Linux builds are unsigned.
  win: { target: [{ target: "nsis", arch: ["x64"] }, { target: "zip", arch: ["x64"] }], icon: "build/icon.png" },
  linux: { target: [{ target: "AppImage", arch: ["x64"] }, { target: "tar.gz", arch: ["x64"] }], icon: "build/icon.png", category: "Development", executableName: "openforge" },
  protocols: [{ name: "OpenForge", schemes: ["openforge"] }],
  dmg: { title: "OpenForge ${version}", sign: false },
  artifactName: "${productName}-${version}-${arch}.${ext}",
  afterPack: async (ctx) => {
    if (identity || ctx.electronPlatformName !== "darwin") return;
    // Apple Silicon refuses to run modified bundles without any signature; ad-hoc is the honest minimum.
    const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
    execFileSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", "--entitlements", path.join(__dirname, "build/entitlements.mac.plist"), app], { stdio: "inherit" });
  },
};
