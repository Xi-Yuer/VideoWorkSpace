# 提笔忘字挑战

**配置位置**　在 VideoWorkSpace 内，命令行与制作台统一读写工作区根目录的 `../../.env`，忽略本栏目下的 `.env`。独立克隆后才使用栏目根目录的 `.env`。系统环境变量优先。模型设置跨栏目生效，端口和浏览器路径修改后需重启。

听一遍，给你三秒，两个字先左后右写出来。每期五词，九比十六竖屏，结尾一页复盘。项目可以独立克隆，题单、主题、素材和渲染流程分别维护。设计节奏见 [FORMAT.md](FORMAT.md)，智能体操作见 [AGENTS.md](AGENTS.md)。

## 制作台

在题单或主持台词页点「选用往期台词」，可选整组，也可跨期搭配开场和收尾。确认后保存为本期稿件，中间五题由本期内容生成。读取和选用均在本机完成，合成配音另按现有配置执行。制作台 AI 返回与近期相似的句子时只提示，仍可采用。开场泄题、长度超限或开场与收尾相同仍会拦截。

三个标签可直接切换。重进某期会从本机恢复匹配题序的主持稿和已缓存的音画预览，不调用模型。切换标签不会重新生成。需要更换声线时，在「主持台词」点「重新合成配音」。手改台词后先合成预览再刷新，以保留修改。清除本机缓存后需要重新合成预览。

