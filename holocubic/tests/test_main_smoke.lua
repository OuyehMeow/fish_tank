-- SPDX-License-Identifier: GPL-3.0-only
-- End-to-end runtime smoke test executing main.lua in BOTH Style 1 and Style 2
-- against a built package directory, asserting zero leaked handles on exit.
-- Run from repository root: lua5.3 holocubic/tests/test_main_smoke.lua [pkg_dir]
local pkg = arg[1] or "output/holocubic/fish_tank"

local function exists(path)
  local f = io.open(path, "rb")
  if f then f:close(); return true end
  return false
end

local function run_smoke(start_style)
  local now_ms = 1000
  local exited = false
  local home_exit = true
  local imu_cb = nil
  local key_cbs = {}
  local timer_cb = nil
  local timer_active = false
  local allocated_objs = {}
  local allocated_imgs = {}
  local allocated_fonts = {}
  local next_handle = 1
  local draw_calls = { text = 0, line = 0, arc = 0, img = 0, fill = 0 }
  local active_routes = {}

  millis = function() return now_ms end
  app = {
    current = function() return { entry = pkg .. "/main.lua" } end,
    route_base = function() return "/fish_tank" end,
    exiting = function() return false end,
    exit = function() exited = true end,
    set_home_exit = function(v) home_exit = v; return true end,
    on = function(name, fn) if name == "imu" then imu_cb = fn end end
  }
  key = {
    HOME = 1, SHORT = 2, LONG_START = 3,
    on = function(code, fn) key_cbs[code] = fn end,
    off = function(code) key_cbs[code] = nil end
  }
  tmr = {
    ALARM_AUTO = 1,
    now = function() return now_ms * 1000 end,
    create = function()
      return {
        alarm = function(_, _, _, fn) timer_cb = fn; timer_active = true end,
        unregister = function() timer_active = false; timer_cb = nil end
      }
    end
  }
  imu = { raw = function() return 0, 0, 4096, 0, 0, 0, 0, now_ms end }
  i2s = {
    MODE_MASTER = 1, MODE_RX = 2, CHANNEL_ONLY_LEFT = 1, FORMAT_I2S = 1,
    start = function() return true end, read = function() return "" end, stop = function() end
  }
  controller = { state = function() return nil end }
  sjson = {
    encode = function() return "{}" end,
    decode = function(s)
      if s == "STYLE2" then return { revision = 2, config = { style = 2, jelly = 1 } } end
      if s == "STYLE1" then return { revision = 2, config = { style = 1, jelly = 1 } } end
      return nil
    end
  }
  file = {
    exists = exists,
    getcontents = function(p)
      if p:match("settings%.0%.json$") then return start_style == 2 and "STYLE2" or "STYLE1" end
      local f = io.open(p, "rb")
      if not f then return nil end
      local d = f:read("*a")
      f:close()
      return d
    end,
    putcontents = function() return true end
  }
  httpd = {
    GET = "GET", POST = "POST", INDEX_NONE = 0,
    start = function() end,
    dynamic = function(m, p, h) active_routes[m .. " " .. p] = h end,
    unregister = function(m, p) active_routes[m .. " " .. p] = nil end
  }

  LV_OBJ_FLAG_SCROLLABLE = 1
  LV_OBJ_FLAG_HIDDEN = 2
  LV_IMG_CF_TRUE_COLOR = 1
  LV_IMG_CF_TRUE_COLOR_CHROMA_KEYED = 2

  lv_scr_act = function() return 999 end
  lv_obj_clean = function() end
  lv_obj_set_style_bg_color = function() end
  lv_obj_set_style_bg_opa = function() end
  lv_obj_clear_flag = function() end
  lv_obj_add_flag = function() end
  lv_obj_set_pos = function() end
  lv_canvas_create = function(_, w, h)
    assert(w > 0 and h > 0)
    local id = next_handle; next_handle = next_handle + 1
    allocated_objs[id] = true
    return id
  end
  lv_obj_del = function(id) assert(allocated_objs[id], "double free obj"); allocated_objs[id] = nil end
  lv_canvas_frame_begin = function() end
  lv_canvas_frame_end = function() end
  lv_canvas_fill_bg = function() draw_calls.fill = draw_calls.fill + 1 end
  lv_canvas_draw_text = function() draw_calls.text = draw_calls.text + 1 end
  lv_canvas_draw_line = function() draw_calls.line = draw_calls.line + 1 end
  lv_canvas_draw_arc = function() draw_calls.arc = draw_calls.arc + 1 end
  lv_canvas_draw_img = function() draw_calls.img = draw_calls.img + 1 end

  lv_img_load_bmp565 = function(path)
    assert(exists(path), "missing BMP565 asset: " .. path)
    local h = next_handle; next_handle = next_handle + 1
    allocated_imgs[h] = path
    return h
  end
  lv_img_free_handle = function(h) assert(allocated_imgs[h], "double free img"); allocated_imgs[h] = nil end

  lv_font_load = function(path)
    assert(exists(path), "missing font asset: " .. path)
    local h = next_handle; next_handle = next_handle + 1
    allocated_fonts[h] = path
    return h
  end
  lv_font_free = function(h) assert(allocated_fonts[h], "double free font"); allocated_fonts[h] = nil end

  dofile(pkg .. "/main.lua")
  assert(timer_active and home_exit == false)
  assert(next(allocated_imgs) ~= nil, "style " .. start_style .. " should load BMP assets")

  for i = 1, 60 do
    now_ms = now_ms + 33
    imu_cb(nil, 2, math.sin(i / 10) * 15, 0, 0, 0, now_ms)
    timer_cb()
  end

  -- Backward tilt toggle to Fishing mode + cast rod
  for _ = 1, 90 do
    now_ms = now_ms + 33
    imu_cb(nil, -40, 0, 0, 0, 0, now_ms)
    timer_cb()
  end
  imu_cb(nil, 0, 0, 0, 0, 0, now_ms)
  key_cbs[key.HOME](key.SHORT, now_ms)
  for _ = 1, 35 do
    now_ms = now_ms + 33
    timer_cb()
  end

  key_cbs[key.HOME](key.LONG_START, now_ms)
  assert(exited and home_exit and not timer_active and imu_cb == nil and key_cbs[key.HOME] == nil)
  assert(next(active_routes) == nil)
  assert(next(allocated_objs) == nil, "leaked LVGL canvas in style " .. start_style)
  assert(next(allocated_imgs) == nil, "leaked BMP handles in style " .. start_style)
  assert(next(allocated_fonts) == nil, "leaked font handles in style " .. start_style)
  return draw_calls
end

local d1 = run_smoke(1)
local d2 = run_smoke(2)
print(string.format("PASS test_main_smoke.lua (Style1: text=%d img=%d | Style2: line=%d img=%d)", d1.text, d1.img, d2.line, d2.img))
