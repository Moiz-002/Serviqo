import json
import time
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

from backend.ai_service.app import pricing
from backend.ai_service.app import recommendations as core

# Concept axes for the fake embedding model.
AXES = [("tap", "faucet"), ("leak", "drip"), ("fan",), ("geyser", "heater"), ("cabinet", "wood")]


def fake_vector(text):
    value = text.lower()
    vector = [1.0 if any(word in value for word in words) else 0.0 for words in AXES]
    return vector if any(vector) else [0.0, 0.0, 0.0, 0.0, 0.0001]


class FakeModels:
    def __init__(self):
        self.document_batches = []

    def embed_content(self, *, contents, config=None, **_kwargs):
        texts = [contents] if isinstance(contents, str) else contents
        if config is not None and config.task_type == "RETRIEVAL_DOCUMENT":
            self.document_batches.append(list(texts))
        return SimpleNamespace(embeddings=[SimpleNamespace(values=fake_vector(text)) for text in texts])


class FakeInteractions:
    def __init__(self, output):
        self.output = output
        self.prompts = []

    def create(self, *, input, **_kwargs):
        self.prompts.append(input)
        return SimpleNamespace(output_text=self.output if isinstance(self.output, str) else json.dumps(self.output))


class FakeClient:
    def __init__(self, output):
        self.models = FakeModels()
        self.interactions = FakeInteractions(output)


@pytest.fixture(autouse=True)
def clear_embedding_cache():
    core._embedding_cache.clear()
    yield
    core._embedding_cache.clear()


CATALOG = [
    pricing.CatalogService(id="tap", serviceType="Tap Installation", unit="per piece", relatedSkills=["Tap replacement"]),
    pricing.CatalogService(id="leak", serviceType="Pipe Leak Repair", unit="per job", relatedSkills=["Leak detection"]),
    pricing.CatalogService(id="geyser", serviceType="Gas Geyser Installation", unit="per job", relatedSkills=["Water heater installation"]),
]


def make_request(**job_overrides):
    job = {
        "title": "Dripping faucet in kitchen",
        "description": "Two kitchen faucets keep dripping. Call 0300 1234567.",
        "category": "Plumbing",
        "city": "Islamabad",
        "urgency": "scheduled",
        **job_overrides,
    }
    return pricing.PricingAnalysisRequest(
        job=pricing.PricingJob(**job),
        catalog=CATALOG,
        comparables=[
            pricing.ComparableJob(id="past-tap", title="Replace leaking tap", description="Old tap drips constantly"),
            pricing.ComparableJob(id="past-geyser", title="Geyser not heating", description="Gas heater needs service"),
        ],
    )


SIGNALS = {
    "service_summary": "Repair or replace two dripping kitchen faucets.",
    "primary_service_ids": ["tap", "leak", "invented-id"],
    "add_on_service_ids": [],
    "quantity": 2,
    "complexity": "complex",
    "complexity_reasons": ["Tap is inside a cabinet", "Tap is inside a cabinet", "  "],
    "missing_details": ["Are the taps mixer or single-lever?"],
}


def test_gemini_maps_free_text_onto_catalog_ids_and_extracts_scope():
    client = FakeClient(SIGNALS)
    result = pricing.build_pricing_analysis(make_request(), client)

    assert result.analysisMode == "gemini_hybrid"
    assert result.matchedServiceIds == ["tap", "leak"]
    assert result.quantity == 2
    assert result.complexity == "complex"
    assert result.complexityReasons == ["Tap is inside a cabinet"]
    assert result.missingDetails == ["Are the taps mixer or single-lever?"]
    assert result.summary == SIGNALS["service_summary"]
    assert {match.id: match.selectedByAi for match in result.serviceMatches}["tap"] is True


def test_embeddings_retrieve_semantically_similar_past_jobs_without_shared_words():
    # "faucet"/"drip" share no words with "tap"/"leaking", but share meaning.
    result = pricing.build_pricing_analysis(make_request(), FakeClient(SIGNALS))
    assert [match.id for match in result.comparableJobs] == ["past-tap"]
    assert result.comparableJobs[0].similarity >= pricing.COMPARABLE_MIN_SIMILARITY


