"""Counts the tokens of the text an agent can read in this repo, by group.

    python3 experiments/agent-docs/count-tokens.py [git-ref]

Uses OpenAI's o200k tokenizer (pip install tiktoken) as a stand-in: Claude's own count differs, so read the numbers as
sizes to compare, not as a bill. Without a ref it counts the files git tracks in the working tree.
"""

import re
import subprocess
import sys

import tiktoken

ENC = tiktoken.get_encoding("o200k_base")
REF = sys.argv[1] if len(sys.argv) > 1 else None


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], capture_output=True, text=True, check=True
    ).stdout


ROOT = git("rev-parse", "--show-toplevel").strip()


def files() -> list[str]:
    out = (
        git("-C", ROOT, "ls-tree", "-r", "--name-only", REF)
        if REF
        else git("-C", ROOT, "ls-files")
    )
    return out.splitlines()


def text(path: str) -> str:
    if REF:
        return git("-C", ROOT, "show", f"{REF}:{path}")
    try:
        with open(f"{ROOT}/{path}", encoding="utf8") as f:
            return f.read()
    except FileNotFoundError:  # deleted in the working tree, not yet committed
        return ""


GROUPS = [
    ("this experiment", r"^experiments/"),
    ("v2 spec", r"^docs/specs/2026-12-09"),
    ("v1 plans, specs, audit, TODO", r"^docs/.*\.md$"),
    ("root README", r"^README\.md$"),
    ("generated API reports", r"\.api\.md$"),
    ("fixture derivations", r"/derivation\.md$"),
    ("licenses", r"LICENSE"),
    ("other v2 markdown", r"^v2/.*\.md$"),
]

totals: dict[str, int] = {}
rows: list[tuple[str, int, str]] = []
for path in files():
    if not (path.endswith(".md") or "LICENSE" in path):
        continue
    group = next((g for g, rx in GROUPS if re.search(rx, path)), "other markdown")
    n = len(ENC.encode(text(path), disallowed_special=()))
    totals[group] = totals.get(group, 0) + n
    rows.append((group, n, path))

for group, n, path in sorted(rows):
    if group not in (
        "fixture derivations",
        "generated API reports",
        "licenses",
        "this experiment",
    ):
        print(f"{n:7,}  {path}")
print()
for group, n in sorted(totals.items(), key=lambda x: -x[1]):
    print(f"{n:7,}  {group}")
