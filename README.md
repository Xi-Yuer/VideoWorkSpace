# VideoWorkSpace · 语文短视频工作区

把一种可反复使用的**节目玩法**做成一个工程。每一期都是一份内容文件，一批就是一份列出期号的清单。日常生产时，智能体只需要选题、校对、组批、运行栏目命令和检查成片。

**统一配置**　两个栏目的制作台与命令行共用工作区根目录的 `.env`，系统环境变量优先。修改模型设置会影响两个栏目，费用记录和缓存仍按栏目分别保存。请勿提交密钥。

**第二系列**　[单字认读挑战](projects/character-recall/README.md) 使用独立制作台（端口 4178），单字倒数三秒，组词提示后注音朗读，支持按清单批量导出。

**当前进度**　第一个独立工程 [提笔忘字挑战](projects/word-dictation/README.md) 已实现本机制作台、随机选词、词条揭晓、配图复用与批量渲染。用 npm run dev 打开制作台。新增 DeepSeek 选词目前用模拟响应回归。根目录 examples/ 仍是通用模板示例。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 确定第一个栏目、看示例分镜和后续选题 | [栏目策划](docs/栏目策划.md) |
| 了解仓库拆分、配音、图像、视频、成本和质检 | [生产方案](docs/生产方案.md) |
| 交给 Codex 或其他智能体 | [工作区 AGENTS.md](AGENTS.md) 和 [栏目 AGENTS.md 模板](templates/series/AGENTS.md) |
| 看一期里要填哪些内容 | [词语听写](examples/dictation/episodes/dict-001.json) · [诗词接句](examples/poetry/episodes/poem-001.json) |
| 查看新仓库会包含什么 | [栏目模板](templates/series/README.md) · [栏目设计表](templates/series/FORMAT.md) |

## 如何划分仓库

```text
VideoWorkSpace/
├── README.md、AGENTS.md       工作区入口与跨栏目规则
├── docs/                      生产方案和选题
├── templates/series/          新栏目起点
├── examples/                  两套可复制的示例数据
├── tools/new_series.py        在 projects 下建立新工程
├── projects/                  每个子目录可以独立使用 Git
│   ├── word-dictation/        提笔忘字挑战 · 已建仓
│   ├── character-recall/     单字认读挑战 · 独立本地仓库
│   └── poetry-relay/          规划中 · 诗词接句
└── inbox/                     按需创建 · 临时参考资料，不作为工程依赖
```

父目录可以保持普通文件夹。将来若要同步工作区规范，可单独给父目录建仓，当前工作区跟踪听写项目，单字认读项目在独立仓库内维护。每个栏目可单独克隆、安装与运行。模板复制后独立演进，修改模板不会改变旧栏目。

**分仓判断**　春天词语和秋天词语用两份数据。换配色或声线用两套配置。诗词的「接上句」「接下句」共用一个双向模板。提笔忘字挑战要控制拼音、朗读和逐笔揭晓，诗词要还原上下句和出处，这两套时间轴可以各自演进，建议分仓。

## 现在就能运行

在工作区根目录用 Python 3.10 或更新版本执行。工具仅使用标准库。下面两条检查命令不会生成视频或调用外部服务。

```sh
python3 templates/series/tools/check_batch.py examples/dictation/batches/pilot.json
python3 templates/series/tools/check_batch.py examples/poetry/batches/pilot.json
```

已建项目可以直接运行。

```sh
cd projects/word-dictation
npm ci
npm run batch -- --batch pilot --offline
```

要从工作区根目录另开栏目时，使用以下工具。加上 `--git` 会在新目录初始化本地 Git 仓库，不提交、不创建远端。省略 `--example` 可以从空白栏目开始。已有同名目录会被保留。

```sh
python3 tools/new_series.py poetry-relay "诗词接句" --example poetry --git
```

## 交给智能体的任务示例

**首次开发**　读工作区和目标工程的 AGENTS.md。用 poetry 样例创建 poetry-relay 独立本地仓库，补全 FORMAT.md。先让第一期跑通题面、思考、揭晓和出处，再用同一套程序批量渲染两期。检查第二期反向出题的顺序，并验证复跑能复用已有成片。只交付本地样片和检查报告。

**日常生产**　用 word-dictation 做 5 期大众易忘词挑战，每期 5 个双字词，批内不重复。每词读一次，计时 3 秒后逐笔揭晓。先列出题单和待核项，抽最长的一期预览。只用已配置的声线与预算，批量输出通过检查的内容，列出失败期号和重跑方法。不发布。

**修改模板**　只调整 poetry-relay 揭晓时的文字位置。保留题库、节奏和声线，用五言、七言和补上句各验一次，附调整前后的题面和答案帧。
