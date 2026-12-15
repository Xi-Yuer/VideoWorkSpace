"""从本地模板建立一个独立栏目，不安装依赖、不访问网络。"""
import argparse
from pathlib import Path
import re
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slug", help="英文目录名，例如 poetry-relay")
    parser.add_argument("title", help="栏目显示名")
    parser.add_argument("--example", choices=["dictation", "poetry"], help="复制一组示例内容")
    parser.add_argument("--git", action="store_true", help="初始化本地 Git 仓库")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-z][a-z0-9]*(?:-[a-z0-9]+)*", args.slug):
        parser.error("目录名以小写字母开头，只使用小写字母、数字和单个连接符")
    title = args.title.strip()
    if not title or not title.isprintable():
        parser.error("请输入单行栏目名")
    if args.git and not shutil.which("git"):
        parser.error("未找到 git，可去掉 --git 创建普通目录")

    target = ROOT / "projects" / args.slug
    try:
        target.mkdir(parents=True)
    except FileExistsError:
        parser.error(f"目标已存在，未覆盖 {target}")
    try:
        shutil.copytree(ROOT / "templates" / "series", target, dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns(".DS_Store", "__pycache__", ".git"))
        for folder in ("content/episodes", "content/batches", "src", "assets", "tests"):
            (target / folder).mkdir(parents=True, exist_ok=True)
        for path in target.glob("*.md"):
            body = path.read_text(encoding="utf-8")
            path.write_text(body.replace("{{slug}}", args.slug).replace("{{title}}", title),
                            encoding="utf-8")
        if args.example:
            shutil.copytree(ROOT / "examples" / args.example, target / "content",
                            dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))
        if args.git:
            subprocess.run(["git", "init", "-b", "main"], cwd=target, check=True)
    except (OSError, subprocess.CalledProcessError) as error:
        parser.error(f"创建未完成，已保留 {target} 供检查。{error}")
    print(f"已创建 {target}")
    print("先填写 FORMAT.md，再实现栏目专属校验和渲染。")
    if args.example:
        print("在新目录执行 python3 tools/check_batch.py content/batches/pilot.json")


if __name__ == "__main__":
    main()
