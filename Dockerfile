# PathWise API image for AletCloud app hosting (and any Dockerfile-based host).
#
# Built from the repository root so the backend keeps the folder layout its
# services resolve at import time: backend/services/*.py walk three levels up
# and expect ml/, data/ethiopia/ and docs/spec/ beside backend/. The local
# docker-compose files mount those folders instead; this image copies them in.
#
# Differences from docker/Dockerfile.backend (the compose image):
#   * the leftover US models (TensorFlow, Prophet) are never installed
#   * the port comes from $PORT, which AletCloud sets, defaulting to 8000
#
#   docker build -t pathwise-api .
#   docker run --rm -p 8000:8000 --env-file .env.production.local pathwise-api

FROM python:3.11-slim

# gcc / g++ / libpq-dev: build any Python extension without a wheel for this
# platform. libgomp1: OpenMP runtime used by scikit-learn. curl: health probes.
RUN apt-get update && apt-get install -y --no-install-recommends \
        gcc g++ libpq-dev libgomp1 curl \
    && rm -rf /var/lib/apt/lists/*

ENV PIP_DEFAULT_TIMEOUT=120 PIP_RETRIES=10 \
    PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

WORKDIR /app/backend

# Dependencies first so they cache across source-only changes.
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Application and the read-only inputs it loads at runtime.
COPY backend/ /app/backend/
COPY ml/ /app/ml/
COPY data/ethiopia/ /app/data/ethiopia/
COPY docs/spec/ /app/docs/spec/

# Unprivileged user; /app stays writable for the forecast memo and monitoring
# files the API writes (ephemeral on the platform: they last until the next
# deploy, which is fine, they are caches).
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin app \
    && chown -R app:app /app
USER app

ENV PORT=8000
EXPOSE 8000

# Shell form so $PORT expands; exec keeps uvicorn as PID 1 for clean signals.
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-8000}"]
