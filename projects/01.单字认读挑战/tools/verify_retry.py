"""Verify an offline pilot export and retry behavior without changing source episodes or outputs."""
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    root = Path(__file__).resolve().parents[1]
    ids = read(root / "content/batches/pilot.json")["episodes"]
    if len(ids) != 2:
        raise SystemExit("需要两期 pilot 样片")
    with tempfile.TemporaryDirectory(prefix="recall-retry-") as temp:
        sandbox = Path(temp)
        for name in ["src", "package.json", "package-lock.json", "themes", "node_modules"]:
            (sandbox / name).symlink_to(root / name)
        shutil.copytree(root / "content", sandbox / "content")
        (sandbox / ".cache").mkdir()
        for path in (root / ".cache").glob("*.audio"):
            shutil.copy2(path, sandbox / ".cache")
        for episode in ids:
            source = root / "outputs/pilot" / episode / "v001"
            if read(source / "manifest.json")["quality"]["profile"] != "1080p":
                raise SystemExit("需要已导出的 1080p pilot v001")
            shutil.copytree(source, sandbox / "outputs/single" / episode / "v001")

        def run(retry=False):
            args = ["node_modules/.bin/tsx", "src/cli.ts", "batch", "--batch", "pilot",
                    "--offline", "--quality", "1080p"]
            if retry:
                args.append("--retry-failed")
            proc = subprocess.run(args, cwd=sandbox, timeout=40)
            report = read(sandbox / "outputs/pilot/report.json")
            return proc.returncode, [r["status"] for r in report["entries"]]

        path = sandbox / "content/episodes" / (ids[1] + ".json")
        original = path.read_bytes()
        broken = read(path)
        broken["items"][0]["targetIndex"] = -1
        path.write_text(json.dumps(broken, ensure_ascii=False), encoding="utf-8")
        failed = run()
        assert failed == (1, ["reused", "failed"]), failed
        first = sandbox / "outputs/pilot" / ids[0] / "v001/video.mp4"
        stamp = first.stat().st_mtime_ns, hashlib.sha256(first.read_bytes()).digest()
        path.write_bytes(original)
        retried = run(True)
        assert retried == (0, ["skipped", "reused"]), retried
        rerun = run()
        assert rerun == (0, ["reused", "reused"]), rerun
        assert stamp == (first.stat().st_mtime_ns, hashlib.sha256(first.read_bytes()).digest())
        print("验证通过，失败隔离、仅重试失败期、普通复跑均符合预期。")


if __name__ == "__main__":
    main()
