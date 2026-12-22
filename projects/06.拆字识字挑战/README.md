# 小山芝士 · 拆字识字挑战

每期五题。先看拆开的两个或三个部件，倒数三秒后部件移到对应位置，过渡成标准汉字，再显示拼音、释义和朗读。默认浅色水墨，可切暗金书卷。制作台和命令行使用同一时间轴。

## 本地制作台

在本栏目目录安装。推荐 Node 24；最低 Node 22.13。媒体预览和导出需要 FFmpeg、ffprobe 和 Google Chrome；本机语音需要 macOS `say` 和婷婷普通话语音。非标准 Chrome 路径通过 `CHROME_PATH` 指定。

```sh
npm ci
npm run dev
```

访问 [本地制作台](http://127.0.0.1:4182)。端口用 `CHAR_MERGE_PORT` 改。工作区内继承根目录 `.env`，独立使用时读栏目自己的 `.env`；系统环境变量优先。可参考 `.env.example`。网页不返回密钥。模型配置跨栏目共享，本栏目自己的字库、费用、缓存和输出不会与别的栏目混用。

1. 在期列表打开样例，或新建一期。手填题目、从已采纳字库取题，或用 DeepSeek 批量出题、换题、补题。AI 只新增待审候选，不覆盖已编辑的题。核对后采纳或丢弃，再把采纳的候选选进题单。
2. 选主题并预览题面、合字、释义。保存一期、合成本机或配置的云端配音，再播放音画预览并导出 1080p 或 4K。预览会匹配题单和素材配置；改完题目或相关设置后需重新合成。
3. 把已保存的期号按顺序写进 `content/batches/` 的批次清单，批量导出用下述命令。两期示例是草稿，只作验收样片。

字库保存在 `local/characters.sqlite`，请备份。采纳和丢弃都按答案字长久保留。出题请求只发送主题、题数和排除用的汉字（含采纳、丢弃、待审和已用），不发送字库释义、出处、密钥或素材。返回后再按答案字和题面重查；不同拆法不能作为同字的新题。无合格新题时可手工补题，也可以主动再发起请求。不会自动请求或截断排除历史。

## 命令行验收与出片

```sh
npm run typecheck
npm test
npm run check -- --batch pilot --offline --quality 1080p
npm run render -- --episode merge-001 --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p --retry-failed
```

`check` 不调用外部服务。`--offline` 只用随仓主题图和本机配音。首次出片前抽查倒数最后一帧与揭晓第一帧、重复部件合拢、释义是否完整、朗读是否清楚。单期位于 `outputs/single/`，制作台导出在 `outputs/workbench/`，批次使用 `outputs/<批次>/`。每期每版目录提供 `video.mp4`、`cover.jpg`、`episode.json`、`script.json`、`caption.txt` 和 `manifest.json`；批次另有 `report.json`。内容核对记录和制作数据留在本地。

正式批量出片先核对题单并补齐来源与校对说明，用 `--final` 预检及导出。如果要使用配置的云端素材，再去掉 `--offline` 并核对授权及费用。联网图音按所选百炼或火山引擎配置计费；AI 出题仅在制作台主动操作时调用 DeepSeek。累计预留写入 `local/spend.json`，以实际账单为准。遇到请求状态未知先核对账单，不自动重试。

## 题型、来源和素材

`content/episodes/merge-001.json` 展示字段格式。部件按阅读方向填写：左右 `lr`、上下 `tb`、左中右 `lr3`、上中下 `tb3`、上二下一 `top-two`、上一下二 `bottom-two`。可以有重复部件；包围、穿插不在首版题型中。选择能实际拆成这些结构的字，不把偏旁换成不一致的同源独体字。释义限 36 字，单音节拼音写声调。例题是自拟待核草稿，AI 不算来源，使用前补充实际查阅的字典版本和位置。

小山芝士标识与两套主题的无字背景沿用前三栏本地素材，随本工程保留主题提示词。中文和拉丁字体分别使用本地 npm 包 Noto Serif SC、EB Garamond，授权随字体包提供。离线语音来自 macOS，只作样片验收；正式使用云端素材前核对平台授权。