def test_embeddings_reject_gemini_picks_that_do_not_fit_the_request():
    signals = {**SIGNALS, "primary_service_ids": ["geyser"]}
    result = pricing.build_pricing_analysis(make_request(), FakeClient(signals))
    assert "geyser" not in result.matchedServiceIds
    assert result.matchedServiceIds == ["tap"]


def test_semantic_match_is_used_when_gemini_picks_nothing():
    result = pricing.build_pricing_analysis(make_request(), FakeClient({**SIGNALS, "primary_service_ids": []}))
    assert result.matchedServiceIds == ["tap"]


def test_contact_details_are_redacted_before_reaching_gemini():
    client = FakeClient(SIGNALS)
    pricing.build_pricing_analysis(make_request(), client)
    assert "1234567" not in client.interactions.prompts[0]
    assert "[redacted]" in client.interactions.prompts[0]
    assert "Do not estimate or mention prices" in client.interactions.prompts[0]


def test_catalog_embeddings_are_cached_between_requests():
    client = FakeClient(SIGNALS)
    pricing.build_pricing_analysis(make_request(), client)
    pricing.build_pricing_analysis(make_request(), client)
    embedded = [text for batch in client.models.document_batches for text in batch]
    assert len(embedded) == len(set(embedded))


def test_invalid_gemini_output_is_a_gateway_error():
    with pytest.raises(HTTPException) as error:
        pricing.build_pricing_analysis(make_request(), FakeClient({**SIGNALS, "complexity": "extreme"}))
    assert error.value.status_code == 502


def test_endpoint_requires_backend_token_and_gemini_key(monkeypatch):
    from fastapi.testclient import TestClient

    client = TestClient(core.app)
    body = make_request().model_dump()
    monkeypatch.setenv("AI_SERVICE_TOKEN", "service-token")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    assert client.post("/v1/pricing/analyze", json=body).status_code == 401

    monkeypatch.delenv("GEMINI_API_KEY")
    response = client.post("/v1/pricing/analyze", json=body, headers={"Authorization": "Bearer service-token"})
    assert response.status_code == 503


def test_endpoint_returns_schema_with_fake_gemini(monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setenv("AI_SERVICE_TOKEN", "service-token")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(core, "_client", lambda: FakeClient(SIGNALS))
    response = TestClient(core.app).post(
        "/v1/pricing/analyze",
        json=make_request().model_dump(),
        headers={"Authorization": "Bearer service-token"},
    )
    assert response.status_code == 200
    assert response.json()["matchedServiceIds"] == ["tap", "leak"]


def test_endpoint_times_out_instead_of_hanging(monkeypatch):
    from fastapi.testclient import TestClient

    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.delenv("AI_SERVICE_TOKEN", raising=False)
    monkeypatch.setattr(pricing, "PRICING_TIMEOUT_SECONDS", 0.01)
    monkeypatch.setattr(pricing, "build_pricing_analysis", lambda request: time.sleep(0.2))
    response = TestClient(core.app).post("/v1/pricing/analyze", json=make_request().model_dump())
    assert response.status_code == 503


def test_add_on_services_are_returned_separately_from_primary_alternatives():
    signals = {**SIGNALS, "primary_service_ids": ["tap"], "add_on_service_ids": ["leak", "tap", "invented-id"]}
    result = pricing.build_pricing_analysis(make_request(), FakeClient(signals))
    assert result.matchedServiceIds == ["tap"]
    assert result.addOnServiceIds == ["leak"]


def test_unrelated_add_ons_are_dropped_by_the_embedding_check():
    signals = {**SIGNALS, "primary_service_ids": ["tap"], "add_on_service_ids": ["geyser"]}
    result = pricing.build_pricing_analysis(make_request(), FakeClient(signals))
    assert result.addOnServiceIds == []
