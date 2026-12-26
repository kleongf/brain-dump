"""Is the chat model itself all right on this Mac, before any prompt is blamed?

  cd <checkout>/python
  .venv/bin/python check_model.py --sums test.jsonl --out check.md

test.jsonl is GSM8K (MIT license), 1,319 sums that a school child can do:
https://raw.githubusercontent.com/openai/grade-school-math/master/grade_school_math/data/test.jsonl

Three questions, from quick to slow:
1. Does the graphics chip multiply 4-bit numbers as the processor does?
2. Does the app's own server write the same as the plain library, also when it
   has the start of the prompt in its cache?
3. How many of the sums are right? Published for 4-bit Qwen3.5-4B: about 79%.

BRAIN_CHAT_MODEL can point to the folder of another model. --thinking 4000 lets
the model think first, for at most that many tokens, and then has it answer.
It only reads files, except for the report. It starts one model at a time.
"""

import argparse
import gc
import json
import os
import re
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import mlx.core as mx

HERE = Path(__file__).parent
SYSTEM = "Solve the problem step by step. End with one line: Answer: <number>"
TOKEN = "check"


def kernels(note) -> bool:
    note("## 1. Multiplying 4-bit numbers")
    mx.random.seed(0)
    if not mx.metal.is_available():
        note("No graphics chip here, so there is nothing to compare.")
        return True
    fine = True
    for width in (1024, 2560, 9728):
        weights = mx.random.normal((1024, width)) / width**0.5
        parts = mx.quantize(weights, group_size=64, bits=4)
        full = mx.dequantize(*parts, group_size=64, bits=4)
        for rows in (1, 2, 64, 255, 256, 257, 512):
            x = mx.random.normal((1, rows, width))
            right = mx.matmul(x, full.T, stream=mx.cpu)
            for kind in (mx.bfloat16, mx.float16):
                scales = [part.astype(kind) for part in parts[1:]]
                got = mx.quantized_matmul(
                    x.astype(kind), parts[0], *scales, group_size=64, bits=4
                ).astype(mx.float32)
                off = (mx.linalg.norm(got - right, stream=mx.cpu)
                       / mx.linalg.norm(right, stream=mx.cpu)).item()
                if not off < 0.03:
                    fine = False
                    note(f"- WRONG: width {width}, {rows} rows, {kind}: off by {off:.1%}")
    note("All alike." if fine else "**The chip gets some of them wrong.**")
    return fine


class Plain:
    """The library alone, without the app's server and without a cache."""

    def __init__(self, path: str) -> None:
        from mlx_lm import load

        self.model, self.tokenizer = load(path)

    def ask(self, messages: list[dict], most: int, thinking: int = 0) -> tuple[str, int, bool]:
        from mlx_lm import stream_generate
        from mlx_lm.models.cache import make_prompt_cache
        from mlx_lm.sample_utils import make_sampler

        prompt = self.tokenizer.apply_chat_template(
            messages, add_generation_prompt=True, enable_thinking=thinking > 0
        )
        cache = make_prompt_cache(self.model)
        # Thinking goes round in circles with the likeliest words only.
        sampler = make_sampler(temp=0.6, top_p=0.95, top_k=20) if thinking else make_sampler(temp=0)

        def go(tokens: list[int], limit: int, until: str | None = None) -> tuple[str, int]:
            text, count = "", 0
            for part in stream_generate(
                self.model, self.tokenizer, tokens, limit, sampler=sampler, prompt_cache=cache
            ):
                text, count = text + part.text, count + 1
                if until and until in text:
                    break
            return text, count

        if not thinking:
            text, count = go(prompt, most)
            return text, count, False
        text, count = go(prompt, thinking, "</think>")
        cut = "</think>" not in text
        rest = "\n\nTime is up, so I answer now.\n</think>\n\n" if cut else "\n\n"
        # The answer gets room of its own, however long the thoughts were.
        more, extra = go(self.tokenizer.encode(rest, add_special_tokens=False), most)
        return more, count + extra, cut


