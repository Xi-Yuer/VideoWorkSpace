# {{title}}

工程标识 `{{slug}}` · 当前阶段为栏目设计。现有工具能做批次基础检查，暂不具备出片能力。实现功能后请同步更新本页和 [AGENTS.md](AGENTS.md)。

## 第一次使用

1. 填写 [栏目设计表](FORMAT.md)，明确受众、题目结构、时间轴、字数边界和声音。
2. 在 `content/episodes/` 新建每一期，在 `content/batches/` 按制作顺序列出期号。模板可选择随附 pilot 样例。空白模板可参考下方示意。
3. 用 Python 3.10+ 从仓库目录运行基础检查。只用标准库，第一条允许草稿，第二条要求每期已核对。退出码 0 表示通过，1 表示有失败期，2 表示批次或参数错误。

```sh
python3 tools/check_batch.py content/batches/pilot.json
python3 tools/check_batch.py content/batches/pilot.json --require-checked
```

### 一期一份数据

`content/episodes/demo-001.json` 的示意内容如下。各栏目自行约定 items 内除 id 和 source 外的字段，下面用选字题演示。

```json
{
  "id": "demo-001",
  "title": "请还是清",
  "audience": "小学识字练习",
  "review": "draft",
  "items": [
    {"id": "q1", "source": "自拟例句", "prompt": "（ ）把窗户打开。", "choices": ["清", "请"], "answer": "请"}
  ]
}
```

`content/batches/pilot.json` 只引用期号。多期时向 episodes 数组追加期号，顺序即制作顺序。

```json
{"batch_id": "pilot", "episodes": ["demo-001"]}
```

期号、题号和批次号使用小写英文字母、数字及连接符，文件名与对应编号一致。题号在一期内唯一。review 表示内容核对状态，修改题目或来源后回到 draft。checked 只说明内容已核对，仍需要检查实际画面和声音。

## 工程分工

| 位置 | 放什么 |
| --- | --- |
| FORMAT.md | 栏目的教学目标、表现方式和专属约束 |
| content/ | 题目、来源、批次清单，可随代码保存 |
| assets/ | 可随仓库分发的小素材、授权说明和大文件索引 |
| src/、tests/ | 栏目校验、生成服务接口、排版渲染、回归用例 |
| tools/ | 命令行入口，当前仅提供 check_batch.py |
| local/、.cache/ | 本地素材、生成缓存，可按需创建，不提交 |
| outputs/ | 预览、成片和报告，另行备份，不提交 |

## 开发完成后补齐

- [ ] 写明系统依赖、版本、最短安装步骤、依赖锁文件及所需环境变量。提供无需真实密钥的测试路径。
- [ ] 按 FORMAT.md 增加题型检查、异常输入用例和最小样片。
- [ ] 在本页记录已跑通的单期预览、批量渲染、失败重跑和导出检查命令，注明费用和输出路径。
- [ ] 用两期不同数据跑通同一程序。相同输入复跑不重复付费，改动其中一期只刷新受影响的内容。
- [ ] 约定交付路径为 `outputs/<批次>/<期号>/<版本>/video.mp4`，同目录留封面、题目快照和制作记录。批次根目录保存 report.json。
