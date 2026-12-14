/**
 * Allowed Roblox classes and properties for the UI spec. Only documented
 * GuiObject / UI-modifier properties are listed; anything else is rejected
 * rather than guessed.
 */
export type PropType =
  | "string" | "number" | "boolean" | "UDim2" | "UDim" | "Vector2" | "Color3" | "ColorSequence" | "assetId"
  | { enum: string; values: readonly string[] };

const E = (enumName: string, values: readonly string[]): PropType => ({ enum: enumName, values });
const AUTO = E("AutomaticSize", ["None", "X", "Y", "XY"]);
const HALIGN = E("HorizontalAlignment", ["Left", "Center", "Right"]);
const VALIGN = E("VerticalAlignment", ["Top", "Center", "Bottom"]);
const FILL = E("FillDirection", ["Horizontal", "Vertical"]);
const SORT = E("SortOrder", ["LayoutOrder", "Name"]);
export const FONTS = ["Gotham", "GothamMedium", "GothamBold", "GothamBlack", "SourceSans", "SourceSansBold", "SourceSansSemibold", "Arial", "ArialBold", "Roboto", "RobotoMono", "Code", "Fantasy", "Arcade", "Cartoon", "Oswald", "Michroma", "Ubuntu", "Highway", "FredokaOne", "Nunito", "LuckiestGuy", "Bangers"] as const;

const GUI_OBJECT: Record<string, PropType> = {
  Position: "UDim2", Size: "UDim2", AnchorPoint: "Vector2", BackgroundColor3: "Color3", BackgroundTransparency: "number",
  BorderSizePixel: "number", Visible: "boolean", ZIndex: "number", LayoutOrder: "number", ClipsDescendants: "boolean",
  Rotation: "number", AutomaticSize: AUTO,
};
const TEXT: Record<string, PropType> = {
  Text: "string", TextColor3: "Color3", TextSize: "number", TextTransparency: "number", TextWrapped: "boolean", TextScaled: "boolean",
  RichText: "boolean", Font: E("Font", FONTS), TextXAlignment: E("TextXAlignment", ["Left", "Center", "Right"]),
  TextYAlignment: E("TextYAlignment", ["Top", "Center", "Bottom"]),
};
const IMAGE: Record<string, PropType> = {
  Image: "assetId", ImageColor3: "Color3", ImageTransparency: "number",
  ScaleType: E("ScaleType", ["Stretch", "Slice", "Tile", "Fit", "Crop"]),
};

export const CLASSES: Record<string, { props: Record<string, PropType>; gui: boolean; button?: boolean; container?: boolean }> = {
  ScreenGui: { gui: false, container: true, props: { ResetOnSpawn: "boolean", IgnoreGuiInset: "boolean", DisplayOrder: "number", ZIndexBehavior: E("ZIndexBehavior", ["Sibling", "Global"]) } },
  Frame: { gui: true, container: true, props: GUI_OBJECT },
  ScrollingFrame: { gui: true, container: true, props: { ...GUI_OBJECT, CanvasSize: "UDim2", ScrollBarThickness: "number", ScrollingDirection: E("ScrollingDirection", ["X", "Y", "XY"]), AutomaticCanvasSize: AUTO } },
  TextLabel: { gui: true, container: true, props: { ...GUI_OBJECT, ...TEXT } },
  TextButton: { gui: true, container: true, button: true, props: { ...GUI_OBJECT, ...TEXT, AutoButtonColor: "boolean" } },
  ImageLabel: { gui: true, container: true, props: { ...GUI_OBJECT, ...IMAGE } },
  ImageButton: { gui: true, container: true, button: true, props: { ...GUI_OBJECT, ...IMAGE, AutoButtonColor: "boolean" } },
  UIListLayout: { gui: false, props: { FillDirection: FILL, HorizontalAlignment: HALIGN, VerticalAlignment: VALIGN, SortOrder: SORT, Padding: "UDim" } },
  UIGridLayout: { gui: false, props: { CellSize: "UDim2", CellPadding: "UDim2", FillDirection: FILL, HorizontalAlignment: HALIGN, VerticalAlignment: VALIGN, SortOrder: SORT } },
  UIPadding: { gui: false, props: { PaddingTop: "UDim", PaddingBottom: "UDim", PaddingLeft: "UDim", PaddingRight: "UDim" } },
  UIStroke: { gui: false, props: { Color: "Color3", Thickness: "number", Transparency: "number", ApplyStrokeMode: E("ApplyStrokeMode", ["Contextual", "Border"]) } },
  UICorner: { gui: false, props: { CornerRadius: "UDim" } },
  UIScale: { gui: false, props: { Scale: "number" } },
  UIGradient: { gui: false, props: { Color: "ColorSequence", Rotation: "number" } },
  UIAspectRatioConstraint: { gui: false, props: { AspectRatio: "number", AspectType: E("AspectType", ["FitWithinMaxSize", "ScaleWithParentSize"]), DominantAxis: E("DominantAxis", ["Width", "Height"]) } },
  UISizeConstraint: { gui: false, props: { MinSize: "Vector2", MaxSize: "Vector2" } },
  UITextSizeConstraint: { gui: false, props: { MinTextSize: "number", MaxTextSize: "number" } },
};

/** Properties that may be tweened by hover/press interactions, with their value types. */
export const TWEENABLE = ["BackgroundColor3", "BackgroundTransparency", "Size", "Position", "Rotation", "TextColor3", "TextTransparency", "ImageColor3", "ImageTransparency"] as const;
