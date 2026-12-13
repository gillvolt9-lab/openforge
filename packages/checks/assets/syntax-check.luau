-- Compiles (never runs) each Luau file listed in a JSON manifest and reports syntax errors.
-- Usage: lune run syntax-check.luau -- <manifest.json>   manifest: { "files": ["/abs/a.luau", ...] }
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local process = require("@lune/process")
local serde = require("@lune/serde")

local manifestPath = process.args[#process.args]
local manifest = serde.decode("json", fs.readFile(manifestPath))
local results = {}
for _, file in ipairs(manifest.files) do
	local ok, err = pcall(function()
		luau.compile(fs.readFile(file))
	end)
	table.insert(results, { file = file, ok = ok, error = if ok then nil else tostring(err) })
end
print(serde.encode("json", results))
