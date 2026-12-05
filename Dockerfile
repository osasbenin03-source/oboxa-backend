FROM node:20-slim

# Install system dependencies
RUN apt-get update && apt-get install -y \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

# Install Whisper in a venv (avoids pip externally-managed-environment error on Debian)
RUN python3 -m venv /opt/whisper-env && \
    /opt/whisper-env/bin/pip install --no-cache-dir openai-whisper

# Create non-root user (required by Hugging Face Spaces)
RUN useradd -m -u 1000 appuser

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ ./src/

# Pre-download Whisper 'base' model at build time so first request is instant
# (runs as root during build; model cached to /root/.cache/whisper)
RUN /opt/whisper-env/bin/python3 -c "import whisper; whisper.load_model('base')" || true

# Copy model cache to appuser's home so it's accessible at runtime
RUN cp -r /root/.cache /home/appuser/.cache 2>/dev/null || true && \
    chown -R appuser:appuser /home/appuser/.cache 2>/dev/null || true

USER appuser

EXPOSE 7860
CMD ["node", "src/server.js"]