class App:
    """The app's server, with everything that it changes."""

    def __init__(self, path: str) -> None:
        self.process = subprocess.Popen(
            [sys.executable, str(HERE / "chat_server.py")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
            env={**os.environ, "BRAIN_TOKEN": TOKEN, "BRAIN_CHAT_MODEL": path},
        )
        self.port = None
        for line in self.process.stdout:
            event = json.loads(line)
            self.port = event.get("port", self.port)
            if event["event"] == "error":
                raise SystemExit(event["message"])
            if event["event"] == "ready":
                break

    def ask(self, messages: list[dict], most: int) -> str:
        body = {
            "messages": messages, "max_tokens": most, "temperature": 0, "top_p": 1, "top_k": 1,
            "chat_template_kwargs": {"enable_thinking": False},
        }
        request = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/chat/completions", json.dumps(body).encode(),
            {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
        )
        # Not through a proxy, because it is on this computer.
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request) as answer:
            return json.load(answer)["choices"][0]["message"].get("content") or ""

    def close(self) -> None:
        self.process.stdin.close()
        self.process.wait(30)


def number(text: str) -> float | None:
    """The number after the last "Answer:", or else the last one of all."""
    said = re.findall(r"answer:?[^\w-]*(-?[\d,]*\.?\d+)", text, re.I)
    found = said or re.findall(r"-?[\d,]*\.?\d+", text)
    try:
        return float(found[-1].replace(",", "")) if found else None
    except ValueError:
        return None


def prompt(question: str) -> list[dict]:
    return [{"role": "system", "content": SYSTEM}, {"role": "user", "content": question}]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sums", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("check.md"))
    parser.add_argument("--count", type=int, default=60)
    parser.add_argument("--same", type=int, default=12)
    parser.add_argument("--thinking", type=int, default=0)
    parser.add_argument("--most", type=int, default=700)
    options = parser.parse_args()
    lines: list[str] = []

    def note(line: str) -> None:
        print(line, file=sys.stderr, flush=True)
        lines.append(line)
        options.out.write_text("\n".join(lines) + "\n")

    import common

    path = common.model_path("chat")
    note(f"# {path}\nmlx {mx.__version__}, {mx.device_info().get('device_name', 'processor')}\n")
    kernels(note)

    # Every nth, so that they come from all over the file.
    everything = [json.loads(line) for line in options.sums.read_text().splitlines()]
    sums = everything[:: max(1, len(everything) // options.count)][: options.count]

    plain = Plain(path)
    right = cut = tokens = 0
    wrong, texts = [], []
    began = time.perf_counter()
    for one in sums:
        text, count, was_cut = plain.ask(prompt(one["question"]), options.most, options.thinking)
        texts.append(text)
        tokens, cut = tokens + count, cut + was_cut
        wanted = float(one["answer"].split("####")[-1].replace(",", ""))
        if number(text) == wanted:
            right += 1
        else:
            wrong.append(f"- wanted {wanted:g}, got {number(text)}: {one['question'][:90]}")
    seconds = time.perf_counter() - began
    peak = mx.get_peak_memory() / 1e9
    del plain
    gc.collect()
    mx.clear_cache()

    if not options.thinking:
        note("\n## 2. The app's server against the plain library")
        app = App(path)
        try:
            for name in ("first time", "again, from the cache"):
                alike = sum(
                    app.ask(prompt(one["question"]), options.most).strip() == text.strip()
                    for one, text in zip(sums[: options.same], texts)
                )
                note(f"- {name}: {alike} of {min(options.same, len(sums))} answers are the same")
        finally:
            app.close()
        note("A few may differ by a word, because rounding differs. Most should not.")

    note(f"\n## 3. Sums, {'thinking for at most ' + str(options.thinking) if options.thinking else 'without thinking'}")
    note(f"**{right} of {len(sums)} right ({right / len(sums):.0%})**, {seconds / len(sums):.0f} s each, "
         f"{tokens / seconds:.0f} tokens a second, at most {peak:.1f} GB")
    if options.thinking:
        note(f"Thinking was cut off in {cut}.")
    for line in wrong:
        note(line)


if __name__ == "__main__":
    main()
