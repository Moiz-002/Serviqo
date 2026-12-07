import base64
import json
import wave
import io
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from backend.ai_service.app import assistant
from backend.ai_service.app import recommendations as core


class FakeInteractions:
    def __init__(self, output):
        self.output = output
        self.prompts = []
        self.kwargs = []

    def create(self, *, input, **kwargs):
        self.prompts.append(input)
        self.kwargs.append(kwargs)
        if isinstance(self.output, Exception):
            raise self.output
        return SimpleNamespace(output_text=self.output if isinstance(self.output, str) else json.dumps(self.output))


class FakeModels:
    def __init__(self, text="", audio=None, mime="audio/L16;codec=pcm;rate=24000"):
        self.text = text
        self.audio = audio
        self.mime = mime
        self.calls = []

    def generate_content(self, *, model, contents, config=None):
        self.calls.append({"model": model, "contents": contents, "config": config})
        if self.audio is not None:
            inline = SimpleNamespace(data=self.audio, mime_type=self.mime)
            part = SimpleNamespace(inline_data=inline)
            return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))], text=None)
        return SimpleNamespace(text=self.text)


def fake_client(output=None, models=None):
    return SimpleNamespace(interactions=FakeInteractions(output), models=models or FakeModels())


def plan_request(**overrides):
    payload = {
        "role": "customer",
        "language": "en",
        "message": "My kitchen tap is leaking, call me on 0300-1234567",
        "pagePath": "/customer/dashboard",
        "tools": [
            {"name": "get_my_jobs", "description": "List the customer's jobs"},
            {"name": "draft_job_request", "description": "Prepare a job for confirmation"},
        ],
        "categories": ["Plumbing", "Electrical"],
        "cities": ["Lahore"],
    }
    payload.update(overrides)
    return assistant.PlanRequest(**payload)


def test_plan_prompt_redacts_contact_details_and_lists_only_allowed_tools():
    prompt = assistant.build_plan_prompt(plan_request())
    assert "0300-1234567" not in prompt
    assert "[redacted]" in prompt
    assert "- get_my_jobs:" in prompt
    assert "untrusted data" in prompt
    assert "Reply in English" in prompt


def test_plan_prompt_switches_to_urdu_and_includes_tool_results():
    request = plan_request(language="ur", toolResults=[{"name": "get_my_jobs", "result": '{"count": 2}'}])
    prompt = assistant.build_plan_prompt(request)
    assert "Reply in Urdu" in prompt
    assert "[get_my_jobs] {\"count\": 2}" in prompt


def test_plan_drops_tools_the_role_was_not_given():
    client = fake_client({
        "reply": "ignored",
        "tool_calls": [
            {"name": "get_my_jobs", "args": {"status": "open"}},
            {"name": "delete_everything", "args": {}},
        ],
    })
    result = assistant.build_plan(plan_request(), client)
    assert client.interactions.kwargs[0]["generation_config"] == {"thinking_level": "low"}
    assert [call.name for call in result.toolCalls] == ["get_my_jobs"]
    assert result.toolCalls[0].args.status == "open"
    assert result.reply == ""


def test_plan_returns_reply_when_no_tool_is_needed():
    client = fake_client({"reply": "Plumbing is the right category.", "tool_calls": []})
    result = assistant.build_plan(plan_request(), client)
    assert result.reply == "Plumbing is the right category."
    assert result.toolCalls == []


def test_plan_rejects_invalid_or_empty_model_output():
    with pytest.raises(HTTPException) as invalid:
        assistant.build_plan(plan_request(), fake_client("not json"))
    assert invalid.value.status_code == 502
    with pytest.raises(HTTPException) as empty:
        assistant.build_plan(plan_request(), fake_client({"reply": "", "tool_calls": []}))
    assert empty.value.status_code == 502


def test_plan_maps_upstream_rate_limits_to_503():
    error = Exception("rate limited")
    error.status_code = 429
    with pytest.raises(HTTPException) as busy:
        assistant.build_plan(plan_request(), fake_client(error))
    assert busy.value.status_code == 503


