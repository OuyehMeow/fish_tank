# 赛博鱼缸（Cyber Fish Tank）硬件清单（BOM）与安装部署指南

> 适用版本：`holocubic/package` v1.0.0（对标 `clocteck/holocubic-apps/CyberAquarium` 双模式：线条鱼缸 + 写实水族箱）  
> 目标运行环境：HoloCubic（Cubic Lua 5.3 + LVGL v8 固件，320×240 显示屏）

---

## 1. 硬件方案总览与 BOM 清单

本应用面向 **ClocTeck HoloCubic** 桌面全息立方体平台开发。提供两种硬件路线：

- **方案 A（推荐 · 成品整机路线）**：直接购买成品 HoloCubic，零焊接，拷卡或局域网推送即可运行全部功能（含 IMU 倾斜晃动、I2S 声控投喂、钓鱼、WebUI、蓝牙手柄）。
- **方案 B（开源 DIY 硬件参考）**：适合自行搭板、学习或为本项目 **Phase 2（5 屏物理桌搭鱼缸）** 做底层硬件储备。

### 1.1 方案 A：成品 HoloCubic 整机 BOM（即装即用）

| 序号 | 名称 | 规格与要求 | 数量 | 必选/可选 | 参考用途 |
|---:|---|---|---:|---|---|
| 1 | **HoloCubic 主机** | ClocTeck HoloCubic（320×240 IPS 屏，带 Cubic Lua 5.3 + LVGL v8 固件，内置 ESP32-S3、六轴 IMU、I2S 麦克风、光学分光棱镜、实体按键与 Wi-Fi/BLE） | 1 | 必选 | 核心运行主机（纯黑 `#000000` 背景经分光棱镜呈现悬浮全息效果） |
| 2 | **MicroSD（TF）存储卡** | 容量 8 GB–32 GB，Class 10 / U1，**FAT32** 文件系统 | 1 | 必选 | 存放 `/sd/apps/fish_tank/` 运行包（约 1.35–1.40 MiB）及双槽配置 `settings.0/1.json` |
| 3 | **USB-C 电源线 + 供电头** | 5V / 1A–2A 稳压电源，USB-A to C 或 C to C 线 | 1 | 必选 | 长期桌面供电（Wi-Fi + 30 FPS 屏幕 + I2S 采样建议稳定 ≥ 1A） |
| 4 | **USB MicroSD 读卡器** | USB 3.0 / Type-C 读卡器 | 1 | 可选 | 离线直拷部署（若主机已连 Wi-Fi，也可用局域网免拔卡上传） |
| 5 | **BLE 蓝牙手柄** | 兼容 HoloCubic `hidpad`（`ble-main`）协议的便携蓝牙手柄 | 1 | 可选 | 远程钓鱼操作（`A` 键抛竿/收竿，`SELECT` / `HOME` 键退出） |

---

### 1.2 方案 B：同规格单屏 DIY 硬件参考 BOM（自制 / 二次开发）

> **注意**：以下为同等硬件能力的 DIY 元器件参考清单。若自行搭板，需自行维护/移植引脚映射对应的 ESP32-S3 + LVGL v8 + Lua 5.3 宿主固件（官方成品 Cubic 固件仅直接匹配官方整机硬件定义）。

