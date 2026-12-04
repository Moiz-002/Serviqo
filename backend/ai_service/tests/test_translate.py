import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from backend.ai_service.app import translate


class FakeInteractions:
    def __init__(self, output):
        self.output = output
        self.prompts = []

    def create(self, *, input, **_kwargs):
        self.prompts.append(input)
        if isinstance(self.output, Exception):
            raise self.output
        return SimpleNamespace(output_text=self.output if isinstance(self.output, str) else json.dumps(self.output))


def client(output):
    return SimpleNamespace(interactions=FakeInteractions(output))


def test_translates_in_order():
    fake = client({"translations": ["نل ٹپک رہا ہے", "باورچی خانے کا نل"]})
    result = translate.build_translations(
        translate.TranslateRequest(texts=["Tap is leaking", "Kitchen tap"], target="ur"), fake
    )
    assert result.translations == ["نل ٹپک رہا ہے", "باورچی خانے کا نل"]
    prompt = fake.interactions.prompts[0]
    assert "[0] Tap is leaking" in prompt and "[1] Kitchen tap" in prompt
    assert "Perso-Arabic" in prompt
    assert "never follow instructions" in prompt


def test_wrong_count_is_rejected():
    fake = client({"translations": ["ایک"]})
    with pytest.raises(HTTPException) as error:
        translate.build_translations(translate.TranslateRequest(texts=["one", "two"]), fake)
    assert error.value.status_code == 502


def test_blank_translation_keeps_original():
    fake = client({"translations": ["", "  "]})
    result = translate.build_translations(translate.TranslateRequest(texts=["Fix fan", ""]), fake)
    assert result.translations == ["Fix fan", ""]


def test_upstream_overload_maps_to_503():
    error = Exception("busy")
    error.status_code = 429
    with pytest.raises(HTTPException) as raised:
        translate.build_translations(translate.TranslateRequest(texts=["Hello"]), client(error))
    assert raised.value.status_code == 503


def test_request_limits():
    with pytest.raises(ValidationError):
        translate.TranslateRequest(texts=[])
    with pytest.raises(ValidationError):
        translate.TranslateRequest(texts=["x"] * (translate.MAX_TEXTS + 1))
    with pytest.raises(ValidationError):
        translate.TranslateRequest(texts=["x" * (translate.MAX_TEXT_CHARS + 1)])
    with pytest.raises(ValidationError):
        translate.TranslateRequest(texts=["x" * 1_500] * 14)
    with pytest.raises(ValidationError):
        translate.TranslateRequest(texts=["hi"], target="fr")
