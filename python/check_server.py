"""Does the app's server do sums as well as the plain library? Goes with check_model.py.

  .venv/bin/python check_server.py --sums test.jsonl --out check-server.md

A request with a seed is answered alone. Without one, it goes the way of requests
that are answered together, even if there is only one.
"""

import argparse
import gc
import json
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import mlx.core as mx
from check_model import TOKEN, App, Plain, number, prompt


def ask(app: App, question: str, most: int, more: dict) -> str:
    body = {
        "messages": prompt(question), "max_tokens": most, "temperature": 0, "top_p": 1, "top_k": 1,
        "chat_template_kwargs": {"enable_thinking": False}, **more,
    }
    request = urllib.request.Request(
        f"http://127.0.0.1:{app.port}/v1/chat/completions", json.dumps(body).encode(),
        {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
    )
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as answer:
        return json.load(answer)["choices"][0]["message"].get("content") or ""


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sums", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("check-server.md"))
    parser.add_argument("--count", type=int, default=60)
    parser.add_argument("--most", type=int, default=700)
    options = parser.parse_args()
    import common

    path = common.model_path("chat")
    everything = [json.loads(line) for line in options.sums.read_text().splitlines()]
    sums = everything[:: max(1, len(everything) // options.count)][: options.count]
    lines: list[str] = []

    def note(line: str) -> None:
        print(line, flush=True)
        lines.append(line)
        options.out.write_text("\n".join(lines) + "\n")

    plain = Plain(path)
    texts = {"plain": [plain.ask(prompt(one["question"]), options.most)[0] for one in sums]}
    del plain
    gc.collect()
    mx.clear_cache()
    for name, more, at_once in (("together", {}, 1), ("alone", {"seed": 1}, 1), ("three at once", {}, 3)):
        app = App(path)
        try:
            with ThreadPoolExecutor(at_once) as pool:
                texts[name] = list(
                    pool.map(lambda one: ask(app, one["question"], options.most, more), sums)
                )
        finally:
            app.close()

    wanted = [float(one["answer"].split("####")[-1].replace(",", "")) for one in sums]
    for name, answers in texts.items():
        right = [number(text) == goal for text, goal in zip(answers, wanted)]
        alike = sum(a.strip() == b.strip() for a, b in zip(answers, texts["plain"]))
        starts = sorted(
            len(os.path.commonprefix([a.strip(), b.strip()]))
            for a, b in zip(answers, texts["plain"]) if a.strip() != b.strip()
        )
        middle = starts[len(starts) // 2] if starts else "-"
        note(f"- {name}: {sum(right)} of {len(sums)} right, {alike} word for word as plain, "
             f"the others part after {middle} characters (middle one)")
    for index, one in enumerate(sums[:3]):
        note(f"\n## {one['question']}")
        for name, answers in texts.items():
            note(f"### {name}\n{answers[index]}")


if __name__ == "__main__":
    main()