在栏目目录运行 `npm ci && npm run dev`，浏览器打开 [本机制作台](http://127.0.0.1:4177)。服务只监听本机。修改代码后重启服务并刷新。模型设置保存在本机 .env，浏览器只读取配置状态。运行环境见下文。

1. 打开制作台默认显示期列表。点击已有期的词单进入编辑，或点「新建一期」。点「AI 随机五词」，一次 DeepSeek 请求生成候选、词条和封面意象。默认面向普通成年人，混合日常场景，偏向常用却容易忘写的字。程序排除往期词和当前词、重词、读音相同的候选、缺笔顺或字段不全的候选，再无放回随机抽五个。难度仅供记录。需要指定选题或手选时用「按主题挑选」。选词和单词替换每次都请求 DeepSeek，不从本地词库补词。
2. 逐个点词卡编辑词性、释义、搭配、例句和英文。「AI 补全词条」保留已填写的释义和完整配套字段。核对读音和易错点。点「揭晓」预览排版，保存后再切期。保存覆盖所选期的输入文件，已导出版本保留。
3. 选择主题，采用 AI 意象、点「换个灵感」或自行编辑提示词。选用已有图会直接作为封面和视频的底图。跨期「复用」会拷贝原图及其提示词，删除一处不影响其他期。相同服务、模型和提示词优先复用，点「同提示词另生成」才强制重画。使用本机模式时只取主题图。制作台未选图时也使用本地主题图。封面由首题未揭晓的画面截取，可单独下载。
4. 点「生成主持稿」向 DeepSeek 一次请求开场和收尾各三句候选。展开「备选开场」或「备选收尾」可直接选用，无需联网。也可手改、单句 AI 重写或重写整稿。没有合格新句时保留原句，首次生成缺句可手填或单独重写。两句补齐后再合成，中间五词各读一遍。时间轴以实际录音时长为准。导出沿用预览时的脚本、素材和时间轴。无密钥可用「试用示例稿」和本机声音。
5. 输出位于 `outputs/workbench/期号/v编号`。本机生成记录分别在 `local/vocabulary`、`local/art`、`local/scripts`，需随素材备份。图库的复用范围为本栏目。勿把密钥、学生信息放入选题、提示词或台词。

## 选词记录与去重

「选词记录」统计已保存题单（含草稿和归档）以及已导出版本中的词。同一期同词只计一次。候选日志和旧 SQLite 记录保留，不参与去重。当前编辑中的词只在本轮避重。删除或替换后，如果其他题单和导出版本均未保留该词，它可以再次入选。

AI 补全词条可沿用原词。换词会排除原词。过滤后不足五个或单词重复时保留原题，不自动追加付费请求。写稿和单句重写都会把最近 30 条台词记录发给模型避重，并在本地按同一范围忽略标点查重。两句均至少七个汉字时还检查相邻双字组合的重合度。默认选中的新句会记入历史，切换备选或手改后在预览合成成功时补记新句。批处理缺少合格台词时停止该期，不自动重试。语义相近但用字不同的台词仍需人工核对。

## 词典版回归样片

| 期号 | 本次回归配置 | 样片 |
| --- | --- | --- |
| dict-001 | 浅色水墨，复用已保存的主持稿、图片和七段语音 | [视频](outputs/workbench/dict-001/v003/video.mp4) · [抽帧](outputs/workbench/dict-001/v003/frames.jpg) |
| dict-002 | 临时指定暗金书卷，本机婷婷，仅朗读五词 | [视频](outputs/workbench/dict-002/v002/video.mp4) · [抽帧](outputs/workbench/dict-002/v002/frames.jpg) |

两份期文件仍为 draft。回归沿用已知题目，自拟释义和例句，不代表 DeepSeek 选词已完成在线审核。[核验记录](outputs/workbench/dictionary-qa.json)仅保留在本机。此前 pilot 两期和工作台旧样片不变。

## 快速启动

开发环境为 macOS、Node 24、npm 11、FFmpeg 8.1 与 Chrome。建议 Node 24。Node 22.12 需设置 NODE_OPTIONS=--experimental-sqlite，22.13+ 可直接使用内置 SQLite。要求 Node 22.12+、ffmpeg 和 ffprobe 在 PATH 中。默认使用本机 Google Chrome，其他路径可设置 CHROME_PATH。离线语音需有 macOS 的 say 和 Tingting 中文语音。联网语音不依赖 say。Python 3.10+ 仅用于工作区通用检查。

```sh
npm ci
npm run check -- --batch pilot --offline
npm run prepare -- --episode dict-001 --offline
npm run studio -- --episode dict-001 --offline
```

Studio 打开后可拖动时间轴检查每一帧。退出 Studio 后运行渲染。同一仓库同一时间只运行一条制作命令。强制中断后若进程已经退出，执行 `rmdir local/run.lock` 清除空锁目录。

```sh
npm run render -- --episode dict-001 --offline
npm run render -- --episode dict-001 --theme ink-paper --offline
npm run batch -- --batch pilot --offline
npm run batch -- --batch pilot --offline --retry-failed
```

- check 解析批次、检查词单、来源、拼音、字形和主题，预估新增费用，不调用生成接口。
- prepare 只备料并输出 Studio 所用的属性文件路径。安装依赖时 npm 会运行无参数 prepare，此时不会发起制作。
- render、batch 和 studio 会自动备料。单期导出放到 outputs/single，批量导出放到 outputs/批次号。相同期号与版本输入命中时复用已校验的 MP4，重做保留旧版本。
- 每期目录有 video.mp4、cover.jpg、caption.txt、episode.json、script.json、manifest.json。批次的 report.json 记录成功、复用、缺项、费用预留和重跑命令。离线来源或草稿标为 preview。正式导出追加 --final，需 checked 和两项云端素材。
- --retry-failed 仅重试同一清单、同一参数下失败或未完成的期。改过已成功的题单或主题后，使用普通 batch 重新判定复用。单条失败不影响其他期，外部请求状态不明时暂停其余计费任务。

## 换题与换主题

复制 content/episodes/dict-001.json，为新期分配新编号，文件名与 id 保持一致，编号末尾数字会显示在画面中。更新标题、五个词和来源，修改后设为 draft。复制 content/batches/pilot.json 换批号及期号列表，按列表顺序制作。

- word 为两个简体汉字，difficulty 取 1～5。pinyin 可省略，默认取 pinyin-pro 的整词结果。指定时用带声调的两个音节，例如 ["yóu", "yù"]。与自动结果不同须补 readingNote，核对后再发布。拼音覆盖只改变题面，实际语音仍需听审。
- content/vocabulary/words.json 记录难度和易错点，选题时查询既往期文件，批内重复会报错。期文件为实际渲染输入。
- 主题默认为 dark-scroll。期内 theme 可指定 ink-paper，命令行 --theme 优先。新增主题复制一个主题目录，保留 theme.json、prompt.txt 和 preview.png 三个文件。拼音、米字格、问号、进度和笔画都由代码绘制。用 [素材说明](assets/README.md) 记录授权与生成来源。

## 切换云端服务

图片和声音的示例配置均为 local。首次设置可将本栏目的 .env.example 复制到项目根目录的 .env。环境变量优先于 .env。--offline 强制使用本地素材，不读取云端生成结果。未配置对应密钥不会偷偷切换提供方。

| 配置项 | 百炼北京区 bailian | 火山引擎 volcengine |
| --- | --- | --- |
| IMAGE_PROVIDER | [qwen-image-2.0](https://help.aliyun.com/zh/model-studio/qwen-image-api)，DASHSCOPE_API_KEY | [Seedream 4.5](https://console.volcengine.com/ark/region%3Acn-beijing/docs/image-generation-api)，ARK_API_KEY |
| VOICE_PROVIDER | [qwen3-tts-flash](https://help.aliyun.com/zh/model-studio/qwen-tts-api)，Cherry，DASHSCOPE_API_KEY | [豆包语音 2.0](https://docs.volcengine.com/docs/doubao-voice/unidirectional-streaming-text-to-speech-http?lang=zh)，VOLC_SPEECH_API_KEY |

两项可混搭。百炼可加 DASHSCOPE_WORKSPACE_ID 使用北京专属域名。火山图片与语音分别填 VOLC_IMAGE_CNY（元/张）和 VOLC_TTS_PER_10K_CNY（元/万字符），先核对账号的计费方式、开通区域和音色权限。单价不适用时先调整估价函数。联网命令会调用已配置的服务。自动测试使用模拟响应。

```sh
# 配置完成后，先估价。以下 render 可能产生费用。
npm run check -- --episode dict-001
npm run render -- --episode dict-001
```

联机 prepare、studio、render、batch 每次制作每期都会先请求一份新主持稿，check、无参数的安装钩子、离线及跳过的期除外。联机命令行优先复用制作台选中的图片，再按保存的提示词和模型查找图库，未命中时按配置备料。命令行使用期文件里的五个词，不会擅自换题。离线命令从第一题开始，完全使用本地素材。

在 .env 中设置 DEEPSEEK_API_KEY 和 DEEPSEEK_MODEL。可参阅 [DeepSeek JSON 输出](https://api-docs.deepseek.com/zh-cn/guides/json_mode/) 和 [计价说明](https://api-docs.deepseek.com/zh-cn/quick_start/pricing)。随机选词、按主题选词和换词均发送本栏目全部已采用词及当前词单，返回后本地再次过滤。补词条发送五词。主持稿发送五词、难度、易错点与近期台词。生图发送提示词，配音逐句发送。每次请求前按项目预算预留费用，失败不自动重复扣费。界面中的估算依据项目内单价，需按账号实际价格复核。

默认本机累计预估上限 BUDGET_CNY=1。估算按百炼北京区 [图像单价](https://help.aliyun.com/zh/model-studio/model-pricing) 每张 0.2 元与[语音单价](https://help.aliyun.com/zh/model-studio/qwen3-tts-flash) 每万字符 0.8 元，文本按双倍字符预留。实际扣费以平台账单为准，使用前核对价格。请求前记入 local/spend.json。出现 .pending 时，请先查生成记录和账单，找回素材或确认可重试后手动移走对应的 pending 标记。保留预算记录，不盲目重试。

缓存目录 .cache 和 public/generated 含可复用素材，单独备份原件、成片与制作记录。不要把密钥写进题目、主题或提示词。此项目不自动发布。

## 验证

```sh
npm test
npm run typecheck
python3 tools/check_batch.py content/batches/pilot.json
```

交付检查包括视频完整解码、帧数、时长、1080×1920、30 fps、H.264、yuv420p 和非静音 AAC。人工抽查题面、揭晓前一帧、左右字交接、复盘，并核对发音和笔顺。程序通过不代表教学内容已审。