| 序号 | 模块分类 | 推荐型号 / 规格 | 接口 | 数量 | 软件对应模块 |
|---:|---|---|---|---:|---|
| 1 | 主控 MCU | **ESP32-S3-N16R8**（16 MB Flash + 8 MB Octal PSRAM，Wi-Fi + BLE 5.0） | USB-C / SPI / I2C / I2S | 1 | `main.lua`、`web.lua`（PSRAM 用于缓存 RGB565 鱼图与双画布） |
| 2 | 显示屏 | **2.0" 或 2.4" IPS TFT LCD**，分辨率 **320×240**，RGB565，驱动 IC **ST7789V / ILI9341** | 4-wire SPI（≥ 40 MHz + DMA） | 1 | `lv_canvas_create(root, 320, 240, LV_IMG_CF_TRUE_COLOR)`，目标 30 FPS |
| 3 | 光学棱镜 | **半透半反光学分光棱镜**（25×25×25 mm 或 30×30×30 mm，50:50 分光镀膜） | 机械支架固定 | 1 | 将 320×240 屏幕倒映为悬浮透明鱼缸（需纯黑背景） |
| 4 | 六轴 IMU | **QMI8658C** 或 **MPU6050**（三轴加速度 ±8g / 4096 LSB/g + 三轴陀螺仪） | I2C（SDA / SCL） | 1 | `imu.raw()`（晃动双脉冲投喂与水体冲击）+ `app.on("imu")`（倾斜水面与后倾 >35° 切钓鱼） |
| 5 | 数字麦克风 | **INMP441** 或 **ICS-43434** 全向 MEMS I2S 麦克风（32-bit 左声道，高 16 位有效） | I2S RX（SCK / WS / SD，8000 Hz） | 1 | `microphone.lua`（16 ms RMS 窗口拍手/敲击检测投喂） |
| 6 | 存储卡槽 | MicroSD 卡槽模块（3.3V 电平） | SPI / SDMMC | 1 | `/sd/apps/fish_tank/` 资源读取与双槽 `settings.*.json` 持久化 |
| 7 | 实体按键 | 轻触微动开关（`HOME` 必选；`UP`/`DOWN`/`LEFT`/`RIGHT` 用于桌面导航与刷新） | GPIO（上拉/中断） | 5 | `fishing_input.lua`（`HOME` 短按抛/收竿、长按退出；`DOWN` 刷新应用列表） |
| 8 | 结构与供电 | 3D 打印外壳（PLA/PETG，遮光内腔建议哑光黑）+ M2 铜柱螺丝 + 5V→3.3V LDO（≥ 800 mA） | 机械 / 供电 | 1 套 | 防止杂光干扰棱镜悬浮成像与供电纹波干扰麦克风 |

### 1.3 硬件与软件能力映射关系

```mermaid
flowchart LR
  IMU["六轴 IMU (I2C)"] -->|"roll / pitch & raw accel"| SIM["aquarium.lua / fishing_input.lua"]
  MIC["I2S 麦克风 (8kHz 32-bit)"] -->|"16ms RMS 拍手检测"| SIM
  KEY["实体按键 / BLE 手柄"] -->|"HOME / A / SELECT"| SIM
  SD["MicroSD (FAT32)"] -->|"字体 .bin / 鱼图 .bmp / settings.0,1.json"| MAIN["main.lua (LVGL 320x240 @ 30FPS)"]
  WIFI["Wi-Fi + httpd"] <-->|"控制页 /state /settings /feed"| WEB["web.lua + control.html"]
  SIM --> MAIN
  WEB <--> SIM
  MAIN -->|"RGB565 Canvas"| LCD["320x240 IPS 屏 + 分光棱镜"]
```

> **远期 Phase 2（5 屏物理鱼缸）说明**：仓库根目录 `src/sim.js` 保留了 5 屏 3D 鱼缸仿真原型（60×40×30 cm 比例，前/后 3:2、左/右 3:4、顶 2:1，对应 480×320 / 240×320 / 480×240 SPI LCD）。当前文档聚焦已完成 1:1 复刻的单屏 HoloCubic 硬件落地，后续扩展多屏时再单独补充五屏主控与多路压电敲击传感器 BOM。

---

## 2. 硬件准备与组装检查（首次上电前）

### 2.1 方案 A（成品 HoloCubic）检查清单
1. **检查棱镜清洁度**：用超细纤维眼镜布轻拭分光棱镜与屏幕表面，避免指纹和灰尘在纯黑背景下反光。
2. **确认屏幕与棱镜朝向**：将主机平放于桌面，屏幕正面朝向自己；确认系统设置中的**陀螺仪零点校准**已正常（若水面初始歪斜，进入线条鱼缸后静置 **20 秒以上**也会自动平滑回正）。
3. **格式化 MicroSD 卡**：
   - 使用电脑将 MicroSD 卡格式化为 **FAT32**（分配单元大小默认 32 KB；64 GB 以上大容量卡在 Windows 下需使用第三方工具如 Rufus / DiskGenius 格式化为 FAT32）。
   - 确认卡内存在 `/apps/` 目录（在 HoloCubic Lua 中对应 `/sd/apps/`）。
4. **连接电源与 Wi-Fi**：插上 5V/1A 以上 USB-C 电源开机，在设备 `Settings` 中连接 2.4 GHz Wi-Fi，记下设备局域网 IP（例如 `192.168.1.120`）。

