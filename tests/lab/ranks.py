"""How near are ideas that belong together, for different tasks in front of them?

Run from the folder of the repository: PYTHONPATH=python python tests/lab/ranks.py OUT.npz
"""

import json
import sys
from pathlib import Path

import common
import numpy as np
from embedder import Embedder

TASKS = {
    "question": "Given a thought or a question, find a person's notes that have to do with it",
    "helps": "Given a thought, find other thoughts of the same person that could help with it, explain it, or be used for it",
    "solves": "Given a plan, a need, or a problem, find something that could solve it or be used for it",
    "useful": "Given something that a person has, noticed, or heard of, find the plan, the need, or the problem that it is useful for",
    "remind": "Given a note, find older notes that its writer would be glad to be reminded of",
}
data = json.loads((Path(__file__).parent / "ranks.json").read_text())
ideas = data["ideas"]
embedder = Embedder(common.model_path("meaning"))


def read(task: str | None, with_about: bool) -> np.ndarray:
    vectors = []
    for idea in ideas:
        lines = [idea["about"] if with_about else None, idea["title"], *idea["notes"]]
        text = "\n".join(line for line in lines if line)[:2000]
        vectors.append(embedder.embed(f"Instruct: {task}\nQuery:{text}" if task else text))
    return np.stack(vectors)


stored = {"about": read(None, True), "plain": read(None, False)}
result = {f"{a}>{b}": stored[a] @ stored[b].T for a, b in (("about", "about"), ("plain", "plain"))}
for name, task in TASKS.items():
    for with_about in (True, False):
        asked = read(task, with_about)
        for kind, vectors in stored.items():
            result[f"{name}{'+about' if with_about else ''}>{kind}"] = asked @ vectors.T
places = {idea["key"]: index for index, idea in enumerate(ideas)}
for name, table in result.items():
    ranks = []
    for label, later, first, _ in data["pairs"]:
        if label == "yes":
            row = table[places[later]].copy()
            row[places[later]] = -1
            ranks.append(int((row > row[places[first]]).sum()))
    found = " ".join(f"{limit}:{sum(rank < limit for rank in ranks)}" for limit in (4, 8, 12, 20, 40))
    print(f"{name:24} of {len(ranks)} within {found}")
np.savez_compressed(sys.argv[1], **{name: table.astype(np.float16) for name, table in result.items()})
