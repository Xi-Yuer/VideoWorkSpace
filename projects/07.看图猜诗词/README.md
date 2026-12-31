# 小山芝士 · 看图猜诗词

每题用一幅 9:16 无字图猜一句诗或一联，点选一至两个提示字，倒数后原位逐字揭晓。首版代码待本机验收，示例是缺图草稿。[栏目设计](FORMAT.md) · [协作指南](AGENTS.md) · [素材说明](assets/README.md)

## 开始制作

使用 Node 24、npm、FFmpeg、ffprobe 和 Google Chrome。macOS 本机语音需 say 和 Tingting。首次在工作区根目录运行一行命令。

```sh
cd "projects/07.看图猜诗词" && npm ci && npm run dev
```

之后在栏目目录执行 `npm run dev`。打开 [制作台](http://127.0.0.1:4183)，端口由 PICTURE_POETRY_WORKBENCH_PORT 覆盖。Chrome 不在默认位置时设置 CHROME_PATH。工作区共享根目录 .env，独立运行读本项目 .env，可参考 .env.example。系统环境变量优先，网页只显示密钥是否已设。模型设置会影响使用共享文件的其他栏目。

1. 首次启动将 content/episodes 下的诗词样例导入空库。打开第 001 期看五题草稿，或新建一期。制作台和 CLI 之后以 SQLite 为准，编辑示例 JSON 不会覆盖本机内容。每期默认五题，支持 1 至 10 题。编辑后稍候自动保存，等到显示已保存再关闭页面。
2. **题单与插画**。主题留空随机选诗，或填写作者、朝代、节令、难度等。可锁定选题，单换、补齐空位、手填或粘贴。换题保留候选，本期跳过只限制当前题单。丢弃诗句或整首作品长期生效，可在诗词库恢复。完整原诗、上下句、版本定位和朗读分开保存。请自行核对异文、署名、典故和多音字。
3. 先看语境、典故、画面策划和完整提示词。可只重写策划，费用按文本模型计算。选择画风后，先生成或上传一张图并核验，再补齐缺图。上传 PNG、JPEG、WebP，最大 10 MB，竖图宽至少 720 像素。画面与风格变更后核验主体、时代、手势、文字、遮挡与误导线索。题图锁定同时保留题目，需先解锁才能换题。历史版本从图片库选回。
4. 依次点字设置先后，渐进模式剩两秒补第二字。可改倒数、位置、字距、裁切、遮罩、Logo 和封面题。右侧看题面、揭晓和答案。缺图只显示占位提示。
5. **主持台词**。可用往期首尾、DeepSeek 重写或手工编辑。逐段试听、重录，按需开启作者和解读。完成编辑后回第一步补充真实版本定位和全期审核说明并确认审核。修改内容会回到草稿。
6. **预览与导出**。合成预览后核对完整音画，再选 1080p 或 4K。题面与答案图按需另存。归档要求审核后有对应版本的预览，归档时保存题单和混音索引，修订保留旧档。回收站可恢复原期号。永久删除移除期列表记录，已导出及归档的用题历史、素材、快照和成片保留，不自动回收磁盘空间。

## 模型与计费

DeepSeek 收到主题、候选避重信息或待策划诗句，图像服务收到原诗、语境、风格和画面要求，配音服务只接收相应朗读文本。选择本机图像需自己上传。模型设置支持百炼和火山，图像尺寸及具体固定模型见 src/providers/cloud.ts，服务端可用性待账户实测。只用已有授权和预算，控制台价格为准。

本栏目在 local/spend.json 按估算上限预留费用，SQLite 记录单期请求。单期预算在制作工具调整，仍受 BUDGET_CNY 累计上限约束。语音按文本、模型、音色和录次复用，生图按完整提示词和模型参数复用，重画主动新请求。失败时先核对服务记录和账单，状态不明的请求会阻止本期后续扣费。核实后在制作工具中确认，已预留金额保留。请同时备份 local/、public/generated/ 和 outputs/，不要只拷贝数据库。

## 命令行与批次

下列命令在本栏目运行，由使用者验收。模板的 Python 检查只读随仓库的 JSON 文件，npm 命令读取本机库。首期示例的出处和画面未核，离线仅作排版样片，使用本机语音，不调用模型。
```sh
npm run typecheck
npm test
python3 tools/check_batch.py content/batches/pilot.json
npm run check -- --batch pilot --offline
npm run preview -- --episode poetry-001 --offline
npm run render -- --episode poetry-001 --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p --retry-failed
```
正式批次在 content/batches 新建与文件同名的 batch_id，episodes 填本机期号。先检查清单、重复、预算和代表样片。正式导出需要已核全期和真实题图，未缓存语音可能计费。CLI 不自动补图或出题。
```sh
npm run check -- --batch pilot --online --final
npm run batch -- --batch pilot --online --quality 4k --stills
npm run batch -- --batch pilot --online --quality 4k --stills --retry-failed
```
制作工具支持选多期导出。相同参数及版本可重跑失败项，题单变化后用普通导出。--force 另建版本。目录为 outputs/批次/期号/vNNN/，单期 CLI 为 single，制作台单期为 workbench。批次根目录 report.json 记录请求、复用、成功和失败。版本内含 video.mp4、cover.jpg、caption.txt、episode.json、script.json、manifest.json、audio.wav、logo.png、originals/，可选 questions/ 和 answers/。本地保存，不自动发布。封面和成片需人工看画面、听读音，ffprobe 规格检查不能代替听审。