### 2.2 方案 B（DIY 搭板）关键注意事项
- **供电隔离**：ESP32-S3 Wi-Fi 发射瞬间电流可达 350–500 mA，务必为 3.3V 轨加装足够容量的去耦电容（100 µF + 100 nF），并让 INMP441 麦克风走线远离 SPI 屏幕时钟线，否则 I2S 噪声底过高会导致声控误触发。
- **IMU 安装方向**：`aquarium.lua` 与 `fishing_input.lua` 约定 `roll` 为前后俯仰角（**向后倾斜为负值**，`roll < -35°` 持续 `> 2.5 s` 触发观赏/钓鱼切换），`pitch` 为左右倾斜角；原始加速度以 `4096 LSB = 1 g` 换算。
- **黑色遮光腔体**：分光棱镜成像依赖高对比度纯黑背景，屏幕周围外壳内壁建议采用哑光黑材料，减少漏光。

---

## 3. 软件构建与安装部署流程

遵循本仓库 [AGENTS.md](../AGENTS.md) 规范（**方法进仓库，素材与构建产物留本地**），部署前先在电脑上运行构建脚本生成完整 SD 卡运行包。

### 步骤 1：在电脑端构建部署包

**前置环境**：Python 3.10+、Pillow（`pip install pillow`）、Node.js 18+（可选，用于 `npm run` 快捷命令）。

```bash
# 1. 进入仓库根目录
cd fish_tank

# 2. 构建完整 304 文件 HoloCubic 运行包（输出至 output/holocubic/fish_tank/）
python3 holocubic/tools/build_package.py
# 或使用 npm 脚本：
npm run build:holocubic

# 3. 校验运行包完整性（字体、282 张 RGB565 BMP、PNG、app.info、info.html）
python3 holocubic/tools/verify_package.py
# 或：
npm run verify:holocubic
```

> **使用原版写实素材（可选）**：  
> 默认构建会使用内置程序化生成的热带鱼和 6 套水草缸景，开箱即用。  
> 如果本地已准备好 `Aquarium_Espresso` 源素材（`espresso-fish-atlas.png` 与 `espresso-scenes/bg2.png`–`bg7.png`），可放到 `DATA_ROOT/art/espresso/`，或通过 `--espresso-src` 指定目录重新打包：
> ```bash
> python3 holocubic/tools/build_package.py --espresso-src /path/to/espresso-art
> python3 holocubic/tools/verify_package.py
> ```

构建完成后，确认 `output/holocubic/fish_tank/` 根目录结构如下（**总计 304 个文件，约 1.35–1.40 MiB**）：

```text
output/holocubic/fish_tank/
├── app.info                  # 应用元数据（Launcher 识别入口）
├── main.lua                  # 主入口脚本（320x240 LVGL 30 FPS）
├── aquarium.lua              # 双模式鱼缸仿真核心
├── espresso.lua              # Style 2 写实水族箱引擎
├── plants.lua                # Style 1 三种线条水草
├── fishing.lua               # 钓鱼小游戏逻辑与绘制
├── fishing_input.lua         # Home 键、蓝牙手柄、后倾手势输入
├── microphone.lua            # I2S 声控拍手检测
├── web.lua                   # WebUI 路由与双槽掉电安全保存
├── control.html              # 网页控制面板
├── espresso-ui.js            # 写实模式前端选鱼与图片转 BMP 上传
├── info.html                 # 双语简介页（已自动内嵌 main.png Base64）
├── main.png                  # 144x144 应用图标
├── aquarium-ascii.bin        # LVGL v8 8x14 ASCII 字体
├── x-tail.bin                # LVGL v8 叉尾鱼专用字体
├── plume-small.bin           # LVGL v8 羽纹鱼紧凑字体
├── CREDITS.txt               # 开源鸣谢
├── LICENSE                   # GPL-3.0 协议
├── line/
│   ├── choices.png           # 水母与水草预览图
│   └── j0.bmp .. j15.bmp     # 16 帧 RGB565 线条水母动画
└── espresso/
    ├── LICENSE.txt           # Aquarium_Espresso MIT 协议
    ├── scenes.png            # 6 种缸景缩略图
    ├── fish-picker.png       # 13 种热带鱼选鱼条
    ├── bg2.bmp .. bg7.bmp    # 6 张 320x155 暗水造景 RGB565 背景
    └── f1l0.bmp .. f13r9.bmp # 13 种鱼 × 左右 × 10 姿态（260 张 RGB565）
```

---

### 步骤 2：部署到 HoloCubic（两种方式任选其一）

#### 方式 2A：读卡器直拷 MicroSD 卡（最稳妥、最快）

