# 中华上下五千年

本地单人制作台。作品列表保存各期，制作页按原稿生成横屏预览。点分镜缩略图可以换图、更新解说、改动画或恢复历史版本。首版代码待本机试片与听审。

## 启动

使用 Node.js 24、npm、FFmpeg、ffprobe 和本机 Chrome。进入本栏目目录运行下列命令。

```sh
npm ci
npm run dev
```

打开 [本地制作台](http://127.0.0.1:4181)。端口可用 HISTORY_PORT 调整。Chrome 不在 macOS 默认位置时设置 CHROME_PATH。一个栏目只启动一个实例。

1. 点「新建视频」和「填入示例」，选「离线排版」可查看无声文字和地点示意，不请求模型，无法导出。示例位于 content/example.txt。正式制作请新建作品导入自己的原稿。
2. 正式流程把原稿按短句分组交给 DeepSeek，把检索词交给 Commons、Openverse、大都会艺术博物馆和克利夫兰艺术博物馆，逐镜用火山引擎配音。启用自动插画后，找不到合适画面且无法用图解表达的镜头会把解说交给火山生图。点击「一键生成预览」才开始。服务运行时可以离开页面，重新打开后从作品列表进入。
3. 中断后点「继续生成」，已完成的分镜保留。分镜按原稿每组最多 12 句保存。若供应商计费状态不明，先核对账单再从作品列表解锁对应时间及类型的请求。解锁本身不会调用服务，重试可能再次收费。请勿直接删除数据库。
4. 暂停预览，点「更换素材」可重新检索、切换候选图、生成插画或上传有授权的素材。上传前填写来源和使用范围，限 45 MB，视频取前 30 秒、去原声。修改解说后请复核原图和检索词，涉及地点或关系的旧图解会改为普通画面或文字。仅换图不重配音。
5. 核对原稿、润色稿、镜头、音画和授权后导出。含待补画面或缺配音的作品不能导出。每次导出写入 outputs/作品ID/时间戳/，包括 video.mp4、report.json 和 credits.txt。署名清单需人工核实并随发布要求提供，程序不会发布，也不会把署名烧录进视频。

## 配置与费用

位于 VideoWorkSpace 时读取根 .env，独立使用时读取本项目 .env。系统环境优先。不要提交密钥。

- 文稿使用 DEEPSEEK_API_KEY、DEEPSEEK_MODEL。HISTORY_SCRIPT_CNY 可选填每组请求的预估金额，未填时对工作区已有两种模型沿用第四系列的预估参数，其他模型需指定价格。
- 配音使用 VOICE_PROVIDER=volcengine、VOLC_SPEECH_API_KEY、VOICE_SPEAKER、VOLC_TTS_PER_10K_CNY。HISTORY_TTS_MODEL 默认 seed-tts-2.0。
- 插画使用 IMAGE_PROVIDER=volcengine、ARK_API_KEY、ARK_IMAGE_MODEL、VOLC_IMAGE_CNY。HISTORY_AUTO_ART=1 会默认勾选每期的自动生图；未设置时可以在新建页单独开启。
- BUDGET_CNY 为第五系列本机累计预估上限，独立于其他栏目账本。计费请求提交前按配置预留，失败也保留估价。不是供应商实际账单。HISTORY_USER_AGENT 可填写含公开联系方式的 Commons 请求标识。
- 作品、历史版本、调用记录保存在 local/history.sqlite，媒体存放在 local/media。备份时一并保留 local 和 outputs。清理只删除没有任何版本引用的候选和缓存文件，旧版媒体会持续占用磁盘。

## 已有作品补搜

打开作品，点「只补搜缺图 · 免费」。仅处理已完成分镜中缺画面的镜头，不调用分镜、配音或生图模型，不替换已采用的画面。时间轴等已有图解的镜头可逐个点「更换素材 → 重新检索」。旧版已记录的计费异常不会被清除。若火山生图返回 401 或 403，本轮后续自动生图暂停，请单独检查 ARK_API_KEY、模型和账号权限。

- 自动检索不需要额外密钥。新增 [Openverse](https://github.com/WordPress/openverse) 匿名图片搜索和[克利夫兰艺术博物馆](https://openaccess-api.clevelandart.org/) CC0 馆藏。仅接受已支持的媒体域名和许可。候选包括动画、古籍插图、绘画和视频。每个镜头按标题、描述和词组打分，弱匹配及意象背景仅供手动选择。盘古、帝江等题材可检索繁简名、英文名，并尝试[盘古像](https://commons.wikimedia.org/wiki/File:Pangu.jpg)与[帝江图](https://commons.wikimedia.org/wiki/File:西山經-帝江.svg)的公开文件。它们仍需网络下载。
- 可选的 [Pixabay 免费密钥](https://pixabay.com/api/docs/) 写入工作区根 .env 的 PIXABAY_API_KEY，重新启动后在「更换素材」中点击「搜 Pixabay 动画」。按平台要求仅响应手动查询，同词结果缓存 24 小时，选用前核对[素材许可](https://pixabay.com/service/license-summary/)。建议用 clouds、cosmos、rain 等场景词。不要把密钥发到聊天。
- 展开「检索详情」查看各来源可选数与下载错误。HTTP 429 表示限流，ENOTFOUND 或连接超时需检查网络。若已有可信的本地代理并已在终端设置 HTTPS_PROXY 和 NO_PROXY（含 localhost、127.0.0.1），可用 Node 24.5+ 的 `node --use-env-proxy src/server.js` 启动。该选项影响整个进程的网络请求，包括模型调用。匿名服务有访问限制，无法保证每个镜头都命中。
- 插图及动画按来源元数据和标题识别。GIF 会转成静音 MP4；片源较短时循环。只把图解当作示意，需人工复核年代、角色、授权与水印。

## 素材和动画

[Commons](https://commons.wikimedia.org/wiki/Commons:API) 只选明确标注公有领域、CC0 或可识别 CC BY 的候选，[The Met](https://www.metmuseum.org/pt/policies/terms-and-conditions) 只选开放的公有领域图片。每镜最多保留六个候选，按标题、描述、尺寸和重复情况筛选，支持 JPEG、PNG、WebP、GIF 动图、WebM、MP4 与可取得 PNG 预览的 SVG。自动筛选无法保证画面无水印、实物身份或年代准确。查看来源再决定是否使用。需遵守[具体文件的使用条件](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)。

动画设置中用逗号分隔参数。时间轴填 1 至 4 个短标签，人物关系填两个人名及中间的关系词，细节标注填主体，地点示意填解说中出现的地点。地图只按坐标做相对位置和连线示意，不还原行军路径或国界。content/places.json 含三个带来源的示例地点，扩展时按相同结构在 local/places.json 填入已核坐标和出处。字幕按句内字数分配时间，交付前需听审。

## 本机验收

由用户运行 `npm test` 检查分句、时间轴、版本引用和缺素材判断。再检查离线示例、短稿、最长文稿、断网恢复、换图、配音尾音与导出的 1080p MP4。示例和 AI 稿均待内容审核。详见 [栏目规则](AGENTS.md) 和 [设计说明](FORMAT.md)。
