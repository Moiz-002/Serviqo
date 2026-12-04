# Serviqo AI service (Modules 9, 10 and 11). Build from backend/ai_service:
#   docker build -t serviqo-ai backend/ai_service
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
RUN useradd --create-home --uid 10001 serviqo
USER serviqo

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/healthz', timeout=4)"

# Keep the service private (internal network only) and set AI_SERVICE_TOKEN.
CMD ["uvicorn", "app.recommendations:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "2"]
