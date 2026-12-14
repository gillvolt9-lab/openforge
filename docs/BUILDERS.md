# Builders

All three produce Luau you run in Studio (or that an agent runs with a Studio tool). The previews are approximations.

| Builder | Output | Replace behaviour |
|---|---|---|
| UI | ScreenGui in StarterGui plus an interaction LocalScript | replaces a ScreenGui of the same name |
| Scene / object | one Model in Workspace, optional lighting | replaces only a Model that OpenForge made; otherwise it errors |
| Animation | KeyframeSequence in ServerStorage/OpenForgeAnimations | replaces the sequence of the same name |

## Designed screens
The easiest way to a good-looking UI. Pick **Screen** and **Theme** in the UI Builder, or describe it: you (or a model) supply only the content, and OpenForge does the layout, gradients, strokes, spacing, scaling and button states.

Screens: shop, inventory, daily rewards, settings, leaderboard, pop-up, main menu, HUD. Themes: midnight, gold, neon, candy, forest, light. A brief may also set an accent colour, and item icons can be an emoji or your own `rbxassetid://`.

Buttons fire the `UiActions` BindableEvent (`Buy_IronSword`, `Claim_3`, `Toggle_Music`, ...); connect your game logic to it. Tick **free layout** to let a strong model design every element itself instead.

Specs are validated in `packages/ui-builder`. Publishing an animation to get an asset id is done by you in Studio's Animation Editor.

## Animation quality
**Motion library** (and "Describe it") gives authored R15 motions: idle, walk, run, jump, wave, cheer, dance, punch, sword slash, throw, hit reaction, fall, point and bow. Change speed and intensity, then edit any key pose. **smooth** plays key poses along curves with the far joints trailing, baked to 30 fps; turn it off to get exactly the keyframes you wrote. The library is R15 only; smoothing works on R6 too.

## Blender add-on
Save it from the app (Integrations → Save add-on) or use `integrations/blender-addon/openforge/__init__.py`. Choose your project folder in the OpenForge sidebar tab, then **Send selection to OpenForge**; import with Asset Library → Import Blender inbox.
