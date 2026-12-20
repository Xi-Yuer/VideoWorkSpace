# 小山芝士 · 诗词飞花令

每期十题，同一个字在不同诗句之间飞动。前九题听上句接下句，每题两秒。第十题给下句补上句，三秒。倒数结束后响起提示音，答案逐字出现，保留完整诗联供对照。只朗读题面。两期离线草稿分别用「月」和「山」演示水墨与暗金主题。[栏目设计](FORMAT.md) · [操作约定](AGENTS.md) · [素材说明](assets/README.md)

## 启动制作台

使用 Node 24、npm 11、Google Chrome、FFmpeg 和 ffprobe。离线语音需要 macOS 的 say 和 Tingting。非标准 Chrome 位置用 CHROME_PATH。已有依赖可直接执行第二条。

```sh
npm ci
npm run dev
```

打开 [本机制作台](http://127.0.0.1:4179)。端口可用 WORKBENCH_PORT 覆盖。工作区内共用根目录的 .env，系统环境变量优先。模型设置会影响三个栏目。独立克隆时在本仓按 .env.example 设置，密钥不入库。

1. 在期列表打开已有期或新建一期。留空令字让 AI 自选，填一个汉字则定向出十题。整组选诗会替换当前编辑中的题单。可单独换题，候选不足时使用「保留并补齐」。完整题单才能保存，未保存内容刷新会丢失。手工录入按原诗顺序，上下句不加标点。
2. 选择题号检查动画。单题循环为无声排版预览，朗读时长暂按 42 帧。校对半句、诗名、作者和出处，留意异文和多音字。用「看题面」「播放揭晓」「看答案」核对时间和排版。封面与背景提供 12 种画法、6 类共 24 个场景，两种底色各 288 组提示词。任选组合或「换个灵感」，可手动改写、复用图库或生成无字背景。选择提示词不收费，使用本机主题图时不生新图。确认图片本身不含文字。
3. 保存后试用示例稿，或生成主持稿、选用往期台词。可单独重写开场和收尾。中间十句按题面自动确定。示例稿用本机配音，联网稿按模型设置配音。合成后检查实际音画时间轴，切换标签或重新打开本期可恢复匹配的稿件与预览。
4. 本地导出可选 1080p 或 4K，默认 4K。工作台输出在 outputs/workbench。归档会锁定题单，删除未归档期会重编号并更新批次，已导出版本保留。

## 离线验证与批量出片

从本仓根目录执行。默认不发布。离线使用随仓主题图与本机配音，费用为零。

```sh
npm run typecheck
npm test
python3 tools/check_batch.py content/batches/pilot.json
npm run check -- --batch pilot --offline --quality 1080p
npm run render -- --episode poem-001 --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p --retry-failed
```

单期在 outputs/single，批次在 outputs/pilot。每版目录有 video.mp4、cover.jpg、caption.txt、script.json、episode.json、manifest.json。episode.json 与 manifest.json 包含答案和制作数据，只留本地。 批次报告见 outputs/pilot/report.json。相同签名和文件校验通过时复用，补跑时须保持清单与参数一致。只准备音画可用 npm run prepare -- --episode poem-001 --offline。

## 模型与审核

选诗与主持稿使用已配置的 DeepSeek。每次选诗、单换、补题各发一次请求，携带令字、最多 80 条避重复诗句和最多 16 个历史令字。只将候选放到编辑区，保存或导出后才计入历史。AI 提供风景意象，生图需另行操作。主持稿请求只用题面及近期台词，语音按句合成。百炼与火山配置沿用现有项目，价格以供应商为准，本机按 BUDGET_CNY 累计预留，记录在 local/spend.json，素材与音轨缓存分别在 .cache 和 public/generated。

批量正式导出前逐题补充 source 的版本定位，写全期 reviewNote 并把 review 改为 checked。先运行 python3 tools/check_batch.py content/batches/pilot.json --require-checked。确认授权和预算后，命令行去掉 --offline，先 check 再 batch，两次均加 --final。正式模式要求已核题单和非本机图音素材。制作台导出供编辑检查，不能替代审核。当前示例均为待核草稿。


导出后可用 `python3 tools/check_audio.py outputs/pilot/poem-001/v003` 比对本机预览与成片的各段人声、倒计时及揭晓音。请按实际输出替换版本目录，保留本机缓存。程序只核对音轨一致性，仍需人工核读音。

用 `python3 tools/review_frames.py outputs/pilot/poem-001/v003` 可从已导出的新版样片抽取 12 个画面生成 review.jpg。逐行查看开场、普通题、跨题转场、长句、反接与收尾。旧版 v001 若没有 reveal 时间字段，请保留原版并重新导出。
