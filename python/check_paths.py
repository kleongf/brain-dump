"""Does the server's way of running the model give other numbers than the plain way?

  .venv/bin/python check_paths.py --sums test.jsonl --out check-paths.md

Goes next to check_model.py. Two texts that differ prove little, because one
word that was nearly a tie changes all that follows. So here, both ways read the
very same words, and each says how likely every next word is. No server is
needed, and it takes about a minute.

The server's way: the prompt in its three parts, in caches made for several
requests at once (which always come with a mask), and then one word at a time.

How to read it:
- Only near ties change, and the numbers are close: rounding, and no fault.
- The first choice changes where the plain way was sure, or it gets worse and
  worse along the text: a fault.
"""

import argparse
import json
from pathlib import Path

import mlx.core as mx
from check_model import prompt
from mlx_lm import load, stream_generate
from mlx_lm.models.cache import make_prompt_cache


def likely(model: object, parts: list[list[int]], written: list[int], together: bool) -> mx.array:
    """How likely each word is, after the prompt and after each word written."""
    cache = make_prompt_cache(model)
    if together:
        cache = [one.merge([one]) for one in cache]
    rows = []
    for index, part in enumerate([*parts, *([word] for word in written)]):
        scores = model(mx.array([part]), cache=cache)[0, -1].astype(mx.float32)
        # The parts before the last one only fill the cache.
        if index >= len(parts) - 1:
            rows.append(scores - mx.logsumexp(scores))
        mx.eval(scores, [one.state for one in cache])
    return mx.stack(rows)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--sums", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("check-paths.md"))
    parser.add_argument("--count", type=int, default=6)
    parser.add_argument("--most", type=int, default=250)
    options = parser.parse_args()
    import common

    model, tokenizer = load(common.model_path("chat"))
    everything = [json.loads(line) for line in options.sums.read_text().splitlines()]
    sums = everything[:: max(1, len(everything) // options.count)][: options.count]
    lines: list[str] = []

    def note(line: str) -> None:
        print(line, flush=True)
        lines.append(line)
        options.out.write_text("\n".join(lines) + "\n")

    ways = {
        "plain, prompt in parts": (True, False),
        "caches for several, prompt whole": (False, True),
        "as the server: both": (True, True),
    }
    seen = {name: [] for name in ways}
    for one in sums:
        words = tokenizer.apply_chat_template(
            prompt(one["question"]), add_generation_prompt=True, enable_thinking=False
        )
        written = [
            part.token for part in stream_generate(model, tokenizer, words, options.most)
        ][:-1]
        # Where the server cuts: after the instructions, and before the thinking marks.
        other = tokenizer.apply_chat_template(
            prompt(""), add_generation_prompt=False, enable_thinking=False
        )
        first = next((i for i, (a, b) in enumerate(zip(other, words)) if a != b), len(words) // 3)
        last = max(first + 1, len(words) - 5)
        # The last word of the prompt goes in alone, in every way.
        whole = [words[:-1], words[-1:]]
        cut = [part for part in (words[:first], words[first:last], words[last:-1], words[-1:]) if part]
        plain = likely(model, whole, written, False)
        top = mx.sort(plain, axis=-1)[:, -2:]
        margin = (top[:, 1] - top[:, 0]).tolist()
        choice = mx.argmax(plain, axis=-1)
        rows = mx.arange(len(written) + 1)
        for name, (in_parts, together) in ways.items():
            got = likely(model, cut if in_parts else whole, written, together)
            off = mx.abs(got[rows, choice] - plain[rows, choice]).tolist()
            changed = (mx.argmax(got, axis=-1) != choice).tolist()
            seen[name].append((off, changed, margin))

    note(f"mlx {mx.__version__}, {len(sums)} texts\n")
    note("| Way | Words | Off by, middle | Off by, most | First half | Second half | First choice changed | Surest that changed |")
    note("|---|---|---|---|---|---|---|---|")
    for name, texts in seen.items():
        off = sorted(value for text in texts for value in text[0])
        halves = [
            [v for text in texts for v in text[0][: len(text[0]) // 2]],
            [v for text in texts for v in text[0][len(text[0]) // 2 :]],
        ]
        early, late = (sum(half) / max(1, len(half)) for half in halves)
        flips = [gap for _, changed, margin in texts for hit, gap in zip(changed, margin) if hit]
        note(
            f"| {name} | {len(off)} | {off[len(off) // 2]:.4f} | {off[-1]:.3f} | {early:.4f} | {late:.4f} "
            f"| {len(flips)} | {f'{max(flips):.3f}' if flips else '-'} |"
        )
    note("\nAll numbers are differences of log likelihoods. A lead of 0.1 is a near tie, and with 2, "
         "the first choice was about 7 times as likely as the second.")


if __name__ == "__main__":
    main()
