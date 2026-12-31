# LENORY LiveKit voice worker — deploy as a separate Render Background Worker
# or LiveKit Cloud agent. Does not replace the Node backend.
FROM python:3.12-slim

WORKDIR /app
RUN pip install --no-cache-dir uv
COPY pyproject.toml ./
COPY src ./src
RUN uv pip install --system -e .

ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "agent", "start"]
