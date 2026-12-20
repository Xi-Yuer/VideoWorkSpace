# 小山芝士 · 看图猜成语

五张无字插画，五道成语。看图作答，倒数后逐字揭晓；配拼音、释义和普通话朗读，最后一屏复盘。适合成年人，也可以亲子同猜。[栏目设计](FORMAT.md) · [协作规则](AGENTS.md) · [素材来源](assets/README.md)

## 开始制作

在项目目录运行。需要 Node 24、npm、Chrome、FFmpeg 和 ffprobe；macOS 离线配音使用 `say` 及婷婷声线。

```sh
npm ci
npm run dev
```

打开 [制作台](http://127.0.0.1:4180)。默认只监听本机；此栏端口可用 `IDIOM_WORKBENCH_PORT` 覆盖。工作区内共用根目录 `.env`，系统环境变量优先；独立运行时用本项目 `.env`，参考 `.env.example`。网页读取模型和音色选项，不返回凭据。

1. 在期列表打开示例或新建一期。DeepSeek 可以随机或按主题出整期，也可单换一题或补全手填成语。核对拼音、释义和来源。已保存期、归档及使用记录参与避重。
2. 选择统一风格版本。先单独验证一张代表图，再给其余题补图。一道题可上传、重画、选用历史版本；五张题图可并排核验。文字、误导线索和画风由编辑看图检查，不以文件规格代替内容检查。背景图库单独选择。
3. 确认片头、片尾、五题读稿和释义。完整释义、例句、近反义词和典源在揭晓后的词典卡分行展示。近反义词可在题目里用顿号分隔，没有就留空。短释义单独供朗读，AI 生成时不超过 24 字。可单句试听、用往期片头片尾或重写。设置倒数、是否读释义、是否播放提示；修改后保存并合成新预览。
4. 通过题面、揭晓、答案及时间轴检查音画，选择 1080p 或竖屏 4K，导出视频、封面及发布文案。保存的预览与导出共用同一帧表。归档锁定题单，旧版成片不覆盖。

## 命令行

```sh
npm test
npm run typecheck
python3 tools/check_batch.py content/batches/pilot.json
npm run check -- --batch pilot --offline --quality 1080p
npm run prepare -- --episode idiom-001 --offline
npm run studio -- --episode idiom-001 --offline
npm run render -- --episode idiom-001 --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p --retry-failed
npm run batch -- --batch pilot-2 --offline --quality 4k
```

离线使用主题底图、`public/fixtures/idiom-001/` 或 `public/fixtures/idiom-002/` 的自绘预览插画及本机语音，不请求模型。首期是指定的五题开发样例；新一期自动出题使用成人难度规则。正式制作先运行 `npm run check -- --batch pilot --online --final`，确认题单和五张题图均已核、费用在预算内，再运行 `npm run batch -- --batch pilot --online --final`。离线及待核内容只作样片。不自动发布。

输出在 `outputs/<批次>/<期号>/vNNN/`，单期默认 `single`，制作台单期用 `workbench`。每版含 `video.mp4`、`cover.jpg`、`episode.json`、`script.json`、`caption.txt`、`manifest.json`。批次根目录的 `report.json` 记录结果和重跑命令。重试要求相同清单和参数，修改输入后使用普通批次命令重新计算复用。

两期样片验收记录在 `outputs/pilot/acceptance.json`。`pilot` 是浅色水墨首期，`pilot-2` 是暗金书卷 4K，专门复测开启语音提示及较长录音。在项目根目录运行 `python3 tools/review_frames.py --all <成片版本目录>`，可从实际导出的 MP4 抽取五题的题面、揭晓过程与完整答案。成片版本目录以批次 `report.json` 里的 `dir` 为准；去掉 `--all` 可另外查看倒数结束前与复盘尾帧。

## 素材与费用

风格版本存于 `content/styles/`。题图、背景、话术和预算记录分别保存；备份 `local/`、`.cache/`、`public/generated/` 和 `outputs/`，不用 `.env` 和产物覆盖其他栏目。生图、配音和 DeepSeek 的请求只在选用对应服务时发生。配置元/张及元/万字符单价后才估价，账单以供应商为准。请求状态未确认时不自动重发；先核对服务记录、账单及本地 `.pending` 记录。
