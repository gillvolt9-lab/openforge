-- Pairing and the long-poll loop. HTTP, JSON and sleeping are injected (HttpService in Studio, net/serde in Lune).
local Transport = {}
Transport.__index = Transport

function Transport.new(io, base)
	return setmetatable({ io = io, base = base, token = nil, running = false }, Transport)
end

function Transport:call(method, route, body)
	local headers = { ["Content-Type"] = "application/json" }
	if self.token then
		headers.Authorization = "Bearer " .. self.token
	end
	local status, text = self.io.request(method, self.base .. route, headers, body and self.io.encode(body) or nil)
	local decoded = nil
	if text and #text > 0 then
		local ok, value = pcall(self.io.decode, text)
		if ok then
			decoded = value
		end
	end
	return status, decoded
end

function Transport:pair(code, info)
	local status, body = self:call("POST", "/v1/pair", { code = code, pluginVersion = info.pluginVersion, studio = info.studio })
	if status ~= 200 then
		return false, body and body.error and body.error.message or ("Pairing failed (HTTP " .. status .. ")")
	end
	self.token = body.token
	return true
end

-- Runs until stop() or the session is rejected. `handle(command)` returns the result payload.
function Transport:run(handle, onStatus)
	self.running = true
	local failures = 0
	while self.running do
		local ok, status, body = pcall(self.call, self, "GET", "/v1/poll?wait=20")
		if not ok or status == 0 or status >= 500 then
			failures += 1
			onStatus("reconnecting")
			if failures > 10 then
				self.running = false
				onStatus("lost")
				break
			end
			self.io.sleep(math.min(failures, 5))
		elseif status == 401 or status == 403 then
			self.running = false
			onStatus("expired")
		else
			failures = 0
			onStatus("connected")
			if status == 200 and body and body.command then
				local payload = handle(body.command)
				payload.id = body.command.id
				pcall(self.call, self, "POST", "/v1/result", payload)
			end
		end
	end
end

function Transport:sendOutput(lines)
	if self.token and #lines > 0 then
		pcall(self.call, self, "POST", "/v1/output", { lines = lines })
	end
end

function Transport:stop()
	if self.running then
		self.running = false
		pcall(self.call, self, "POST", "/v1/disconnect", {})
	end
	self.token = nil
end

return Transport
