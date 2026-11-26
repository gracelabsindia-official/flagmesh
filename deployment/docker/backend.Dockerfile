# FlagMesh API and worker image (same image, different command).
FROM python:3.11-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv/backend

COPY app/backend/pyproject.toml ./
COPY app/backend/app ./app
RUN pip install .

COPY app/backend/alembic.ini ./
COPY app/backend/migrations ./migrations
COPY app/workers/worker.py ./worker.py

RUN useradd --system --uid 10001 flagmesh
USER flagmesh
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 \
  CMD python -c "import urllib.request,sys; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/readyz', timeout=2)" || exit 1
# uvicorn handles SIGTERM with graceful shutdown.
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
