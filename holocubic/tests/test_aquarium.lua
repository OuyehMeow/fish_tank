-- SPDX-License-Identifier: GPL-3.0-only
-- Run from repository root: lua5.3 holocubic/tests/test_aquarium.lua
local dir = "holocubic/package/"
local Aquarium = dofile(dir .. "aquarium.lua")
local Reef = dofile(dir .. "espresso.lua")
local Mic = dofile(dir .. "microphone.lua")
math.randomseed(42)

-- 1. 75% waterline & level orientation
assert(math.abs((Aquarium.bottom - Aquarium.waterline) / (Aquarium.bottom - Aquarium.top) - 0.75) < 0.001)
local flat = Aquarium.new()
for i = 1, 24 do
  flat:orient(0, 0)
  flat:step(i * 0.06, 0.06)
end
assert(math.abs(flat:surface(flat.right) - flat:surface(flat.left)) < 0.1, "zero tilt should be level")
for i = 25, 44 do
  flat:orient(0, 6)
  flat:step(i * 0.06, 0.06)
end
assert(flat:surface(flat.right) - flat:surface(flat.left) > 3, "gentle tilt should slope water")
for i = 45, 77 do
  flat:orient(0, 0)
  flat:step(i * 0.06, 0.06)
end
assert(math.abs(flat:surface(flat.right) - flat:surface(flat.left)) < 0.1, "water should settle level")

