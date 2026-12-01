-- SPDX-License-Identifier: GPL-3.0-only
-- Run from repository root: lua5.3 holocubic/tests/test_web.lua
local dir = "holocubic/package"
local Aquarium = dofile(dir .. "/aquarium.lua")
local Reef = dofile(dir .. "/espresso.lua")
local Web = dofile(dir .. "/web.lua")

local function json_encode(v)
  local tv = type(v)
  if tv == "nil" then return "null"
  elseif tv == "boolean" then return v and "true" or "false"
  elseif tv == "number" then return tostring(v)
  elseif tv == "string" then return string.format("%q", v)
  elseif tv == "table" then
    if #v > 0 then
      local arr = {}
      for i = 1, #v do arr[i] = json_encode(v[i]) end
      return "[" .. table.concat(arr, ",") .. "]"
    end
    local parts = {}
    for k, val in pairs(v) do
      parts[#parts + 1] = string.format("%q:%s", tostring(k), json_encode(val))
    end
    return "{" .. table.concat(parts, ",") .. "}"
  end
  error("unsupported type " .. tv)
end

local function json_decode(str)
  if type(str) ~= "string" then error("not string") end
  local lua_src = str:gsub("%[", "{"):gsub("%]", "}"):gsub('"([^"]+)":', '["%1"]='):gsub(":true", "=true"):gsub(":false", "=false"):gsub(":null", "=nil")
  local fn, err = load("return " .. lua_src)
  assert(fn, err)
  return fn()
end

local fs = {}
local removed = {}
local routes = {}
local bmp_handles = {}
local next_h = 1

app = { route_base = function() return "/fish_tank" end }
tmr = { now = function() return 123456 end }
sjson = { encode = json_encode, decode = json_decode }
file = {
  getcontents = function(p) return fs[p] end,
  putcontents = function(p, data) fs[p] = data; return true end,
  exists = function() return true end,
  remove = function(p) removed[p] = true end
}
lv_img_load_bmp565 = function(p)
  if p:find("missing") then return 0 end
  local h = next_h; next_h = next_h + 1
  bmp_handles[h] = p
  return h
end
lv_img_free_handle = function(h) bmp_handles[h] = nil end
httpd = {
  GET = "GET", POST = "POST", INDEX_NONE = 0,
  start = function() end,
  dynamic = function(method, path, handler) routes[method .. " " .. path] = handler end,
  unregister = function(method, path) routes[method .. " " .. path] = nil end
}

local saved_cfg = {}
for k, v in pairs(Aquarium.defaults) do saved_cfg[k] = v end
saved_cfg.crabs = 2
fs[dir .. "/settings.0.json"] = json_encode({ revision = 4, config = saved_cfg })
fs[dir .. "/settings.1.json"] = "{corrupt"

local w = Web.new(dir, Aquarium)
assert(w.revision == 4 and w.config.crabs == 2)

local tank = Aquarium.new(w.config)
local mic = { state = "listening", rms = 12.6, set = function(self, lvl) self.level = lvl end }
local frames = { fps = 29.8, count = 90, period = 33 }
local reef_inst
local function get_reef()
  if not reef_inst then reef_inst = Reef.new(dir) end
  return reef_inst
end

w:start(tank, mic, get_reef, frames)
for _, r in ipairs({
  "GET /fish_tank/",
  "GET /fish_tank/scenes.png",
  "GET /fish_tank/fish-picker.png",
  "GET /fish_tank/line-choices.png",
  "GET /fish_tank/espresso-ui.js",
  "GET /fish_tank/state",
  "POST /fish_tank/settings",
  "POST /fish_tank/feed"
}) do
  assert(routes[r], "missing route " .. r)
end

-- Switch to Style 2 -> prepares reef bitmaps & updates tank
local s2 = {}
for k, v in pairs(saved_cfg) do s2[k] = v end
s2.style = 2
local res2 = routes["POST /fish_tank/settings"]({ getbody = function() return json_encode({ token = w.token, revision = 4, config = s2 }) end })
assert(res2.status == "200 OK" and w.revision == 5 and tank.config.style == 2 and next(bmp_handles) ~= nil)

-- Switch back to Style 1 -> trims all reef bitmaps cleanly
local s1 = {}
for k, v in pairs(s2) do s1[k] = v end
s1.style = 1
local res1 = routes["POST /fish_tank/settings"]({ getbody = function() return json_encode({ token = w.token, revision = 5, config = s1 }) end })
assert(res1.status == "200 OK" and w.revision == 6 and tank.config.style == 1 and next(bmp_handles) == nil)

-- Manual feed works in Watch mode
local feed_res = routes["POST /fish_tank/feed"]({ getbody = function() return json_encode({ token = w.token }) end })
assert(feed_res.status == "200 OK" and tank.feeds == 1 and tank.last_feed == "manual")

w:close()
assert(next(routes) == nil)
print("PASS test_web.lua (Style 1 + Style 2 + reef trim)")
