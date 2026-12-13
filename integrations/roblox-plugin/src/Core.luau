-- OpenForge Studio operations. Pure with respect to globals: the DataModel root and the Roblox
-- types come in through `env`, so the same code runs in Studio and under Lune (@lune/roblox).
local Core = {}

local CREATABLE = {}
for _, name in {
	"Folder", "Model", "Part", "WedgePart", "SpawnLocation", "Attachment", "ProximityPrompt", "ClickDetector", "PointLight", "SpotLight", "Sound",
	"ScreenGui", "BillboardGui", "SurfaceGui", "Frame", "ScrollingFrame", "TextLabel", "TextButton", "ImageLabel", "ImageButton",
	"UIListLayout", "UIGridLayout", "UIPadding", "UIStroke", "UICorner", "UIGradient", "UIAspectRatioConstraint", "UISizeConstraint", "UITextSizeConstraint",
	"Script", "LocalScript", "ModuleScript",
} do
	CREATABLE[name] = true
end
local DENIED = { Parent = true, ClassName = true, Source = true, LinkedSource = true, SourceAssetId = true, RobloxLocked = true, Archivable = true }

local DEFAULT_PROPS = {
	{ "BasePart", { "Position", "Size", "Color", "Material", "Anchored", "CanCollide", "Transparency" } },
	{ "GuiObject", { "Position", "Size", "AnchorPoint", "Visible", "BackgroundColor3", "BackgroundTransparency", "LayoutOrder" } },
	{ "TextLabel", { "Text", "TextColor3", "TextSize", "Font" } },
	{ "TextButton", { "Text", "TextColor3", "TextSize", "Font" } },
	{ "ScreenGui", { "Enabled", "ResetOnSpawn" } },
}

local function fail(code, message)
	error({ code = code, message = message }, 0)
end

-- 32-bit FNV-1a. The multiply is split so it stays exact in doubles.
function Core.fnv1a(s)
	local h = 0x811c9dc5
	for i = 1, #s do
		h = bit32.bxor(h, string.byte(s, i))
		h = ((h % 65536) * 0x01000193 + ((math.floor(h / 65536) * 0x01000193) % 65536) * 65536) % 4294967296
	end
	return string.format("%08x", h)
end

local function round(n)
	return math.floor(n * 10000 + 0.5) / 10000
end

function Core.encode(env, value)
	local t = env.typeof(value)
	if t == "number" then
		return value
	elseif t == "string" or t == "boolean" then
		return value
	elseif t == "UDim2" then
		return { t = "UDim2", v = { round(value.X.Scale), round(value.X.Offset), round(value.Y.Scale), round(value.Y.Offset) } }
	elseif t == "UDim" then
		return { t = "UDim", v = { round(value.Scale), round(value.Offset) } }
	elseif t == "Vector2" then
		return { t = "Vector2", v = { round(value.X), round(value.Y) } }
	elseif t == "Vector3" then
		return { t = "Vector3", v = { round(value.X), round(value.Y), round(value.Z) } }
	elseif t == "Color3" then
		return { t = "Color3", v = string.format("#%02X%02X%02X", math.floor(value.R * 255 + 0.5), math.floor(value.G * 255 + 0.5), math.floor(value.B * 255 + 0.5)) }
	elseif t == "CFrame" then
		local p = value.Position
		return { t = "CFrame", v = { round(p.X), round(p.Y), round(p.Z) } }
	elseif t == "EnumItem" then
		local enumName = string.gsub(tostring(value.EnumType), "^Enum%.", "")
		return { t = "Enum", enum = enumName, name = value.Name }
	end
	return tostring(value)
end