def test_transcribe_normalises_mobile_audio_types_and_cleans_output():
    models = FakeModels(text='  "Mera AC thanda nahi kar raha"\n')
    audio = base64.b64encode(b"fake-m4a-bytes" * 4).decode()
    request = assistant.TranscribeRequest(audioBase64=audio, mimeType="audio/x-m4a", language="ur")
    result = assistant.build_transcript(request, fake_client(models=models))
    assert result.text == "Mera AC thanda nahi kar raha"
    part = models.calls[0]["contents"][1]
    assert part.inline_data.mime_type == "audio/mp4"
    assert "Perso-Arabic Urdu script" in models.calls[0]["contents"][0]
    assert "never in Devanagari" in models.calls[0]["contents"][0]
    assert models.calls[0]["config"].thinking_config.thinking_level is not None


def test_transcribe_rejects_unsupported_or_invalid_audio():
    with pytest.raises(HTTPException) as unsupported:
        assistant.normalize_audio_type("video/mp4")
    assert unsupported.value.status_code == 415
    assert assistant.normalize_audio_type("audio/webm;codecs=opus") == "audio/webm"
    with pytest.raises(HTTPException) as invalid:
        assistant.decode_audio("***not-base64***")
    assert invalid.value.status_code == 400


def test_speech_wraps_raw_pcm_in_a_wav_container():
    pcm = b"\x00\x01" * 2400
    models = FakeModels(audio=pcm, mime="audio/L16;codec=pcm;rate=24000")
    result = assistant.build_speech(assistant.SpeakRequest(text="سلام", language="ur"), fake_client(models=models))
    assert result.mimeType == "audio/wav"
    with wave.open(io.BytesIO(base64.b64decode(result.audioBase64))) as wav:
        assert wav.getframerate() == 24000
        assert wav.getnchannels() == 1
        assert wav.readframes(10)
    config = models.calls[0]["config"]
    assert config.response_modalities == ["AUDIO"]


def test_speech_reports_missing_audio_as_bad_gateway():
    models = FakeModels(audio=b"")
    with pytest.raises(HTTPException) as missing:
        assistant.build_speech(assistant.SpeakRequest(text="Hello"), fake_client(models=models))
    assert missing.value.status_code == 502


def test_endpoints_require_the_backend_token_and_gemini(monkeypatch):
    client = TestClient(core.app)
    monkeypatch.setenv("AI_SERVICE_TOKEN", "secret-token")
    monkeypatch.setenv("GEMINI_API_KEY", "key")
    body = plan_request().model_dump()
    assert client.post("/v1/assistant/plan", json=body).status_code == 401
    assert client.post("/v1/assistant/plan", json=body, headers={"Authorization": "Bearer wrong"}).status_code == 401

    monkeypatch.delenv("GEMINI_API_KEY")
    unavailable = client.post("/v1/assistant/plan", json=body, headers={"Authorization": "Bearer secret-token"})
    assert unavailable.status_code == 503


def test_plan_endpoint_runs_the_agent(monkeypatch):
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "key")
    fake = fake_client({"reply": "Hi there", "tool_calls": []})
    monkeypatch.setattr(core, "_client", lambda: fake)
    response = TestClient(core.app).post("/v1/assistant/plan", json=plan_request().model_dump())
    assert response.status_code == 200
    assert response.json()["reply"] == "Hi there"


def test_health_reports_gemini_configuration(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    body = TestClient(core.app).get("/healthz").json()
    assert body["status"] == "ok"
    assert body["gemini"] == "missing"


def test_speech_sends_only_the_text_never_instructions():
    """Instructions in the TTS input get read aloud, so only the text is sent."""
    import base64 as _b64
    from types import SimpleNamespace
    from backend.ai_service.app import assistant as _a

    sent = []

    class Models:
        def generate_content(self, **kwargs):
            sent.append(kwargs["contents"])
            data = SimpleNamespace(data=_b64.b64encode(b"\x00\x00" * 10).decode(), mime_type="audio/L16;rate=24000")
            return SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[SimpleNamespace(inline_data=data)]))])

    _a.build_speech(_a.SpeakRequest(text="  آپ کس شہر میں کام کرتے ہیں؟ ", language="ur"), SimpleNamespace(models=Models()))
    assert sent == ["آپ کس شہر میں کام کرتے ہیں؟"]