-- 2. Default line roster (matches CyberAquarium 1:1) & ASCII mirroring
local idle = Aquarium.new()
local chosen = {}
for _, fish in ipairs(idle.fish) do chosen[fish.id] = fish end
assert(#idle.fish == 4 and chosen.blue_dart and chosen.pink_tetra and chosen.plume and chosen.x_tail)
assert(chosen.blue_dart.species.right[1][1] == ">)))'>" and chosen.blue_dart.species.left[1][1] == "<'(((<")
assert(chosen.pink_tetra.species.right[1][1] == ">(')>" and chosen.pink_tetra.color == 0xFF9EC8)
assert(#chosen.plume.species.right[1] == 5 and chosen.plume.color == 0x62DBCF)
assert(chosen.x_tail.species.right[1][2] == "X<((o)>" and chosen.x_tail.species.left[1][2] == "<(o))>X")

-- 3. Parked 20-second auto-leveling & motion interrupt
local parked = Aquarium.new()
parked:orient(7, 24)
for i = 1, 200 do parked:step(i / 10, 0.1) end
local flat_delta = function(t) return t:surface(t.right) - t:surface(t.left) end
local slope20 = flat_delta(parked)
assert(slope20 > 48 and math.abs(parked.neutral_pitch) < 0.00001)
for i = 201, 250 do parked:step(i / 10, 0.1) end
assert(flat_delta(parked) > 10 and flat_delta(parked) < slope20 - 10)
for i = 251, 650 do parked:step(i / 10, 0.1) end
assert(math.abs(flat_delta(parked)) < 0.2, "parked tilt should gradually level")

local neutral = parked.neutral_pitch
parked:orient(7, 8)
for i = 651, 675 do parked:step(i / 10, 0.1) end
assert(parked.neutral_pitch == neutral and flat_delta(parked) < -25, "moving should tilt relative to learned neutral")

local knocked = Aquarium.new()
knocked:orient(0, 20)
for i = 1, 360 do
  knocked:sample(i % 99 == 0 and 3000 or 0, 0, 4096, i, i / 10)
  knocked:step(i / 10, 0.1)
end
assert(knocked.neutral_pitch == 0, "raw accel motion should reset idle auto-level wait")

-- 4. Extreme pitch & strong slosh keep waterline on-screen
local extreme = Aquarium.new()
for i = 1, 24 do
  extreme:orient(0, -55)
  extreme:step(i * 0.06, 0.06)
end
local extreme_delta = extreme:surface(extreme.left) - extreme:surface(extreme.right)
assert(math.abs(extreme_delta - 80) < 0.02, "full waterline tilt should span 80 px")
extreme.slosh = 20
for x = extreme.left, extreme.right do
  assert(extreme:surface(x) >= 1, "strong slosh must keep waterline on screen")
end

-- 5. Bubble buoyancy opposes tilt & acceleration kick
local function bubble_after(pitch, impulse)
  local t = Aquarium.new()
  t:orient(0, pitch)
  for i = 1, 15 do t:step(i / 30, 1 / 30) end
  local b = { x = 160, y = 195, phase = 1.7, r = 3, speed = 22 }
  t.bubbles = { b }
  t:sample(0, 0, 4096, 1, 0.5)
  t:sample(impulse, 0, 4096, 2, 0.51)
  for i = 16, 27 do t:step(i / 30, 1 / 30) end
  assert(b.y < 195)
  return b.x
end
local bx = bubble_after(0, 0)
assert(bubble_after(-28, 0) < bx - 3 and bubble_after(28, 0) > bx + 3)
assert(bubble_after(0, 5200) < bx - 4 and bubble_after(0, -5200) > bx + 4)

-- 6. Automatic feeding pour & eating
local feed_tank = Aquarium.new()
local scheduled = feed_tank.next_feed
assert(scheduled >= 30 and scheduled <= 60)
feed_tank:step(scheduled - 0.06, 0.06)
assert(#feed_tank.food == 0)
feed_tank:step(scheduled, 0.06)
assert(#feed_tank.food == 1 and feed_tank.pours[1].span == 50)
local expected = feed_tank.pours[1].count
assert(expected >= 4 and expected <= 6)
for i = 1, 18 do feed_tank:step(scheduled + i / 30, 1 / 30) end
assert(#feed_tank.pours == 0, "pour should finish within 0.6s")
for i = 19, 360 do feed_tank:step(scheduled + i / 30, 1 / 30) end
assert(feed_tank.eaten > 0, "fish should eat dropped pellets")

-- 7. Double-impulse shake triggers feed + slosh
local shaker = Aquarium.new()
shaker:sample(0, 0, 4096, 1, 1.0)
shaker:sample(5200, 0, 4200, 2, 1.05)
shaker:sample(-5200, 0, 4200, 3, 1.12)
assert(shaker.feeds == 1 and shaker.last_feed == "shake" and shaker.slosh == 20)

-- 8. Style 2 (Planted Aquarium Espresso): stocking, schooling, turn_step, air stone bubbles, feeding
local reef_cfg = {}
for k, v in pairs(Aquarium.defaults) do reef_cfg[k] = v end
reef_cfg.style = 2
reef_cfg.reef_density = 2 -- standard preset: 4+2+2+1+2+1 = 12 fish
reef_cfg.reef_air = 3
local reef_tank = Aquarium.new(reef_cfg, Reef.new(dir))
assert(#reef_tank.fish == 12, "standard density preset should stock 12 tropical fish")
assert(reef_tank:surface(160) < 25, "style 2 watch waterline near top")
for i = 1, 300 do reef_tank:step(i / 30, 1 / 30) end
assert(#reef_tank.bubbles > 0, "style 2 air stones should emit bubbles")
for _, f in ipairs(reef_tank.fish) do
  assert(f.turn_step >= -3 and f.turn_step <= 3)
  assert(f.x >= reef_tank.left + f.species.half_width - 0.01)
  assert(f.x <= reef_tank.right - f.species.half_width + 0.01)
end

-- 9. Config validation & migration
local bad = {}
for k, v in pairs(Aquarium.defaults) do bad[k] = v end
bad.large = 11
assert(not Aquarium.valid(bad))
bad.large = 0; bad.reef_bg = 8; bad.bg_image = 0
assert(not Aquarium.valid(bad), "custom bg requires bg_image > 0")
bad.reef_bg = 5; bad.reef_slot1 = 14; bad.fish_image = 0
assert(not Aquarium.valid(bad), "custom fish slot requires fish_image > 0")

local upgraded = Aquarium.saved_config({ blue_dart = 2, bubbles = 8, crabs = 2, interval = 60, reef_bg = 1 })
assert(upgraded and upgraded.blue_dart == 2 and upgraded.reef_bg == 2 and Aquarium.valid(upgraded))

-- 10. Microphone clap detection
local mic = Mic.new()
mic:set(2)
mic.running, mic.state, mic.floor, mic.warm_until = true, "listening", 20, 0.45
local mic_tank = Aquarium.new()
mic:window(800, 0.2, mic_tank)
assert(mic_tank.feeds == 0)
mic:window(25, 0.6, mic_tank)
assert(mic.armed == true)
mic:window(600, 0.65, mic_tank)
assert(mic_tank.feeds == 1 and mic_tank.last_feed == "sound" and mic.armed == false)

print("PASS test_aquarium.lua (Style 1 + Style 2)")
