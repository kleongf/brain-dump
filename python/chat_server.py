"""Run the mlx_lm server for the desktop app.

This is the stock server with seven changes:

* It listens on a free port and reports the number, so nothing can clash.
* It only answers requests that carry the token the app generated. Without
  that, any web page open in a browser could send prompts to it.
* It does not need a network to start.
* It can keep an answer to a JSON schema, see form.py.
* It exits if the model fails, so that the app can start it again. The stock
  one stays, and turns every request down.
* It exits when the app does, even if the app crashed.
* It reports how long a tool call is getting. The stock server says nothing
  until the call is complete, so the app could not show progress, and the
  server would not notice that the app had stopped listening.
"""

import hmac
import os
import sys
import threading
from collections.abc import Callable, Iterator
from http.server import ThreadingHTTPServer
from socketserver import TCPServer

import mlx.core as mx
from mlx_lm import server
from mlx_lm.generate import TextStateMachine

import common
import form


def exit_when_stdin_closes() -> None:
    def wait() -> None:
        while sys.stdin.buffer.read(4096):
            pass
        os._exit(0)

    threading.Thread(target=wait, daemon=True).start()


def report_tool_calls(generate: Callable) -> Callable:
    def wrapper(
        self: object, request: object, args: object, progress_callback: Callable
    ) -> tuple[object, Iterator]:
        ctx, response = generate(self, request, args, progress_callback)

        def watch() -> Iterator:
            state = ctx.text_sm.make_state(ctx.initial_state)
            written = 0
            for part in response:
                state, _, name = TextStateMachine.step(state, part.text)
                if name == "tool":
                    written += 1
                    # Reading progress always has a total, so 0 marks this.
                    progress_callback(written, 0)
                yield part

        return ctx, watch()

    return wrapper


def keep_to_schema(make: Callable, tokenizer: Callable[[], object]) -> Callable:
    """Requests have no field for a schema here, but anything may be passed on to
    the chat template, which ignores what it does not know."""

    def wrapper(args: object) -> list[Callable]:
        processors = make(args) or []
        if schema := (args.chat_template_kwargs or {}).get("answer_schema"):
            processors.append(form.Form(tokenizer(), schema))
        return processors

    return wrapper


def main() -> None:
    messages = common.claim_stdout()
    exit_when_stdin_closes()
    token = os.environ.pop("BRAIN_TOKEN")
    mx.set_cache_limit(common.MLX_CACHE_LIMIT)

    class Server(ThreadingHTTPServer):
        # The app asks several things at once. macOS turns away what does not
        # fit in the line, and the stock line is 5 long.
        request_queue_size = 64

        def server_bind(self) -> None:
            # The stock one asks the network for the name of this Mac, which can
            # take half a minute when there is none.
            TCPServer.server_bind(self)
            self.server_name, self.server_port = self.server_address

        def handle_error(self, *args: object) -> None:
            # The app hangs up to stop an answer, which is nothing to report.
            if not isinstance(sys.exception(), ConnectionError):
                super().handle_error(*args)

    class Handler(server.APIHandler):
        def allowed(self) -> bool:
            given = self.headers.get("Authorization", "")
            if hmac.compare_digest(given.encode(), f"Bearer {token}".encode()):
                return True
            self.send_error(401)
            return False

        def do_GET(self) -> None:
            if self.allowed():
                super().do_GET()

        def do_POST(self) -> None:
            if self.allowed():
                super().do_POST()

        def do_OPTIONS(self) -> None:
            self.send_error(405)

    def serve(host: str, port: int, response_generator: object) -> None:
        def handler(*args: object, **kwargs: object) -> Handler:
            return Handler(response_generator, *args, **kwargs)

        httpd = Server((host, port), handler)
        common.send(messages, event="listening", port=httpd.server_address[1])
        listening.set()
        httpd.serve_forever()

    listening = threading.Event()
    load_default = server.ModelProvider.load_default
    loaded: list[server.ModelProvider] = []

    def load_and_report(self: server.ModelProvider) -> None:
        try:
            load_default(self)
            loaded.append(self)
        except Exception as error:
            common.send(messages, event="error", message=str(error))
            # This runs in a thread, whose failure would not end the process.
            os._exit(1)
        # The app has to know the port by then, and a small model loads faster
        # than the server starts.
        listening.wait()
        common.send(messages, event="ready")

    server.ModelProvider.load_default = load_and_report
    server._run_http_server = serve
    server._make_logits_processors = keep_to_schema(
        server._make_logits_processors, lambda: loaded[0].tokenizer._tokenizer
    )
    server.ResponseGenerator.generate = report_tool_calls(server.ResponseGenerator.generate)

    run_generate = server.ResponseGenerator._run_generate

    def run_or_exit(self: server.ResponseGenerator) -> None:
        run_generate(self)
        # It never ends by itself, and has written down why it did.
        os._exit(1)

    server.ResponseGenerator._run_generate = run_or_exit

    try:
        path = common.model_path("chat")
    except Exception as error:
        common.send(messages, event="error", message=str(error))
        sys.exit(1)

    sys.argv = [
        "mlx_lm.server",
        "--model", path,
        "--host", "127.0.0.1",
        "--port", "0",
        "--allowed-origins", "none",
        # Reuses what was already read of a chat, so only new text is read. The
        # size leaves room for a second chat and for writing titles.
        "--prompt-cache-size", "4",
        "--prompt-cache-bytes", "512MB",
        "--prefill-step-size", "512",
        "--log-level", "WARNING",
    ]  # fmt: skip
    server.main()


if __name__ == "__main__":
    main()
