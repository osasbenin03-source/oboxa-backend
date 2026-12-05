FROM node:20-slim

# Install ffmpeg only — no Python/Whisper for now
RUN apt-get update && apt-get install -y ffmpeg && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ ./src/

EXPOSE 7860
CMD ["node", "src/server.js"]
