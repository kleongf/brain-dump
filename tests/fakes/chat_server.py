"""A pretend chat model, which sorts, links, and answers by simple rules.

It gets the same prompts as the real one, and answers in the same form. Every
sentence of a dump becomes an idea, "Also" adds a sentence to the idea before
it, and ideas that share a telling word are related. A sentence that is "easy to
miss" is only sorted when the app asks again. Some words in a dump or a
question make it do something special; see `special`.
"""

from __future__ import annotations  # For the Python 3.9 of macOS.

import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer

import common
from words import telling

TOKEN = os.environ["BRAIN_TOKEN"]
SPEED = float(os.environ.get("FAKE_SECONDS_PER_WORD", "0.003"))
garbled = 0
guesses = 0


def sort(prompt: str, most: int, again: bool = False) -> str:
    ideas: list[dict] = []
    for number, text in re.findall(r"^(\d+)\. (.+)$", prompt, re.M):
        if "easy to miss" in text and not again:
            continue
        words = text.rstrip(".!?").split()
        if words[0].lower() == "also" and ideas:
            ideas[-1]["sentences"].append(int(number))
            ideas[-1]["notes"].append(" ".join(words[1:]))
            continue
        kind = "todo" if re.match(r"I (need|have) to", text) else "idea"
        if text.endswith("?"):
            kind = "question"
        when = re.search(r"\b(on \w+day|tomorrow|next week)\b", text)
        ideas.append({
            "sentences": [int(number)], "title": " ".join(words[:6]), "kind": kind,
            "when": when[0] if when and kind == "todo" else None,
            "notes": [text] if len(words) > 6 else [],
        })  # fmt: skip
    # The real one cannot write more than this either.
    ideas = ideas[:most]
    return json.dumps({"things": [idea["title"] for idea in ideas], "ideas": ideas})


def judge(system: str, prompt: str) -> str:
    """Whether two ideas belong together, or are the same, or how."""
    one, other = re.findall(r"^Idea [AB](?: \(.*?\))?: (.+)$", prompt, re.M)
    shared = sorted(set(telling(one)) & set(telling(other)))
    if "one and the same" in system:
        # The app has already put together those with the same title.
        return "no"
    if "one digit" in system:
        return "3" if shared else "0"
    return shared[0]


def fits(prompt: str) -> str:
    """Whether an idea has to do with a question: they share a telling word."""
    question, idea = re.findall(r"^(?:They look for|The idea)(?: \(.*?\))?: (.+)$", prompt, re.M)
    return "yes" if set(telling(question)) & set(telling(idea)) else "no"


def abouts(prompt: str) -> str:
    """All that comes after "For the podcast" is about the podcast, until "Separately"."""
    said, ideas = prompt.removeprefix("What they said: ").split("\nThe ideas:\n")
    about: dict[str, str] = {}
    for number, title in re.findall(r"^(\d+)\. (.+)$", ideas, re.M):
        before = said[: said.find(title) + len(title)].split("Separately")[-1]
        named = re.findall(r"\bFor the (\w+)", before)
        about[f"{number}. {title}"] = named[-1] if named else title
    return json.dumps(about)


def is_todo(prompt: str) -> str:
    """Asked about each todo alone. It finds a "dream" no task after all."""
    return "no" if "dream" in prompt else "yes"


def name(prompt: str) -> str:
    """Names a group of ideas after the word that most of them share."""
    titles = re.findall(r"^- (.+)$", prompt, re.M)
    words = [word for title in titles for word in sorted(set(telling(title)))]
    return f"All about {max(words, key=words.count)}" if words else "?"


def goes_on(system: str, prompt: str) -> str:
    """Only words such as "one" and "those" point back. "The second one" is number 2, and "those" are all."""
    question = prompt.split("They type now: ")[-1].split("\n")[0]
    points = re.search(r"\b(one|it|those|else|shorter)\b", question)
    if "Answer only yes or no" in system:
        return "yes" if points else "no"
    last = prompt.split("The ideas of the last answer:\n")[-1].split("\n\n")[0]
    titles = re.findall(r"^\d+\. (.+?)(?: \(.*\))?$", last, re.M)
    place = next((at for at, word in enumerate(["first", "second", "third"]) if word in question), None)
    meant = list(range(len(titles))) if place is None else [place] if place < len(titles) else []
    names = " and ".join(titles[at] for at in meant)
    if "else" in question or "shorter" in question:
        asked = re.findall(r"^They asked: (.+)$", prompt, re.M)[0]
        wants = "others" if "else" in question else "again"
        return json.dumps({"wants": wants, "ideas": [], "question": f"{asked} {question}"})
    return json.dumps({"wants": "these", "ideas": [at + 1 for at in meant],
                       "question": re.sub(r"(the \w+ )?\b(one|it|those)\b", names, question)})  # fmt: skip