1. 将 HoloCubic **断电**，取出 MicroSD 卡插入电脑读卡器。
2. 将 `output/holocubic/fish_tank` 整个文件夹复制到 SD 卡的 `/apps/` 目录下，确保最终路径为：
   - `/apps/fish_tank/app.info`
   - `/apps/fish_tank/main.lua`
   - `/apps/fish_tank/main.png`
   - `/apps/fish_tank/line/j0.bmp`
   - `/apps/fish_tank/espresso/bg5.bmp`
   > **常见错误**：不要多套一层目录（如 `/apps/fish_tank/fish_tank/main.lua`），否则 Launcher 无法识别。
3. 在电脑上**安全弹出** SD 卡，插回 HoloCubic 并重新上电。

#### 方式 2B：Wi-Fi 局域网免拔卡推送（适合反复调试）

确保电脑与 HoloCubic 在同一局域网，假设设备 IP 为 `192.168.1.120`：

- **图形界面**：浏览器打开 `http://192.168.1.120/devtools/`，在文件管理中进入 `/sd/apps/`，新建 `fish_tank`、`fish_tank/line`、`fish_tank/espresso` 并上传对应文件。
- **命令行一键批量推送**（调用固件原生 `/api/system/fs` 接口，无需依赖 DevTools 服务）：

```bash
python3 - <<'PY'
import pathlib, urllib.parse, urllib.request

DEVICE = "http://192.168.1.120"  # 替换为你的 HoloCubic 局域网 IP
SRC = pathlib.Path("output/holocubic/fish_tank")
DST = "/sd/apps/fish_tank"

def call(method, path, data=None):
    req = urllib.request.Request(DEVICE + path, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/octet-stream")
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status

for rel_dir in ("", "/line", "/espresso"):
    q = urllib.parse.quote(DST + rel_dir, safe="")
    try:
        call("POST", f"/api/system/fs/mkdir?path={q}")
    except Exception:
        pass

files = sorted(p for p in SRC.rglob("*") if p.is_file())
for idx, f in enumerate(files, 1):
    rel = f.relative_to(SRC).as_posix()
    q = urllib.parse.quote(f"{DST}/{rel}", safe="")
    call("PUT", f"/api/system/fs/upload?path={q}", f.read_bytes())
    if idx % 30 == 0 or idx == len(files):
        print(f"Uploaded {idx}/{len(files)}: {rel}")
PY
```

---

### 步骤 3：设备端扫描并启动应用

1. 在 HoloCubic 桌面（Launcher）界面**短按 `DOWN` 键**触发应用重扫（`app.rescan()`），或直接重启设备。
2. 在应用列表中找到 **赛博鱼缸（Cyber Fish Tank）** 图标，按确认键启动。
3. 首次启动默认进入 **线条鱼缸（Style 1）· 观赏模式**。

---

### 步骤 4：打开 WebUI 网页控制面板

1. 确保手机或电脑与 HoloCubic 在同一局域网。
2. 在浏览器打开设备主页 `http://<设备IP>/main` 点击进入当前应用控制页，或直接访问：
   ```text
   http://<设备IP>/fish_tank/
   ```
3. 在控制页中可以实时调整（所有修改自动防抖保存至 SD 卡双槽 `settings.0.json` / `settings.1.json`）：
   - **显示风格**：切换「线条鱼缸」与「写实水族箱」
   - **互动模式**：切换「观赏」与「钓鱼」（含简单 1.5s / 中等 1.0s / 困难 0.56s 三档难度）
   - **线条模式配置**：小鱼（≤ 10 条）、大鱼（≤ 10 条，含线条水母）、3 种水草（≤ 6 丛）、气泡（0–12）、线条螃蟹（0–2）
   - **写实模式配置**：6 种缸景、6 组鱼群（每组 0–4 条，13 种热带鱼）、气石模式、水波光影、**自定义背景与透明 PNG 鱼图导入**
   - **投喂设置**：自动间隔、声控灵敏度（关/低/中/高）、出粮量、饥饿度，以及点击 **「立即投喂」** 手动撒粮。

---

## 4. 设备端物理交互速查

