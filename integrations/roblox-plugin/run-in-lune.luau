-- Runs the real plugin Core + Transport under Lune against a running OpenForge bridge, over a fixture
-- DataModel (@lune/roblox). Used by tests; prints "ready" once paired. Usage: lune run run-in-lune -- <port> <code>
local net = require("@lune/net")
local serde = require("@lune/serde")
local task = require("@lune/task")
local roblox = require("@lune/roblox")
local process = require("@lune/process")
local Core = require("./src/Core")
local Transport = require("./src/Transport")

local port, code = process.args[#process.args - 1], process.args[#process.args]
local game = roblox.Instance.new("DataModel")
local workspace = game:GetService("Workspace")
local scripts = game:GetService("ServerScriptService")
local map = roblox.Instance.new("Folder")
map.Name = "Map"
map.Parent = workspace
local main = roblox.Instance.new("Script")
main.Name = "Main"
main.Source = "print('héllo')"
main.Parent = scripts

local env = {
	root = game,
	Instance = roblox.Instance, UDim = roblox.UDim, UDim2 = roblox.UDim2, Vector2 = roblox.Vector2, Vector3 = roblox.Vector3,
	Color3 = roblox.Color3, CFrame = roblox.CFrame, Enum = roblox.Enum,
	typeof = typeof,
	selection = function()
		return { map }
	end,
	info = function()
		return { placeName = "LuneFixture", placeId = 0, mode = "Edit" }
	end,
}

local transport = Transport.new({
	request = function(method, url, headers, body)
		local r = net.request({ url = url, method = method, headers = headers, body = body })
		return r.statusCode, r.body
	end,
	encode = function(v)
		return serde.encode("json", v)
	end,
	decode = function(s)
		return serde.decode("json", s)
	end,
	sleep = task.wait,
}, "http://127.0.0.1:" .. port)

local ok, message = transport:pair(code, { pluginVersion = "lune", studio = env.info() })
assert(ok, message)
print("ready")
transport:run(function(command)
	return Core.handle(env, command.op, command.args)
end, function() end)