function Core.decode(env, value)
	if type(value) ~= "table" then
		return value
	end
	local v = value.v
	if value.t == "UDim2" then
		return env.UDim2.new(v[1], v[2], v[3], v[4])
	elseif value.t == "UDim" then
		return env.UDim.new(v[1], v[2])
	elseif value.t == "Vector2" then
		return env.Vector2.new(v[1], v[2])
	elseif value.t == "Vector3" then
		return env.Vector3.new(v[1], v[2], v[3])
	elseif value.t == "Color3" then
		return env.Color3.fromRGB(tonumber(string.sub(v, 2, 3), 16), tonumber(string.sub(v, 4, 5), 16), tonumber(string.sub(v, 6, 7), 16))
	elseif value.t == "CFrame" then
		local cf = env.CFrame.new(v[1], v[2], v[3])
		if value.r then
			cf = cf * env.CFrame.Angles(math.rad(value.r[1]), math.rad(value.r[2]), math.rad(value.r[3]))
		end
		return cf
	elseif value.t == "Enum" then
		return env.Enum[value.enum][value.name]
	end
	fail("invalid", "Unsupported value type " .. tostring(value.t))
end

local function named(parent, name)
	local found = {}
	for _, child in parent:GetChildren() do
		if child.Name == name then
			table.insert(found, child)
		end
	end
	return found
end