| 操作 | 触发方式 | 效果 |
|---|---|---|
| 晃动水面 / 倾斜水流 | 轻轻左右或前后倾斜主机 | 水面、鱼群、气泡、鱼粮与鱼线随重力倾斜晃动 |
| 静置自动回正 | 倾斜放置后保持静止超过 **20 秒** | 水面以学习到的新零点缓慢恢复水平 |
| 摇晃投喂 | 0.36 秒内连续两次短促晃动（观赏模式） | 触发大浪花并落下一份鱼粮（3–8 粒） |
| 拍手 / 轻敲投喂 | 拍手或轻敲桌面（声控开启且观赏模式） | I2S 麦克风检测瞬态声压并投喂 |
| 切换观赏 ↔ 钓鱼 | 主机**向后倾斜超过 35° 并保持 > 2.5 秒** | 切换模式并写入持久化配置；钓鱼时自动暂停投喂与声控 |
| 抛竿 / 收竿 | 短按主机 **`HOME`** 键，或蓝牙手柄 **`A`** 键 | 钓鱼模式下抛竿；鱼咬饵（鱼线下顿 + 粮屑）时再按收竿 |
| 退出应用 | 长按主机 **`HOME`** 键，或蓝牙手柄 **`SELECT` / `HOME`** 键 | 停止定时器/声控/HTTP 路由并释放全部 LVGL 与图像句柄后返回桌面 |

---

## 5. 真机上电验收清单

完成硬件部署后，按以下清单逐项验证并记录：

- [ ] **识别与图标**：Launcher 中正常显示「赛博鱼缸」名称与图标，详情页可正常加载 `info.html` 且中英切换正常。
- [ ] **Style 1 渲染**：320×240 纯黑背景经棱镜成像清晰；水面波浪、4 条默认鱼、水草、螃蟹、气泡流畅运行无花屏。
- [ ] **水母与全种类切换**：在 WebUI 开启线条水母与全部 8 种鱼、3 种水草，无卡顿或内存报错。
- [ ] **IMU 倾斜与回正**：左右倾斜水面明显倾斜；保持不动 > 20 秒后水面平滑回正；连续轻摇可触发投喂。
- [ ] **I2S 声控投喂**：在 WebUI 查看实时 `RMS` 数值，拍手后状态更新且鱼群追食鱼粮并出现 `*` 咬食火花。
- [ ] **Style 2 写实模式**：切换至「写实水族箱」，背景与 12 条热带鱼正常加载，帧率接近 30 FPS；切换 6 套缸景与自定义 PNG 导入正常。
- [ ] **钓鱼闭环**：后倾 > 35° 保持 > 2.5 秒进入钓鱼，短按 `HOME`（及蓝牙手柄 `A`）抛竿，咬饵收竿后鱼飞入右上角计数器，15 秒后新鱼从缸边游入。
- [ ] **掉电持久与干净退出**：修改配置后断电重启配置保留；长按 `HOME`（或手柄 `SELECT`/`HOME`）正常退出且重复进入 3 次无内存泄漏。

---

## 6. 常见问题排查（Troubleshooting）

| 现象 | 可能原因 | 解决方法 |
|---|---|---|
| Launcher 找不到「赛博鱼缸」 | 目录层级错误，或未触发重扫 | 确认路径为 `/sd/apps/fish_tank/app.info`（不能多套一层目录）；在桌面短按 `DOWN` 键重扫或重启设备 |
| 切换写实模式后自动退回线条模式 | `espresso/` 下缺少 `.bmp` 文件或 SD 卡读取失败 | 运行 `npm run verify:holocubic` 检查本地包完整性（应为 304 个文件），重新完整拷卡；查看控制页顶部 `notice` 具体缺失文件名 |
| 控制页显示「麦克风不可用」或「麦克风忙」 | 硬件无 I2S 麦克风，或其它后台服务占用 I2S 通道 0 | 若无麦克风可将声控灵敏度设为「关闭」；若有占用，关闭冲突音频服务后应用每 5 秒会自动重试 |
| 拍手太容易误触发 / 触发不了 | 环境底噪过高或灵敏度档位不合适 | 观察控制页实时 `RMS`（悬停状态栏可见），在「低 / 中 / 高」三档之间切换 |
| 网页保存提示「尚未保存，正在重试」 | 手机与设备不在同一 2.4G Wi-Fi 或设备已退出应用 | 确认设备仍运行在赛博鱼缸界面且 IP 可达；应用支持断线重连和 409 版本冲突自动合并 |
| SD 卡无法保存设置（HTTP 500） | MicroSD 卡写保护、松动或文件系统异常 | 断电重新插拔 SD 卡，在电脑端执行磁盘修复或重新格式化为 FAT32 |
