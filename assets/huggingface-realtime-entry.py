"""The speech server that Hermes Live runs on Apple Silicon Macs.

Hermes writes the answers. This server only turns speech into text and reads
text aloud, so speech-to-speech starts here without a language model.
"""

from __future__ import annotations

import sys
from importlib.metadata import version
from threading import Thread
from typing import Any, Callable, Iterator


EXPECTED_VERSION = "1.1.0"
MAX_TEXT_CHARS = 2_000
VOICE_LANGUAGES = {
    "kokoro": ("en", "es", "fr", "hi", "it", "pt"),
    "qwen3": ("de", "en", "es", "fr", "it", "ja", "ko", "pt", "ru", "zh"),
}
# Kokoro's sentences come without the silence around them.
PAUSE_SECONDS = 0.15
SAMPLE_RATE = 16_000
# MLX keeps freed memory for reuse and sets no limit of its own.
MLX_CACHE_BYTES = 512 * 1024 * 1024
# One model uses the GPU at a time. speech-to-speech gives the recognizer five
# seconds to get its turn and then drops what the user said.
RECOGNIZER_WAIT_SECONDS = 60.0


def _require_expected_version() -> None:
    installed = version("speech-to-speech")
    if installed != EXPECTED_VERSION:
        raise RuntimeError(f"Hermes Live expected speech-to-speech {EXPECTED_VERSION}, got {installed}.")


def _text_to_read(request: Any) -> str:
    metadata = getattr(request.response, "metadata", None)
    text = metadata.get("hermes_live_exact_speech") if isinstance(metadata, dict) else None
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
        raise ValueError("This server only reads the text that Hermes Live sends.")
    return text


def _replace_language_model(tts: str) -> None:
    """Put a reader where speech-to-speech expects a language model."""

    from speech_to_speech.baseHandler import BaseHandler
    from speech_to_speech.LLM import language_model
    from speech_to_speech.pipeline import language_detection
    from speech_to_speech.pipeline.messages import EndOfResponse, GenerateResponseRequest, LLMResponseChunk

    class TextReader(BaseHandler):
        def setup(self, cancel_scope: Any = None, speculative_turns: Any = None, **_model: Any) -> None:
            self.cancel_scope = cancel_scope
            self.speculative_turns = speculative_turns
            self.language: str | None = None
            self.detector = language_detection.build_language_detector(VOICE_LANGUAGES[tts], preload=True)

        def _language_of(self, text: str) -> str | None:
            # A text too short to tell keeps the language of the one before it.
            detected = language_detection.detect_language_from_text(
                text,
                self.detector,
                minimum_confidence_gap=language_detection.MIN_ASSISTANT_CONFIDENCE_GAP,
                allow_short_cjk=True,
            )
            self.language = detected or self.language
            return self.language

        def process(self, request: Any) -> Iterator[Any]:
            if not isinstance(request, GenerateResponseRequest):
                return
            turn = {
                "turn_id": request.turn_id,
                "turn_revision": request.turn_revision,
                "cancel_generation": self.cancel_scope.generation if self.cancel_scope else None,
                "response_key": request.response_key,
            }
            try:
                text = _text_to_read(request)
            except ValueError as error:
                yield EndOfResponse(error=str(error), **turn)
                return
            if self.speculative_turns is None or self.speculative_turns.is_latest(
                request.turn_id, request.turn_revision
            ):
                language = self._language_of(text)
                # The voice starts on the first line while the others wait.
                for line in filter(str.strip, text.split("\n")):
                    yield LLMResponseChunk(
                        text=line,
                        language_code=language,
                        runtime_config=request.runtime_config,
                        response=request.response,
                        speech_stopped_at_s=request.speech_stopped_at_s,
                        **turn,
                    )
            yield EndOfResponse(**turn)

        def on_session_end(self) -> None:
            self.language = None

    language_model.LanguageModelHandler = TextReader


