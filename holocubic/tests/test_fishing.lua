-- SPDX-License-Identifier: GPL-3.0-only
-- Run from repository root: lua5.3 holocubic/tests/test_fishing.lua
local dir = "holocubic/package/"
local A = dofile(dir .. "aquarium.lua")
local F = dofile(dir .. "fishing.lua")
local Reef = dofile(dir .. "espresso.lua")

local function setup(style, difficulty)
  local c = {}
  for k, v in pairs(A.defaults) do c[k] = v end
  c.style, c.interval, c.fishing, c.difficulty = style, 0, 1, difficulty
  local t = A.new(c, style == 2 and Reef.new(dir) or nil)
  t.angling = F.new()
  return t, t.angling
end

local function step(t, n)
  for _ = 1, n do t:step(t.time + 1 / 30, 1 / 30) end
end

local function bite(t, r)
  r:press(t, t.time)
  assert(r.phase == "cast" and #t.food == 0)
  for _ = 1, 4500 do
    step(t, 1)
    if r.phase == "hooked" then return end
  end
  error("fish never bit the bait")
end

-- 1. Both styles x all 3 difficulties
for _, style in ipairs({ 1, 2 }) do
  for difficulty, window in ipairs({ 0.56, 1.0, 1.5 }) do
    math.randomseed(140 + style * 10 + difficulty)
    local t, r = setup(style, difficulty)
    bite(t, r)
    assert(r.count == 0 and #t.food == 0 and t.eaten == 0)
    do
      local marks = {}
      local function record(_, ...)
        local words = {}
        for _, v in ipairs({ ... }) do
          if type(v) == "table" then words[#words + 1] = table.concat(v, ",") .. ":" .. (v.color or "")
          else words[#words + 1] = tostring(v) end
        end
        marks[#marks + 1] = table.concat(words, "/")
      end
      lv_canvas_draw_text, lv_canvas_draw_arc, lv_canvas_draw_line = record, record, record
      r:draw(1, t)
      local hooked = table.concat(marks, ";")
      marks = {}
      r.phase = "wait"
      r:draw(1, t)
      assert(table.concat(marks, ";") ~= hooked)
      r.phase = "hooked"
      assert(r:tug(r.bitten + 0.10) > 6 and r:tug(r.bitten + 0.35) > 4 and r:tug(r.bitten + 0.48) == 0)
    end
    assert(math.abs(r.deadline - r.bitten - window) < 0.00001)
    assert(not t:feed(t.time, "sound") and #t.food == 0)

    local deadline = r.deadline
    t:step(deadline, 0.03)
    local stock, gone = #t.fish, r.fish
    r:press(t, deadline)
    assert(r.phase == "lift" and r.count == 0 and #t.fish == stock - 1)
    local seen_air, seen_splash, seen_small = false, false, false
    for _ = 1, 44 do
      step(t, 1)
      if r.phase == "lift" then
        local x, y = r:position(r.fish)
        seen_air = seen_air or y + r.fish.species.half_height < t:surface(x)
        seen_splash = seen_splash or r.splash_at ~= nil
        seen_small = seen_small or (r.scale < 0.3 and x > 260 and y < 24)
      end
    end
    assert(seen_air and seen_splash and seen_small and r.phase == "idle" and r.count == 1)

    t:configure(t.config)
    assert(#t.fish == stock - 1)
    t:step(gone.respawn_at - 0.01, 0.033)
    assert(#t.fish == stock - 1)
    t:step(gone.respawn_at, 0.001)
    assert(#t.fish == stock)
    local fresh = t.fish[#t.fish]
    assert(fresh ~= gone and fresh.id == gone.id and fresh.entering)
    step(t, 160)
    assert(not fresh.entering)

    bite(t, r)
    t:step(r.deadline + 0.001, 0.033)
    r:press(t, t.time)
    assert(r.phase == "retrieve" and r.count == 1)
  end
end

-- 2. Separate catches keep separate respawn times across a trip to Style 2 and back
do
  local pond, rod = setup(1, 3)
  pond.reef = Reef.new(dir)
  local total = #pond.fish
  local first, second
  for i = 1, 2 do
    bite(pond, rod)
    local caught = rod.fish
    rod:press(pond, pond.time)
    step(pond, 33)
    if i == 1 then first = caught else second = caught end
  end
  assert(first ~= second and first.respawn_at < second.respawn_at and #pond.fish == total - 2)
  local original = pond.config
  local other = {}
  for k, v in pairs(original) do other[k] = v end
  other.style = 2
  pond:configure(other)
  pond:configure(original)
  assert(#pond.fish == total - 2)
  pond:step(first.respawn_at, 0.001)
  assert(#pond.fish == total - 1)
  pond:step(second.respawn_at, 0.001)
  assert(#pond.fish == total)
end

-- 3. Input handling: backward tilt, Home key, BLE gamepad
local handlers, casts, toggles, exits = {}, 0, 0, 0
local key = { HOME = 1, DOWN = 2, UP = 3, START = 1, SHORT = 2, LONG_START = 3, LONG_REPEAT = 4, LONG_END = 5 }
key.on = function(code, fn) handlers[code] = fn end
key.off = function(code) handlers[code] = nil end
local input = dofile(dir .. "fishing_input.lua").new(
  key,
  function() casts = casts + 1 end,
  function() toggles = toggles + 1 end,
  function() exits = exits + 1 end
)
for ms = 0, 3000, 100 do input:orientation(-35, ms) end
assert(toggles == 0)
for ms = 3100, 5600, 100 do input:orientation(-36, ms) end
assert(toggles == 0)
input:orientation(-36, 5601)
assert(toggles == 1)
handlers[key.HOME](key.SHORT)
for _, mask in ipairs({ 0, 16, 16, 0, 4096, 0, 32768, 0 }) do input:pad({ connected = true, buttons = mask }) end
assert(casts == 2 and toggles == 1 and exits == 2)
input:close()

print("PASS test_fishing.lua (Style 1 + Style 2)")
