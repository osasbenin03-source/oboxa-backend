FROM node:20-slim

# Install system deps + Python
RUN apt-get update && apt-get install -y \
    ffmpeg \
    python3 \
    python3-pip \
    python3-venv \
    && rm -rf /var/lib/apt/lists/*

# Install ONLY the tiny whisper model dependencies
# Using faster-whisper which is much lighter than openai-whisper
RUN python3 -m venv /opt/whisper-env && \
    /opt/whisper-env/bin/pip install --no-cache-dir \
    faster-whisper

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ ./src/
COPY whisper_service.py ./

EXPOSE 7860
CMD ["node", "src/server.js"]
