# Builders

All three produce Luau you run in Studio (or that an agent runs with a Studio tool). The previews are approximations.

| Builder | Output | Replace behaviour |
|---|---|---|
| UI | ScreenGui in StarterGui plus an interaction LocalScript | replaces a ScreenGui of the same name |
| Scene / object | one Model in Workspace, optional lighting | replaces only a Model that OpenForge made; otherwise it errors |
| Animation | KeyframeSequence in ServerStorage/OpenForgeAnimations | replaces the sequence of the same name |

## Designed screens
The easiest way to a good-looking UI. Pick **Screen** and **Theme** in the UI Builder, describe it, or ask your connected agent. You supply the content; OpenForge does layout, outlines, icons, scaling and motion.

Screens: shop, inventory, daily rewards, battle pass, quests, level select, reward reveal, settings, leaderboard, pop-up, notification, main menu, HUD.

**Steering the design** (brief fields, all optional): `theme`, `accent`, `seed`, `style: {look: chunky|clean, header: ribbon|bar|plain, corners: sharp|round|pill, layout: grid|list|feature, motion: lively|calm|none, colors: {panel, card, text, muted, outline, backdrop}, titleFont, bodyFont}`. Items take an emoji, a drawn icon name, your `rbxassetid://`, or `art` (your own shapes). `overrides: [{name, props, remove}]` changes any element exactly. Unspecified theme, header and corners vary with the title.

Buttons fire the `UiActions` BindableEvent (`Buy_IronSword`, `Claim_3`, `Toggle_Music`, ...). Animations replay whenever the window is shown (`ScreenGui.Enabled` or `Root.Visible`). Tick **free layout** to let a strong model design every element itself.

Specs are validated in `packages/ui-builder`.

## Animation quality
**Motion library** (and "Describe it") gives 30 authored R15 motions: idle, walk, run, sneak, sit, climb, jump, roll, backflip, fall, punch, kick, uppercut, slash, throw, shoot, cast, block, hit, mine, wave, cheer, dance, clap, salute, laugh, shrug, point, bow and victory. Add a second motion for the upper body (walk while waving) or mirror it. Change speed and intensity, then edit any key pose. **smooth** plays key poses along curves with the far joints trailing, baked to 30 fps; turn it off to get exactly the keyframes you wrote. The library is R15 only; smoothing works on R6 too.

## Blender add-on
Save it from the app (Integrations → Save add-on) or use `integrations/blender-addon/openforge/__init__.py`. Choose your project folder in the OpenForge sidebar tab, then **Send selection to OpenForge**; import with Asset Library → Import Blender inbox.
