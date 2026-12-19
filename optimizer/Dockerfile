FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/src \
    PORT=8008

WORKDIR /app

# Create non-root runtime user
RUN adduser --disabled-password --gecos "" appuser

COPY pyproject.toml ./
COPY src ./src

RUN pip install --no-cache-dir --upgrade pip setuptools \
    && pip install --no-cache-dir .

USER appuser

EXPOSE 8008

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; p=os.getenv('PORT','8008'); urllib.request.urlopen(f'http://127.0.0.1:{p}/health')" || exit 1

CMD ["sh", "-c", "exec uvicorn shaadi_optimizer.api:app --host 0.0.0.0 --port ${PORT:-8008}"]
