"""Run the real scripts with tiny random models, the way the app does."""

import base64
import contextlib
import http.client
import json
import os
import struct
import subprocess
import sys
import urllib.error
import urllib.request
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pytest

import tiny_models

PYTHON = Path(__file__).parent.parent
TOKEN = "test-token"


@pytest.fixture(scope="session")
def models(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("models")
    tiny_models.build_chat(folder / "chat")
    tiny_models.build_speech(folder / "speech")
    tiny_models.build_meaning(folder / "meaning")
    return folder


class Process:
    def __init__(self, script: str, models: Path) -> None:
        self.child = subprocess.Popen(
            [sys.executable, PYTHON / script],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env={
                **os.environ,
                "BRAIN_TOKEN": TOKEN,
                "BRAIN_CHAT_MODEL": str(models / "chat"),
                "BRAIN_SPEECH_MODEL": str(models / "speech"),
                "BRAIN_MEANING_MODEL": str(models / "meaning"),
                "HF_HUB_OFFLINE": "1",
            },
        )

    def read(self) -> dict[str, Any]:
        line = self.child.stdout.readline()
        assert line, "The process ended without a message."
        return json.loads(line)

    def close(self) -> int:
        """Close stdin, as the system does when the app quits or crashes."""
        self.child.stdin.close()
        try:
            return self.child.wait(timeout=10)
        finally:
            self.child.kill()


@pytest.fixture(scope="module")
def chat(models: Path) -> Iterator[int]:
    """The port of a running chat server."""
    process = Process("chat_server.py", models)
    listening = process.read()
    assert listening["event"] == "listening"
    assert process.read() == {"event": "ready"}
    yield listening["port"]
    assert process.close() == 0


@pytest.fixture(scope="module")
def speech(models: Path) -> Iterator[Process]:
    process = Process("transcriber.py", models)
    assert process.read() == {"event": "ready"}
    yield process
    assert process.close() == 0


def ask(port: int, token: str = TOKEN, **options: Any) -> list[str]:
    body = {
        "messages": [{"role": "user", "content": "hello " * 200}],
        "stream": True,
        "stream_options": {"include_usage": True},
        "max_tokens": 5,
        "chat_template_kwargs": {"enable_thinking": False},
        # The end of the answer is as likely as any other token here.
        "logit_bias": {"256": -100},
        **options,
    }
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {token}"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return [line.decode().strip() for line in response if line.strip()]


def chunks(lines: list[str]) -> list[dict[str, Any]]:
    return [json.loads(x[6:]) for x in lines if x.startswith("data: {")]


def test_streams_an_answer(chat: int) -> None:
    lines = ask(chat)
    assert lines[-1] == "data: [DONE]"
    deltas = [c["choices"][0] for c in chunks(lines) if c["choices"]]
    assert "".join(d["delta"].get("content") or "" for d in deltas)
    assert deltas[-1]["finish_reason"] == "length"
    # The app shows these as reading progress.
    assert any(line.startswith(": keepalive ") for line in lines)


def test_separates_thinking_from_the_answer(chat: int) -> None:
    lines = ask(chat, chat_template_kwargs={"enable_thinking": True})
    deltas = [c["choices"][0]["delta"] for c in chunks(lines) if c["choices"]]
    assert "".join(d.get("reasoning") or "" for d in deltas)
    assert not "".join(d.get("content") or "" for d in deltas)


def test_a_longer_chat_reuses_what_was_read(chat: int) -> None:
    question = {"role": "user", "content": "one two three " * 100}
    system = {"role": "system", "content": "Be brief."}
    title = {"role": "user", "content": "Write a title."}
    ask(chat, messages=[system, question])
    # The app asks for a title in between, which must not push the chat out.
    ask(chat, messages=[title])
    later = [system, question, {"role": "assistant", "content": "ok"}, title]
    usage = [c["usage"] for c in chunks(ask(chat, messages=later)) if c.get("usage")]
    assert usage[-1]["prompt_tokens_details"]["cached_tokens"] > 1000


def test_answers_many_at_once(chat: int) -> None:
    message = [{"role": "user", "content": "hello"}]
    with ThreadPoolExecutor(32) as pool:
        answers = pool.map(lambda _: ask(chat, messages=message), range(32))
        assert all(lines[-1] == "data: [DONE]" for lines in answers)


def test_an_answer_keeps_to_its_form(chat: int) -> None:
    schema = {
        "type": "object",
        "properties": {
            "numbers": {
                "type": "array",
                "items": {"type": "integer", "minimum": 3, "maximum": 5},
                "minItems": 1,
                "maxItems": 4,
            },
            "kind": {"enum": ["idea", "todo"]},
            "when": {"type": ["string", "null"], "maxLength": 5},
        },
        "required": ["numbers", "kind", "when"],
        "additionalProperties": False,
    }
    # Side by side, since they share their work.
    options = {"max_tokens": 200, "temperature": 1.5, "logit_bias": {}}
    options["chat_template_kwargs"] = {"enable_thinking": False, "answer_schema": schema}
    with ThreadPoolExecutor() as pool:
        answers = list(pool.map(lambda _: ask(chat, **options), range(4)))
    for lines in answers:
        deltas = [c["choices"][0] for c in chunks(lines) if c["choices"]]
        assert deltas[-1]["finish_reason"] == "stop"
        text = "".join(d["delta"].get("content") or "" for d in deltas)
        answer = json.loads(text)
        assert list(answer) == ["numbers", "kind", "when"]
        assert set(answer["numbers"]) <= {3, 4, 5}


def test_refuses_requests_without_the_token(chat: int) -> None:
    for path in ("/v1/chat/completions", "/v1/models"):
        with pytest.raises(urllib.error.HTTPError, match="401"):
            urllib.request.urlopen(f"http://127.0.0.1:{chat}{path}")
    with pytest.raises(urllib.error.HTTPError, match="401"):
        ask(chat, token="wrong")


def test_reports_how_long_a_tool_call_is_getting(chat: int) -> None:
    # Makes the model say only "<tool_call>", so everything after the first is
    # inside the call.
    lines = ask(chat, logit_bias={"260": 100})
    assert [x for x in lines if x.endswith("/0")][-1] == ": keepalive 5/0"


def test_hanging_up_stops_the_answer_quietly(models: Path) -> None:
    process = Process("chat_server.py", models)
    port = process.read()["port"]
    process.read()
    body = {
        "messages": [{"role": "user", "content": "hello"}],
        "stream": True,
        "max_tokens": 100_000,
        "logit_bias": {"256": -100},
    }
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {TOKEN}"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        for _ in range(4):
            response.readline()
    # With the endless answer still going, this one would share its time.
    assert ask(port)[-1] == "data: [DONE]"
    assert process.close() == 0
    assert "Traceback" not in process.child.stderr.read().decode()


def test_exits_when_the_model_fails(models: Path) -> None:
    process = Process("chat_server.py", models)
    port = process.read()["port"]
    process.read()
    impossible = {"enable_thinking": False, "answer_schema": {"type": "nonsense"}}
    # It may or may not get to the end of its headers.
    with contextlib.suppress(OSError, http.client.HTTPException):
        assert ask(port, chat_template_kwargs=impossible)[-1] != "data: [DONE]"
    assert process.child.wait(timeout=10) == 1
    assert "nonsense" in process.child.stderr.read().decode()


def send(process: Process, samples: np.ndarray) -> dict[str, Any]:
    process.child.stdin.write(struct.pack("<I", len(samples)))
    process.child.stdin.write(samples.astype("<f4").tobytes())
    process.child.stdin.flush()
    return process.read()


def test_transcribes_one_recording_after_another(speech: Process) -> None:
    noise = np.random.default_rng(0).normal(0, 0.1, 32_000)
    for _ in range(2):
        result = send(speech, noise)
        assert result["event"] == "result"
        assert isinstance(result["text"], str)


def test_a_very_short_recording_has_no_text(speech: Process) -> None:
    assert send(speech, np.zeros(100))["text"] == ""


def embed(process: Process, texts: list[str], kind: str = "idea") -> np.ndarray:
    request = json.dumps({"texts": texts, "as": kind})
    process.child.stdin.write(f"{request}\n".encode())
    process.child.stdin.flush()
    vectors = process.read()["vectors"]
    return np.array([np.frombuffer(base64.b64decode(v), dtype="<f4") for v in vectors])


def test_turns_texts_into_vectors(models: Path) -> None:
    process = Process("embedder.py", models)
    assert process.read() == {"event": "ready"}
    one, other, again = embed(process, ["Grow tomatoes", "日本語", "Grow tomatoes"])
    assert np.linalg.norm(one) == pytest.approx(1, abs=1e-5)
    assert np.allclose(one, again, atol=1e-5)
    assert not np.allclose(one, other, atol=1e-3)
    # A question is read together with what it is for.
    [question] = embed(process, ["Grow tomatoes"], "question")
    assert not np.allclose(one, question, atol=1e-3)
    [topic] = embed(process, ["Grow tomatoes"], "topic")
    assert not np.allclose(one, topic, atol=1e-3)
    assert not np.allclose(question, topic, atol=1e-3)
    # Far more than fits, and nothing at all.
    assert embed(process, ["word " * 5000, ""]).shape == (2, 32)
    assert process.close() == 0


@pytest.mark.parametrize("script", ["chat_server.py", "transcriber.py", "embedder.py"])
def test_a_missing_model_is_reported(script: str, tmp_path: Path) -> None:
    process = Process(script, tmp_path)
    messages = [process.read()]
    if messages[0]["event"] == "listening":
        messages.append(process.read())
    assert messages[-1]["event"] == "error"
    assert messages[-1]["message"]
    assert process.child.wait(timeout=20) != 0
