# 小山芝士 · 2026，最后一道语文题

2026 年 12 月 31 日跨年特别篇。单片工程，在 Mac 上直接使用 Metal 和 FFmpeg。独立素材已放入 assets，不依赖其他栏目、浏览器、制作台、外部 API 或密钥。仅用于重现本期，未做成通用栏目制作台。

## 重做本期

在本目录运行

```sh
bash tools/export.sh
```

在工作区根目录也可以运行 `bash projects/08.跨年特别篇/tools/export.sh`。需要可以访问 Metal 的 macOS 会话。随片保留的三条音轨均可在本机复用。新版本写入 `outputs/newyear/last-2026/vNNN/`，保留旧版。video.mp4 为 1080×1920 / 60 fps 视频，mobile.mp4 为 720×1280 / 30 fps 预览，cover.jpg 是另排的封面。题目与旁白快照在 episode.json，封装信息在 streams.json。录音与排版已固定，改动文稿需要同步更新音轨与代码时间轴。

本次系统使用 Apple Silicon、Apple Clang 和 Metal，Homebrew 的 libpng 1.6.58 与 FFmpeg 8.1（含 libx264），Python 3.13。新机器要先装 Xcode 命令行工具、`brew install libpng ffmpeg`，然后在项目内用 `python3 -m venv .venv && source .venv/bin/activate && python3 -m pip install -r requirements.txt`。需有系统宋体、楷体、行楷和 Baskerville，字体文件不随工程分发。

## 文件

- [分镜和时间](FORMAT.md) 与 [题面、答案、配音台本](content/episodes/last-2026.json)。
- [素材清单](assets/README.md)。使用范围限本次交付和本地重做。
- src/type.py 生成字形、纹理、书页、月亮和灯笼。src/mix.py 混合配乐、旁白、拟音与倒数音效。
- src/film.mm 控制透视书页、金字转动、旧题相框、年份粒子及烟花轨迹。src/film.metal 做纹理采样、辉光、色彩、水波倒影和小舟合成。
- 只读脚本 tools/check_batch.py 来自工作区模板，未运行。成片交由作者检查画面、内容和听感。
