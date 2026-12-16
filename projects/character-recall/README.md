# 单字认读挑战

**配置位置**　在 VideoWorkSpace 内，命令行与制作台统一读写工作区根目录的 `../../.env`，忽略本栏目下的 `.env`。独立克隆后才使用栏目根目录的 `.env`。系统环境变量优先。模型设置跨栏目生效，端口和浏览器路径修改后需重启。

小山芝士 · 每期五题。先认一个字，三秒后补成词语，再等一秒半，跟着读「杳，杳无音讯」。[画面与题库规则](FORMAT.md) · [协作指南](AGENTS.md) · [素材来源](assets/README.md)

## 制作台

独立运行，使用 Node 24、npm 11、Google Chrome、FFmpeg 和 ffprobe。macOS 离线配音需要 say 和普通话 Tingting。Node 22.12 需要启用实验性 SQLite，推荐 24。非标准 Chrome 位置设置 CHROME_PATH。首装按锁文件安装。

```sh
npm ci
npm run dev
```

打开 [本机制作台](http://127.0.0.1:4178)，可用 WORKBENCH_PORT 改端口。改动程序后重启并刷新。第一期可直接用「试用示例稿」体验配音预览。

1. 打开制作台默认显示期列表。点击已有期的题单进入编辑，或点「新建一期」，用 AI 随机五题、按主题挑选或手动填词。点选词卡，再点「目标字」选择单独展示的字。随机、按主题选题和换题会向模型发送本栏目所有已保存题单（含草稿和归档）及导出版本的目标字和完整词，并在本地再次过滤。同一期同题只计一次。当前编辑题目仅临时避重，未采用的候选和旧 SQLite 记录不计入。默认按双字词、四字成语、三字词、双字词、四字成语的顺序出题。候选不足时显示过滤原因和缺少的类型，保留原题单。点「保留并补题」才会再请求一次，已有五题也可点「使用现有五题（不限比例）」。按主题挑选可指定只出四字成语。AI 补全词条保留已填释义与完整词条。逐项校对后保存。
2. 右侧「单字／组词／揭晓」检查排版。默认浅色水墨，可切换暗金书卷。选用本期图片、跨期复用或生成新图。封面截取首题倒数时的单字。检查背景没有暗示答案的物体。
3. 在「主持台词」生成、修改或单独重写开场和收尾。中间五句由程序固定生成。在「预览与导出」合成七段语音，检查完整时间轴和词典卡，再导出。单期输出在 outputs/workbench/期号/v编号。默认 4K，调试可选 1080p。
4. 批量制作时将已保存期号写入 [批次清单](content/batches/pilot.json)。批次编号须与文件名相同。批量命令按期号和题目内容匹配最近合成的台词，本机稿与联网稿分开。修改任意题目后需重新合成。联网模式使用所选图片，无选图时依据图片配置与提示词备料。离线命令固定使用本地主题图和本机声音。

制作台和批量导出都会逐帧检查 30 fps 时间戳、固定页眉、补词动画、静止提示和词典卡。遇到零星坏帧时，按原时间轴单独重画，重新编码视频并原样复制音轨，再完整复检一次。超过 8 帧页眉损坏、时间戳错误或复检失败时停止该期交付并清除异常渲染缓存。通过后 `manifest.json` 的 `quality.checkedFrames` 记录检查帧数，`quality.repairedFrames` 记录重画的帧号（从 0 开始）。旧版成片保留，缺少逐帧检查记录的版本在重新导出时重新制作。

## 离线验证与批量生产

```sh
npm test
npm run typecheck
python3 tools/check_batch.py content/batches/pilot.json
npm run check -- --batch pilot --offline --quality 1080p
npm run prepare -- --episode read-001 --offline
npm run studio -- --episode read-001 --offline
npm run render -- --episode read-001 --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p
npm run batch -- --batch pilot --offline --quality 1080p --retry-failed
```

退出 Studio 后再渲染。单次只运行一项制作任务。批次先核对预计费用与重复项，先检查代表样片再扩量。两期示例分别覆盖浅色双字与成语、暗金三字与成语。默认画质为 4K，省略 --quality 1080p 时生效。

- 输出在 outputs/single 或 outputs/批次编号。每个版本包含 video.mp4、cover.jpg、caption.txt、script.json、episode.json 和 manifest.json。报告为批次下的 report.json。输入相同且校验匹配时复用，已有版本不覆盖。
- 只用相同参数和清单重试失败期。若已成功期的素材、程序或参数发生变化，用普通 batch 重新检查。发生计费状态不明时先核对账单。两期 1080p 样片 v001 完成后，可执行 python3 tools/verify_retry.py 在临时副本测试错误隔离和复跑。
- 离线和草稿仅作预览。核过内容后在期文件填写 reviewNote，改 review 为 checked。归档用于锁定编辑，不能代替审核。联网正式生产先执行 npm run check -- --batch pilot --final，再执行 npm run batch -- --batch pilot --final。正式模式要求已核题单和云端图片、配音。

## 配置和备份

本机「模型设置」或 .env 配置 DeepSeek、百炼、火山引擎，字段见 .env.example。选题、补词条、重写和生成稿件会向对应服务传送题单、选题要求或近期文案，云端配音发送朗读文本，生图发送提示词。仅使用获准的服务和费用上限，未配置时用离线示例。不要把密钥或学生信息写入内容和报告。

题单、清单在 content 下。备份 local 内的候选原稿、配图、原稿、已合成稿和费用记录，同时保留 outputs 和 .cache 中的媒体缓存。两个栏目共享环境配置，素材、缓存和费用记录各自维护。程序不会自动发布。