local function resolve(env, path)
	if path == "game" or path == "" then
		return env.root
	end
	local current = env.root
	for segment in string.gmatch(path, "[^/]+") do
		local found = named(current, segment)
		if #found == 0 then
			fail("not_found", "No instance at " .. path)
		end
		if #found > 1 then
			fail("ambiguous_path", string.format('"%s" matches %d siblings in %s; rename them to target one', segment, #found, path))
		end
		current = found[1]
	end
	return current
end

local function pathOf(env, inst)
	local parts = {}
	while inst and inst ~= env.root do
		table.insert(parts, 1, inst.Name)
		inst = inst.Parent
	end
	return table.concat(parts, "/")
end

local function requireNotService(env, inst)
	if inst == env.root or inst.Parent == env.root then
		fail("denied", "Services and the DataModel cannot be renamed, moved or deleted")
	end
end

local function requireFreeName(parent, name, except)
	for _, other in named(parent, name) do
		if other ~= except then
			fail("invalid", string.format('"%s" already exists under %s', name, parent.Name))
		end
	end
end

local function setProperties(env, inst, properties)
	local previous = {}
	for key, raw in properties do
		if DENIED[key] then
			fail("denied", "Property " .. key .. " cannot be set")
		end
		local ok, err = pcall(function()
			local old = inst[key]
			inst[key] = Core.decode(env, raw)
			table.insert(previous, { key, old })
		end)
		if not ok then
			for i = #previous, 1, -1 do
				pcall(function()
					inst[previous[i][1]] = previous[i][2]
				end)
			end
			fail("plugin_error", "Could not set " .. key .. ": " .. tostring(type(err) == "table" and err.message or err))
		end
	end
end

local function describe(env, inst, wanted)
	local list = wanted
	if not list then
		list = {}
		for _, entry in DEFAULT_PROPS do
			if inst:IsA(entry[1]) then
				for _, p in entry[2] do
					table.insert(list, p)
				end
			end
		end
	end
	local props = {}
	for _, key in list do
		local ok, value = pcall(function()
			return inst[key]
		end)
		if ok and value ~= nil then
			props[key] = Core.encode(env, value)
		end
	end
	return { path = pathOf(env, inst), className = inst.ClassName, name = inst.Name, childCount = #inst:GetChildren(), properties = props }
end

local function listChildren(inst, depth, maxChildren)
	local out = {}
	for i, child in inst:GetChildren() do
		if i > maxChildren then
			break
		end
		local ok, count = pcall(function()
			return #child:GetChildren()
		end)
		local entry = { name = child.Name, className = child.ClassName, childCount = ok and count or 0 }
		if depth > 1 and ok and count > 0 then
			entry.children = listChildren(child, depth - 1, maxChildren)
		end
		table.insert(out, entry)
	end
	return out
end

local function sourceOf(env, inst)
	if not inst:IsA("LuaSourceContainer") then
		fail("invalid", inst.Name .. " is not a script")
	end
	if env.editor then
		return env.editor:GetEditorSource(inst)
	end
	return inst.Source
end

local handlers = {}

handlers["studio.info"] = function(env)
	return env.info()
end
handlers["explorer.list"] = function(env, a)
	local inst = resolve(env, a.path)
	return { path = a.path, className = inst.ClassName, children = a.depth > 0 and listChildren(inst, a.depth, a.maxChildren) or {}, truncated = #inst:GetChildren() > a.maxChildren }
end
handlers["instance.get"] = function(env, a)
	return describe(env, resolve(env, a.path), a.properties)
end
handlers["selection.get"] = function(env)
	local out = {}
	for _, inst in env.selection() do
		table.insert(out, { path = pathOf(env, inst), className = inst.ClassName })
	end
	return { selected = out }
end
handlers["script.read"] = function(env, a)
	local source = sourceOf(env, resolve(env, a.path))
	return { path = a.path, source = source, hash = Core.fnv1a(source) }
end

handlers["instance.create"] = function(env, a)
	if not CREATABLE[a.className] then
		fail("denied", a.className .. " cannot be created through OpenForge")
	end
	local parent = resolve(env, a.parentPath)
	if parent == env.root then
		fail("denied", "Instances cannot be created directly under the DataModel")
	end
	requireFreeName(parent, a.name)
	local inst = env.Instance.new(a.className)
	inst.Name = a.name
	-- Configure detached, parent last: a bad property leaves the place untouched.
	setProperties(env, inst, a.properties or {})
	inst.Parent = parent
	return { path = pathOf(env, inst) }
end
handlers["instance.setProperties"] = function(env, a)
	local inst = resolve(env, a.path)
	setProperties(env, inst, a.properties)
	return { path = a.path }
end
handlers["instance.rename"] = function(env, a)
	local inst = resolve(env, a.path)
	requireNotService(env, inst)
	requireFreeName(inst.Parent, a.newName, inst)
	inst.Name = a.newName
	return { path = pathOf(env, inst) }
end
handlers["instance.move"] = function(env, a)
	local inst = resolve(env, a.path)
	local parent = resolve(env, a.newParentPath)
	requireNotService(env, inst)
	if parent == env.root or parent == inst or parent:IsDescendantOf(inst) then
		fail("invalid", "Cannot move an instance there")
	end
	requireFreeName(parent, inst.Name, inst)
	inst.Parent = parent
	return { path = pathOf(env, inst) }
end
handlers["instance.delete"] = function(env, a)
	local inst = resolve(env, a.path)
	requireNotService(env, inst)
	-- Unparent rather than Destroy so Studio's undo can bring it back.
	inst.Parent = nil
	return { path = a.path }
end
handlers["script.write"] = function(env, a)
	local inst = resolve(env, a.path)
	local current = sourceOf(env, inst)
	if a.expectedHash and Core.fnv1a(current) ~= a.expectedHash then
		fail("conflict", "Script changed in Studio since it was read; read it again")
	end
	if env.editor then
		env.editor:UpdateSourceAsync(inst, function()
			return a.source
		end)
	else
		inst.Source = a.source
	end
	return { path = a.path, hash = Core.fnv1a(a.source) }
end

local MUTATING = { ["instance.create"] = true, ["instance.setProperties"] = true, ["instance.rename"] = true, ["instance.move"] = true, ["instance.delete"] = true, ["script.write"] = true }

-- Returns a result payload for the bridge: { ok, result } or { ok = false, error = { code, message } }.
function Core.handle(env, op, args)
	local handler = handlers[op]
	if not handler then
		return { ok = false, error = { code = "invalid", message = "Unknown operation " .. tostring(op) } }
	end
	local finish = MUTATING[op] and env.record and env.record(op) or nil
	local ok, result = pcall(handler, env, args or {})
	if finish then
		finish(ok)
	end
	if ok then
		return { ok = true, result = result }
	end
	if type(result) ~= "table" then
		result = { code = "plugin_error", message = tostring(result) }
	end
	return { ok = false, error = result }
end

return Core
