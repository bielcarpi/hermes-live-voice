#!/usr/bin/env python3
"""Check the managed speech server's text reader without installing speech-to-speech."""

from __future__ import annotations

import importlib.util
import json
import sys
import types
from pathlib import Path
from types import SimpleNamespace
from typing import Any


ENTRYPOINT = Path(__file__).resolve().parents[1] / "assets" / "huggingface-realtime-entry.py"


class Message:
    def __init__(self, **values: Any) -> None:
        self.__dict__.update(values)


class GenerateResponseRequest(Message):
    pass


class LLMResponseChunk(Message):
    pass


class EndOfResponse(Message):
    error = None


class BaseHandler:
    def __init__(self, **setup: Any) -> None:
        self.setup(**setup)


def install_fake_upstream() -> tuple[Any, Any]:
    def module(name: str, **values: Any) -> Any:
        fake = types.ModuleType(name)
        fake.__dict__.update(values)
        sys.modules[name] = fake
        parent, _, child = name.rpartition(".")
        if parent:
            setattr(sys.modules[parent], child, fake)
        return fake

    def detect(text: str, _detector: Any, **_options: Any) -> str | None:
        return None if len(text) < 20 else "es" if "¿" in text or "está" in text else "en"

    module("speech_to_speech")
    module("speech_to_speech.baseHandler", BaseHandler=BaseHandler)
    module("speech_to_speech.LLM")
    language_model = module("speech_to_speech.LLM.language_model", LanguageModelHandler=object)
    module("speech_to_speech.pipeline")
    console = module("speech_to_speech.pipeline.console", console=SimpleNamespace(quiet=False)).console
    module(
        "speech_to_speech.pipeline.language_detection",
        MIN_ASSISTANT_CONFIDENCE_GAP=0.1,
        build_language_detector=lambda languages, preload: tuple(languages),
        detect_language_from_text=detect,
    )
    module(
        "speech_to_speech.pipeline.messages",
        EndOfResponse=EndOfResponse,
        GenerateResponseRequest=GenerateResponseRequest,
        LLMResponseChunk=LLMResponseChunk,
    )
    return language_model, console


def load_entrypoint() -> Any:
    spec = importlib.util.spec_from_file_location("hermes_live_hf_entry", ENTRYPOINT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def request(metadata: Any) -> GenerateResponseRequest:
    return GenerateResponseRequest(
        response=SimpleNamespace(metadata=metadata),
        runtime_config="session",
        turn_id="turn_1",
        turn_revision=1,
        speech_stopped_at_s=0.5,
        response_key="response_1",
    )


def main() -> None:
    language_model, console = install_fake_upstream()
    entrypoint = load_entrypoint()

    entrypoint.version = lambda _name: "9.9.9"
    try:
        entrypoint.main()
    except RuntimeError as error:
        assert f"expected speech-to-speech {entrypoint.EXPECTED_VERSION}" in str(error)
    else:
        raise AssertionError("A speech-to-speech version that was not tested must not start.")

    entrypoint._replace_language_model("kokoro")
    entrypoint._keep_speech_out_of_the_logs()
    assert console.quiet is True

    latest = True
    reader = language_model.LanguageModelHandler(
        cancel_scope=SimpleNamespace(generation=7),
        speculative_turns=SimpleNamespace(is_latest=lambda _turn, _revision: latest),
        model_name="never loaded",
    )

    def read(text: Any) -> list[Any]:
        return list(reader.process(request({"hermes_live_exact_speech": text})))

    output = read("The build is green now.\n\nAll the tests passed.")
    assert [type(item) for item in output] == [LLMResponseChunk, LLMResponseChunk, EndOfResponse]
    assert [item.text for item in output[:-1]] == ["The build is green now.", "All the tests passed."]
    assert {item.language_code for item in output[:-1]} == {"en"}
    assert all(item.response_key == "response_1" and item.cancel_generation == 7 for item in output)

    assert read("La versión está publicada.")[0].language_code == "es"
    assert read("Sí.")[0].language_code == "es", "A short answer keeps the language of the one before it."

    latest = False
    assert [type(item) for item in read("Too late.")] == [EndOfResponse]
    latest = True

    for bad in (None, "", " \n ", 42, "x" * (entrypoint.MAX_TEXT_CHARS + 1)):
        (end,) = read(bad)
        assert type(end) is EndOfResponse and end.error
    (end,) = reader.process(request(None))
    assert end.error

    if "--gateway-responses" in sys.argv:
        for response in json.load(sys.stdin):
            text = response["metadata"]["hermes_live_exact_speech"]
            assert "\n".join(item.text for item in list(reader.process(request(response["metadata"])))[:-1]) == text

    print("Managed local speech contract passed.")


if __name__ == "__main__":
    main()
