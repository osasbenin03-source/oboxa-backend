FROM node:20-slim

# Install system dependencies
RUN apt-get update && apt-get install -y \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

# Install Whisper in a venv
RUN python3 -m venv /opt/whisper-env && \
    /opt/whisper-env/bin/pip install --no-cache-dir openai-whisper

# Create non-root user
RUN useradd -m -u 1000 appuser && \
    mkdir -p /home/appuser/.cache/whisper && \
    chown -R appuser:appuser /home/appuser

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ ./src/

USER appuser

EXPOSE 7860
CMD ["node", "src/server.js"]
