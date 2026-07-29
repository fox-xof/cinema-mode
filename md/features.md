# Cinema Mode 功能文档

> Netflix 风格本地媒体浏览器 — 在浏览器中沉浸式浏览照片与视频

## 概述

Cinema Mode 是一个基于 Node.js + Express 的本地 Web 应用，提供类 Netflix 的暗色影院界面来浏览、预览和播放本地文件夹中的照片与视频。

| 维度 | 技术选型 |
|------|----------|
| 后端 | Node.js + Express 4.x |
| 前端 | 原生 HTML / CSS / JavaScript（无框架） |
| 视频处理 | FFmpeg（关键帧提取 + Faststart 优化） |
| 外部播放器 | PotPlayer 64-bit（可选） |
| 端口 | `127.0.0.1:3456` |

---

## 核心功能

### 1. 媒体扫描与展示

- 扫描指定文件夹中的所有图片和视频
- 支持格式：
  - **图片**: JPG, JPEG, PNG, GIF, BMP, WebP, TIFF, AVIF
  - **视频**: MP4, AVI, MOV, MKV, WMV, FLV, WebM, M4V, MPEG/MPG, TS, 3GP
- 按修改时间倒序排列
- 视频自动探测分辨率与宽高比

### 2. Netflix 风格网格布局

- **Hero 区域**: 前 6 个视频以大卡片 (Hero) 展示
- **视频行**: 每行 8 个，网格自适应列数
- **照片行**: 每行 8 个，不强制宽高比，以原图比例显示
- 暗色主题 + 红色强调色 (`#e50914`) + 毛玻璃效果
- 卡片悬浮缩放动画 (1.04x)、Shimmer 加载骨架屏

### 3. 多关键帧提取与循环预览

#### 提取策略

```
采样位置: 12% ── 31% ── 50% ── 69% ── 88% (共5帧)
提取方式: -skip_frame nokey (仅读取GOP I-frame)
```

- 跳过开头 12%（避免固定 Logo/标题画面）和片尾 12%
- 使用 `-skip_frame nokey` 仅读取编码器预设的关键帧，速度约 **1000+ FPS**，比逐帧解码快 ~110 倍
- 5 张关键帧缓存到 `.thumb_cache/` 目录，命名规则：
  - `{base64}.jpg` — 第 0 帧（主缩略图）
  - `{base64}_1.jpg` ~ `{base64}_4.jpg` — 第 1~4 帧

#### 悬停循环预览

- 鼠标悬停视频卡片时，5 张关键帧以 **900ms/帧** 循环播放
- 使用 `opacity` 交叉淡入淡出过渡 (`0.5s ease`)
- 鼠标离开后复位到第 0 帧
- 额外帧通过 `/api/thumbnails` 接口异步加载，不阻塞首屏渲染

### 4. 照片查看器

- 点击照片卡片进入全屏查看模式
- 原图比例显示（`object-fit: contain`），不拉伸不裁剪
- 支持左右箭头键导航、F 全屏、Esc 关闭
- 底部胶片条快速跳转

### 5. 视频播放器

- 内置 HTML5 `<video>` 播放器，支持所有浏览器原生控件
- HTTP Range 请求支持，实现视频拖拽跳转
- Faststart 优化：将 MP4 的 moov atom 前置到文件头部，缓存到 `.fast_cache/`
- 播放加载状态指示

### 6. PotPlayer 外部播放器集成

- 自动检测 PotPlayer 安装路径，按以下顺序查找：
  - `C:\Program Files\DAUM\PotPlayer\PotPlayerMini64.exe`
  - `C:\Program Files\PotPlayer\PotPlayerMini64.exe`
  - `C:\Program Files (x86)\DAUM\PotPlayer\PotPlayerMini64.exe`
  - `C:\Program Files\DAUM\PotPlayer\PotPlayerMini.exe`
  - `%LOCALAPPDATA%\Programs\PotPlayer\PotPlayerMini64.exe`
- 点击按钮一键用 PotPlayer 打开当前视频

### 7. 文件夹浏览器

- 列出所有磁盘分区（含卷标）
- 递归浏览文件夹树
- 权限拒绝提示
- 点击"打开此文件夹"确认选择

### 8. 会话持久化

- 通过 `config.json` 记住上次打开的文件夹
- 下次启动自动加载

### 9. 键盘快捷键

| 按键 | 查看器内 | 全局 |
|------|----------|------|
| ← / → | 上一个/下一个媒体 | — |
| Esc | 关闭查看器 | 关闭文件夹面板 |
| F | 切换全屏 | — |

---

## API 接口

| 端点 | 方法 | 参数 | 说明 |
|------|------|------|------|
| `/api/media` | GET | `dir` | 扫描目录中的媒体文件 |
| `/api/set-dir` | POST | `{dir}` | 设置媒体目录并持久化 |
| `/api/config` | GET | — | 获取当前配置 |
| `/api/drives` | GET | — | 列出所有磁盘分区 |
| `/api/browse` | GET | `dir` | 浏览文件夹层级 |
| `/api/open-potplayer` | POST | `{filePath}` | 用 PotPlayer 打开视频 |
| `/api/stream` | GET | `file` | 流式传输媒体文件（支持 Range） |
| `/api/thumbnail` | GET | `file`, `idx?` | 获取缩略图（`idx=0~4` 指定帧） |
| `/api/thumbnails` | GET | `file` | 获取视频所有可用缩略图 URL 列表 |

---

## 目录结构

```
cinema-mode/
├── server.js              # Express 服务端（核心逻辑）
├── package.json           # 依赖声明
├── start.bat              # 一键启动脚本
├── config.json            # 持久化配置
├── public/
│   ├── index.html         # 前端页面
│   ├── script.js          # 前端交互逻辑
│   └── style.css          # 暗色影院主题样式
├── .thumb_cache/          # 视频关键帧缩略图缓存
├── .fast_cache/           # Faststart 优化后的视频缓存
├── md/                    # 文档
└── node_modules/          # 依赖
```

---

## 缓存说明

| 缓存目录 | 内容 | 命名规则 |
|----------|------|----------|
| `.thumb_cache/` | 视频关键帧缩略图 (JPEG, 640×360) | `{base64}.jpg` + `{base64}_{1..4}.jpg` |
| `.fast_cache/` | Faststart 优化后的 MP4 | `{base64}.mp4` |

- 缓存文件可安全删除，下次访问会自动重建
- 缩略图单帧约 10~30KB，5 帧/视频约 50~150KB

---

## 启动方式

```bash
# 方式一：双击
start.bat

# 方式二：命令行
npm start
# 或
node server.js
```

浏览器自动打开 `http://127.0.0.1:3456`

---

## 依赖

- **Node.js** ≥ 14
- **FFmpeg**（需安装在 `C:\Program Files\AIGO\ffmpeg.exe`，或修改 `server.js` 中的 `FFMPEG_PATH`）
- **PotPlayer 64-bit**（可选，用于外部视频播放）
