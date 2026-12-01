-- SPDX-License-Identifier: GPL-3.0-only
-- Input mapping: physical Home key, BLE gamepad (ble-main), and backward-tilt gesture.
local Input = {}
Input.__index = Input

function Input.new(keys, rod, toggle, exit)
  local self = setmetatable({ keys = keys, rod = rod, toggle = toggle, exit = exit }, Input)
  keys.on(keys.HOME, function(event, ts)
    if event == keys.LONG_START then
      self.exit()
    elseif event == keys.SHORT then
      self.rod(ts)
    end
  end)
  return self
end

-- Firmware roll is the zero-corrected fore/aft angle (atan2(ay, az)).
-- Negative is backward. Require a continuous stream of fresh samples (>2.5s past -35 deg).
function Input:orientation(roll, ms)
  if type(roll) ~= "number" or not (roll < -35 and roll > -math.huge) then
    self.tilt_start, self.tilt_last, self.fired = nil, nil, false
    return
  end
  if self.fired then return end
  if not self.tilt_last or ((ms - self.tilt_last) & 0x7fffffff) > 400 then
    self.tilt_start = ms
  end
  self.tilt_last = ms
  if ((ms - self.tilt_start) & 0x7fffffff) > 2500 then
    self.fired = true
    self.toggle()
  end
end

function Input:pad(pad)
  if type(pad) ~= "table" or pad.connected == false then
    self.buttons = nil
    return
  end
  local buttons = math.floor(tonumber(pad.buttons) or 0)
  local pressed = buttons & ~(self.buttons or buttons)
  self.buttons = buttons
  -- hidpad ble-main bitmasks: SELECT=4096, HOME=32768, A=16
  if pressed & (4096 | 32768) ~= 0 then
    self.exit()
    return
  end
  if pressed & 16 ~= 0 then
    self.rod()
  end
end

function Input:close()
  self.keys.off(self.keys.HOME)
end

return Input
