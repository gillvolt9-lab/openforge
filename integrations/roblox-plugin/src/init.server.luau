-- OpenForge Studio plugin: a dock widget that pairs with OpenForge Desktop on this machine.
local HttpService = game:GetService("HttpService")
local Selection = game:GetService("Selection")
local LogService = game:GetService("LogService")
local RunService = game:GetService("RunService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")
local ScriptEditorService = game:GetService("ScriptEditorService")

local Core = require(script.Core)
local Transport = require(script.Transport)
local VERSION = "0.1.0"

local env = {
	root = game,
	Instance = Instance, UDim = UDim, UDim2 = UDim2, Vector2 = Vector2, Vector3 = Vector3, Color3 = Color3, CFrame = CFrame, Enum = Enum,
	typeof = typeof,
	editor = ScriptEditorService,
	selection = function()
		return Selection:Get()
	end,
	info = function()
		return { placeName = game.Name, placeId = game.PlaceId, gameId = game.GameId, mode = RunService:IsRunning() and "Play" or "Edit" }
	end,
	-- Every change is one undo step in Studio.
	record = function(op)
		local id = ChangeHistoryService:TryBeginRecording("OpenForge " .. op)
		return function(ok)
			if id then
				ChangeHistoryService:FinishRecording(id, ok and Enum.FinishRecordingOperation.Commit or Enum.FinishRecordingOperation.Cancel)
			end
		end
	end,
}

local io = {
	request = function(method, url, headers, body)
		local response = HttpService:RequestAsync({ Url = url, Method = method, Headers = headers, Body = body })
		return response.StatusCode, response.Body
	end,
	encode = function(value)
		return HttpService:JSONEncode(value)
	end,
	decode = function(text)
		return HttpService:JSONDecode(text)
	end,
	sleep = task.wait,
}

local toolbar = plugin:CreateToolbar("OpenForge")
local button = toolbar:CreateButton("OpenForge", "Connect Studio to OpenForge Desktop", "")
local widget = plugin:CreateDockWidgetPluginGui("OpenForgeBridge", DockWidgetPluginGuiInfo.new(Enum.InitialDockState.Right, false, false, 260, 220, 220, 180))
widget.Title = "OpenForge"

local frame = Instance.new("Frame")
frame.Size = UDim2.fromScale(1, 1)
frame.BackgroundColor3 = Color3.fromRGB(22, 23, 26)
frame.Parent = widget
local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = frame
local pad = Instance.new("UIPadding")
pad.PaddingTop, pad.PaddingLeft, pad.PaddingRight = UDim.new(0, 10), UDim.new(0, 10), UDim.new(0, 10)
pad.Parent = frame

local function make(class, order, props)
	local inst = Instance.new(class)
	inst.LayoutOrder = order
	inst.Size = UDim2.new(1, 0, 0, 28)
	inst.Font = Enum.Font.GothamMedium
	inst.TextSize = 14
	inst.TextColor3 = Color3.fromRGB(230, 231, 234)
	inst.BackgroundColor3 = Color3.fromRGB(38, 40, 45)
	inst.BorderSizePixel = 0
	for k, v in props do
		inst[k] = v
	end
	inst.Parent = frame
	return inst
end

local status = make("TextLabel", 1, { Text = "Not connected", BackgroundTransparency = 1, TextXAlignment = Enum.TextXAlignment.Left })
local portBox = make("TextBox", 2, { PlaceholderText = "Port", Text = tostring(plugin:GetSetting("port") or 17891), ClearTextOnFocus = false })
local codeBox = make("TextBox", 3, { PlaceholderText = "Pairing code from OpenForge", Text = "", ClearTextOnFocus = false })
local connectButton = make("TextButton", 4, { Text = "Connect", BackgroundColor3 = Color3.fromRGB(212, 162, 76), TextColor3 = Color3.fromRGB(18, 19, 22) })
local last = make("TextLabel", 5, { Text = "", BackgroundTransparency = 1, TextXAlignment = Enum.TextXAlignment.Left, TextColor3 = Color3.fromRGB(125, 128, 135), TextSize = 12, TextWrapped = true, Size = UDim2.new(1, 0, 0, 40) })

local transport = nil
local outputBuffer = {}

local function setStatus(state)
	local text = { connected = "Connected to OpenForge", reconnecting = "Reconnecting…", lost = "Connection lost", expired = "Session ended; pair again", off = "Not connected" }
	status.Text = text[state] or state
	connectButton.Text = (transport and transport.running) and "Disconnect" or "Connect"
end

local function disconnect()
	if transport then
		transport:stop()
		transport = nil
	end
	setStatus("off")
end

connectButton.MouseButton1Click:Connect(function()
	if transport and transport.running then
		disconnect()
		return
	end
	local port = tonumber(portBox.Text)
	if not port or port < 1 or port > 65535 then
		setStatus("Invalid port")
		return
	end
	plugin:SetSetting("port", port)
	setStatus("Pairing…")
	task.spawn(function()
		-- Loopback only: the plugin never talks to any other host.
		local candidate = Transport.new(io, "http://127.0.0.1:" .. port)
		local ok, paired, message = pcall(candidate.pair, candidate, codeBox.Text, { pluginVersion = VERSION, studio = env.info() })
		if not ok then
			setStatus("Cannot reach OpenForge. Is the desktop app running and HTTP allowed for this plugin?")
			return
		end
		if not paired then
			setStatus(message)
			return
		end
		codeBox.Text = ""
		transport = candidate
		candidate.running = true
		setStatus("connected")
		candidate:run(function(command)
			last.Text = "Last: " .. command.op
			return Core.handle(env, command.op, command.args)
		end, setStatus)
	end)
end)

LogService.MessageOut:Connect(function(message, messageType)
	if transport and transport.running and #outputBuffer < 200 then
		table.insert(outputBuffer, { level = messageType.Name, message = string.sub(message, 1, 1000) })
	end
end)

local alive = true
task.spawn(function()
	while alive do
		task.wait(2)
		if transport and transport.running and #outputBuffer > 0 then
			local lines = outputBuffer
			outputBuffer = {}
			transport:sendOutput(lines)
		end
	end
end)

button.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)
plugin.Unloading:Connect(function()
	alive = false
	disconnect()
end)
