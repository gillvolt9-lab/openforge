# Builders

All three produce Luau you run in Studio (or that an agent runs with a Studio tool). The previews are approximations.

| Builder | Output | Replace behaviour |
|---|---|---|
| UI | ScreenGui in StarterGui plus an interaction LocalScript | replaces a ScreenGui of the same name |
| Scene / object | one Model in Workspace, optional lighting | replaces only a Model that OpenForge made; otherwise it errors |
| Animation | KeyframeSequence in ServerStorage/OpenForgeAnimations | replaces the sequence of the same name |

Specs are validated in `packages/ui-builder`. Publishing an animation to get an asset id is done by you in Studio's Animation Editor.

## Blender add-on
Save it from the app (Integrations → Save add-on) or use `integrations/blender-addon/openforge/__init__.py`. Choose your project folder in the OpenForge sidebar tab, then **Send selection to OpenForge**; import with Asset Library → Import Blender inbox.