def _prepare_kokoro() -> None:
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.models.kokoro.pipeline import KokoroPipeline
    from speech_to_speech.TTS.kokoro_handler import KokoroTTSHandler

    load_voice = KokoroPipeline.load_voice
    process = KokoroTTSHandler._process_mlx

    def load_voice_now(self: Any, *args: Any, **kwargs: Any) -> Any:
        # MLX loads lazily and on the thread that asked. speech-to-speech loads
        # voices on its main thread and speaks on another, where that fails.
        voice = load_voice(self, *args, **kwargs)
        mx.eval(voice)
        return voice

    def process_with_pause(self: Any, *args: Any, **kwargs: Any) -> Iterator[Any]:
        yield from process(self, *args, **kwargs)
        for _ in range(round(PAUSE_SECONDS * SAMPLE_RATE / self.blocksize)):
            yield np.zeros(self.blocksize, dtype=np.int16)

    KokoroPipeline.load_voice = load_voice_now
    KokoroTTSHandler._process_mlx = process_with_pause


def _prepare_parakeet() -> None:
    """Load the recognizer in half precision: same text, less time and memory."""

    import mlx.core as mx
    from mlx_audio.stt.models.parakeet.parakeet import Model
    from speech_to_speech.STT.parakeet_tdt_handler import ParakeetTDTSTTHandler

    setup = ParakeetTDTSTTHandler._setup_mlx
    decode = Model.decode
    take_turn = ParakeetTDTSTTHandler._compute_lock_context

    def setup_half(self: Any, model_name: str) -> None:
        setup(self, model_name)
        self.model.set_dtype(mx.bfloat16)
        mx.eval(self.model.parameters())

    def wait_longer(self: Any, handler_name: str, timeout: float, **options: Any) -> Any:
        is_final = handler_name == "ParakeetSTT-Final"
        return take_turn(self, handler_name, RECOGNIZER_WAIT_SECONDS if is_final else timeout, **options)

    ParakeetTDTSTTHandler._setup_mlx = setup_half
    ParakeetTDTSTTHandler._compute_lock_context = wait_longer
    Model.decode = lambda self, mel, *args, **kwargs: decode(self, mel.astype(mx.bfloat16), *args, **kwargs)


def _keep_models_ready_while_talking(tts: str) -> None:
    """macOS moves an idle server's models out of memory. Get them back when a
    voice session opens, before anyone speaks, and hold them until it closes."""

    import mlx.core as mx
    from speech_to_speech.api.openai_realtime.service import RealtimeService
    from speech_to_speech.STT.parakeet_tdt_handler import ParakeetTDTSTTHandler
    from speech_to_speech.utils.mlx_lock import MLXLockContext

    if tts == "kokoro":
        from speech_to_speech.TTS.kokoro_handler import KokoroTTSHandler as VoiceHandler
    else:
        from speech_to_speech.TTS.qwen3_tts_handler import Qwen3TTSHandler as VoiceHandler

    warmups: list[Callable[[], None]] = []

    def remember(handler: Any) -> None:
        warmup = handler.warmup

        def warmup_and_remember(self: Any) -> None:
            warmup(self)
            warmups.append(lambda: warmup(self))

        handler.warmup = warmup_and_remember

    def wake() -> None:
        for warmup in warmups:
            with MLXLockContext(handler_name="WakeUp", timeout=RECOGNIZER_WAIT_SECONDS) as acquired:
                if acquired:
                    warmup()

    remember(ParakeetTDTSTTHandler)
    remember(VoiceHandler)
    mx.set_cache_limit(MLX_CACHE_BYTES)
    register = RealtimeService.register
    unregister = RealtimeService.unregister

    def register_and_wake(self: Any) -> str:
        mx.set_wired_limit(mx.get_active_memory() + MLX_CACHE_BYTES)
        session_id = register(self)
        Thread(target=wake, name="wake-models", daemon=True).start()
        return session_id

    def unregister_and_release(self: Any, session_id: str) -> None:
        unregister(self, session_id)
        mx.set_wired_limit(0)

    RealtimeService.register = register_and_wake
    RealtimeService.unregister = unregister_and_release


def _keep_speech_out_of_the_logs() -> None:
    from speech_to_speech.pipeline.console import console

    console.quiet = True


def main() -> None:
    _require_expected_version()
    tts = sys.argv[sys.argv.index("--tts") + 1]
    _replace_language_model(tts)
    if tts == "kokoro":
        _prepare_kokoro()
    _prepare_parakeet()
    _keep_models_ready_while_talking(tts)
    _keep_speech_out_of_the_logs()
    from speech_to_speech.cli import main as upstream_main

    upstream_main()


if __name__ == "__main__":
    main()