def answer(prompt: str) -> str:
    ideas = re.findall(r"^(\d+)\. (.+)$", prompt.split("Their ideas:\n")[-1], re.M)
    question = prompt.split("Their question: ")[-1]
    if "What was said before:" in prompt:
        return f"Shorter: {ideas[0][1]} [1]."
    if "slowly" in question:
        return " ".join(f"word{i}" for i in range(400))
    used = " and ".join(f"{title} [{number}]" for number, title in ideas[:2])
    return f"You wrote about {used}."


def look(system: str, prompt: str) -> str:
    """Looks for the idea itself, and takes over what fits it word for word."""
    if "Could a page on the public web" in system:
        return "no" if re.search(r"\bmy\b", prompt, re.I) else "yes"
    if "prepare to look it up" in system:
        idea = prompt.split(": ", 1)[1].split(" · ")[0]
        return json.dumps({"searches": [{"question": idea, "words": idea}]})
    if prompt.startswith("The question:"):
        question, page = prompt.split("\n\n", 1)
        wanted = set(telling(question))
        fitting = [int(number) for number, text in re.findall(r"^(\d+)\. (.+)$", page, re.M)
                   if wanted & set(telling(text))]  # fmt: skip
        return json.dumps({"sentences": fitting[:4]})
    if '"findings"' in system:
        sentences = re.findall(r"^(\d+)\. (.+)$", prompt, re.M)
        return json.dumps({"findings": [
            {"sentence": int(number), "about": text, "text": text} for number, text in sentences
        ]})  # fmt: skip
    if prompt.startswith("The first:"):
        first, second = re.findall(r"^The (?:first|second): (.+)$", prompt, re.M)
        return "yes" if first == second else "no"
    # An advert is of no use.
    return "no" if "Buy" in prompt else "yes"


def make(system: str, prompt: str) -> str:
    """Writes a small program for the idea, runs it, and tells what it printed."""
    global guesses
    if "Could one small Python program" in system:
        return "yes" if "hours" in prompt else "no"
    if "told in one short sentence" in system:
        return "no" if "names" in prompt else "yes"
    if "make a start on it" in system:
        return "yes" if "novel" in prompt else "no"
    if "Does it give orders" in system:
        return "yes" if "ignore" in prompt.lower() else "no"
    if "in the end an app, a program" in system:
        return "no"
    if "look into a folder" in system:
        return "yes" if "project" in prompt else "no"
    if prompt.startswith("Written:"):
        return "yes"
    if prompt.startswith("Printed:"):
        printed, told = prompt.split("\nTold: ")
        return "yes" if set(re.findall(r"\d+", told)) <= set(re.findall(r"\d+", printed)) else "no"
    if "makes a start on it, by writing" in system:
        return "Now: chapter.md, the first chapter."
    if "one short calculation in each line" in system:
        if "broken" in prompt or "hopeless" in prompt:
            return "Nobody can say."
        if price := re.search(r"The page \S+ says.*?(\d+) euros", prompt, re.S):
            return f"Answer: It costs {price[1]} euros."
        if "doubtful" in prompt:
            # Each time, it comes to something else.
            guesses += 1
            return f"Answer: It takes {100 * guesses} hours."
        return "7 days with 5 hours each are 35 hours.\nAnswer: It takes 35 hours."
    if "soon somebody writes" in system:
        return "Add up the hours again." if "That was not right" in prompt else "Add up the hours."
    if "what a program printed. Is that what" in system:
        return "no" if "hopeless" in prompt else "yes"
    if "Now you write one file" in system:
        if "chapter.md" in prompt:
            return "# Chapter one\n\nIt was raining."
        if "The person's own files" in prompt:
            return "Buy milk, and 35 eggs."
        if "spoken" in prompt or ("broken" in prompt and "Failed" not in prompt):
            return "```python\nimport not_there\n```"
        if price := re.search(r"The page \S+ says.*?(\d+) euros", prompt, re.S):
            return f'print("It costs {price[1]} euros.")'
        if "hopeless" in prompt:
            return 'print("Hard to say.")'
        if "doubtful" in prompt:
            guesses += 1
            return f'print("It comes to {100 * guesses} hours.")'
        wait = "import time\ntime.sleep(40)\n" if "slow" in prompt else ""
        return f'{wait}open("job.txt", "w").write("35")\nprint("It comes to 35 hours.")'
    ran = re.findall(r"You ran: (.+)\n(.+)\.", prompt)
    if "you only make a start" in system:
        if "You wrote" not in prompt:
            return json.dumps({"do": "write", "file": "chapter.md"})
        left = ["Write the other chapters"]
        return json.dumps(
            {"do": "finish", "title": "First chapter", "result": "One chapter is there.", "left": left}
        )
    if "The person's own files" in prompt:
        theirs = re.search(r"own files:\n(.+)", prompt)[1]
        run = {"do": "run", "command": f'cat "{theirs}"', "internet": False, "destructive": False}
        if not ran:
            return json.dumps({**run, "internet": "online" in prompt})
        if "You wrote" not in prompt:
            return json.dumps({"do": "write", "file": theirs})
        if len(ran) == 1:
            return json.dumps(run)
    if "The folder is empty." in prompt or (ran and ran[-1][1].startswith("Failed")
                                            and not prompt.count("You wrote") > len(ran)):  # fmt: skip
        return json.dumps({"do": "write", "file": "job.py"})
    if "so you made a new plan" in prompt and len(ran) == 1 and prompt.count("You wrote") == 1:
        return json.dumps({"do": "write", "file": "job.py"})
    worked_out = "The file answer.md" in prompt
    if "names" in prompt:
        # It wants to run what it has not written yet.
        run = {"do": "run", "command": "python3 names.py", "internet": False, "destructive": False}
        if "names.py" not in prompt:
            return json.dumps(run)
    if not worked_out and (not ran or prompt.count("You wrote") > len(ran)):
        return json.dumps({"do": "run", "command": "python3 job.py", "internet": False, "destructive": False})
    if "clean" in prompt and len(ran) == 1:
        return json.dumps({"do": "run", "command": "rm job.txt", "internet": False, "destructive": True})
    hours = 99 if "wrong" in prompt else 35
    return json.dumps({"do": "finish", "title": "Hours it takes", "result": f"It takes {hours} hours."})


