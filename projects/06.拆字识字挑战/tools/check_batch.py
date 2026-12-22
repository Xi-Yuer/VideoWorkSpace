"""检查批次结构与期号引用。仅做数据预检，不渲染、不调用外部服务。"""
import argparse
import json
from pathlib import Path
import re
import sys


def check(condition, message):
    if not condition:
        raise ValueError(message)


def read_object(path):
    obj = json.loads(path.read_text(encoding="utf-8"))
    check(isinstance(obj, dict), "文件顶层应为 JSON 对象")
    return obj


def valid_id(value):
    return isinstance(value, str) and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value)


def check_episode(path, episode_id):
    episode = read_object(path)
    check(episode.get("id") == episode_id, "id 应与文件名一致")
    for key in ("title", "theme"):
        value = episode.get(key)
        check(isinstance(value, str) and value.strip(), f"缺少有效的 {key}")
    review = episode.get("review")
    check(review in ("draft", "checked"), "review 应为 draft 或 checked")
    items = episode.get("items")
    check(isinstance(items, list) and len(items) == 5, "每期须含五题")
    seen = set()
    for index, item in enumerate(items, start=1):
        check(isinstance(item, dict), f"第 {index} 题应为对象")
        key = item.get("answer")
        check(isinstance(key, str) and len(key) == 1 and key not in seen, f"第 {index} 题答案不是单字或重复")
        seen.add(key)
        source = item.get("source")
        check(isinstance(source, str) and source.strip(), f"第 {index} 题缺少 source")
        parts = item.get("parts")
        check(isinstance(parts, list) and len(parts) in (2, 3), f"第 {index} 题应有二或三个部件")
    return len(items), review


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("batch", type=Path, help="例如 content/batches/pilot.json")
    parser.add_argument("--require-checked", action="store_true", help="将待核草稿视为失败")
    args = parser.parse_args()
    path = args.batch
    try:
        data = read_object(path)
        check(valid_id(data.get("batch_id")) and data["batch_id"] == path.stem,
              "batch_id 不合法或与文件名不一致")
        ids = data.get("episodes")
        check(isinstance(ids, list) and ids, "episodes 应为非空期号数组")
        check(all(valid_id(entry) for entry in ids), "期号只可用小写字母、数字和单个连接符")
        check(len(ids) == len(set(ids)), "批次中有重复期号")
    except (OSError, ValueError) as error:
        parser.error(f"{path} — {error}")

    failed = drafts = 0
    for episode_id in ids:
        episode = path.parent.parent / "episodes" / f"{episode_id}.json"
        try:
            size, review = check_episode(episode, episode_id)
            if review == "draft":
                drafts += 1
                check(not args.require_checked, "内容待核")
            print(f"{episode_id}  {size} 题  {review}")
        except (OSError, ValueError) as error:
            failed += 1
            print(f"{episode_id}  失败  {error}", file=sys.stderr)
    print(f"批次 {path.stem}  共 {len(ids)} 期  草稿 {drafts} 期  失败 {failed} 期")
    print("仅检查公共字段和引用，未验证题意、答案、出处或视听效果。")
    return int(failed > 0)


if __name__ == "__main__":
    sys.exit(main())