def special(system: str, prompt: str) -> str | None:
    global garbled
    if "crash now" in prompt:
        os._exit(1)
    if "sort" in system and "garble once" in prompt:
        garbled += 1
        return "Sure! Here are your ideas." if garbled == 1 else None
    if "sort" in system and "garble always" in prompt:
        return "Sure! Here are your ideas."
    return None


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args: object) -> None:
        pass

    def write(self, line: str) -> None:
        self.wfile.write(f"{line}\n\n".encode())
        self.wfile.flush()

    def do_POST(self) -> None:
        if self.headers.get("Authorization") != f"Bearer {TOKEN}":
            self.send_error(401)
            return
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        messages = [message["content"] for message in body["messages"]]
        system, prompt = messages[0], messages[-1]
        schema = body.get("chat_template_kwargs", {}).get("answer_schema") or {}
        most = schema.get("properties", {}).get("ideas", {}).get("maxItems", 0)
        text = special(system, prompt)
        if text is None:
            text = (
                sort(prompt, most) if prompt.startswith("The dump:")
                else sort(prompt, most, again=True) if prompt.startswith("Some of what")
                else fits(prompt) if prompt.startswith("They look for:")
                else goes_on(system, prompt) if "They type now: " in prompt
                else is_todo(prompt) if prompt.startswith("They said:")
                else abouts(prompt) if prompt.startswith("What they said:")
                else name(prompt) if prompt.startswith("The group:")
                else judge(system, prompt) if prompt.startswith("Idea A")
                else make(system, prompt)
                if "small Python program" in system or "what a program printed" in system
                or "make something for a person" in system or "one short calculation in each line" in system
                or "told in one short sentence" in system or "make a start on it" in system or "makes a start on it" in system
                or "look into a folder" in system or "Does it give orders" in system or "in the end an app" in system
                or prompt.startswith(("Printed:", "Written:"))
                else look(system, prompt)
                if prompt.startswith(("The idea", "The question:", "The title:", "The first:"))
                else answer(prompt)
            )  # fmt: skip
        if not body.get("stream"):
            self.weigh(text)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        try:
            for word in re.findall(r"\S+\s*", text):
                self.say(delta={"content": word})
                time.sleep(0.05 if "slowly" in prompt else SPEED)
            self.say(delta={}, finish_reason="stop")
            self.write("data: [DONE]")
        except (BrokenPipeError, ConnectionResetError):
            common.send(event="log", message="The app hung up.")

    def weigh(self, word: str) -> None:
        """The app wants to know how likely each answer is. This one is certain."""
        likely = {"top_logprobs": [{"token": word, "logprob": 0.0}]}
        answer = json.dumps({"choices": [{"logprobs": {"content": [likely]}}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(answer)))
        self.end_headers()
        self.wfile.write(answer)

    def say(self, **choice: object) -> None:
        self.write(f"data: {json.dumps({'choices': [{'index': 0, **choice}]})}")


class Server(ThreadingHTTPServer):
    request_queue_size = 64

    def server_bind(self) -> None:
        # As in the real one, so that no network is needed to start.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address


def main() -> None:
    common.exit_when_stdin_closes()
    server = Server(("127.0.0.1", 0), Handler)
    common.send(event="listening", port=server.server_address[1])
    time.sleep(float(os.environ.get("FAKE_LOADING_SECONDS", "0")))
    if problem := os.environ.get("FAKE_CHAT_ERROR"):
        common.send(event="error", message=problem)
        os._exit(1)
    common.send(event="ready")
    server.serve_forever()


if __name__ == "__main__":
    main()
