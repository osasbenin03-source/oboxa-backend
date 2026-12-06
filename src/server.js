'use strict';

require('dotenv').config();
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { StreamManager } = require('./streamManager');
const { transcribeAudio, isWhisperAvailable } = require('./transcribe');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });
const streamManager = new StreamManager();

// Middleware
app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json());

// Raw binary body parser for transcription endpoint only
app.use('/api/transcribe', express.raw({ type: 'application/octet-stream', limit: '15mb' }));

// ---------------------------------------------------------------------------
// REST endpoints
// ---------------------------------------------------------------------------

app.get('/health', (req, res) => {
  res.json({ status: 'ok', sessions: streamManager.listSessions().length });
});

// ── Transcription endpoints ─────────────────────────────────────────────────

// ── Test RTMP connection endpoint ──────────────────────────────────────────────
app.post('/api/test-stream', express.json(), async (req, res) => {
  const { rtmpUrl, streamKey, platform } = req.body || {};
  if (!rtmpUrl || !streamKey) {
    return res.status(400).json({ error: 'rtmpUrl and streamKey required' });
  }

  const { spawn } = require('child_process');
  const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg';

  // Build the full destination URL
  let dest;
  if (platform === 'youtube') {
    dest = `rtmps://a.rtmps.youtube.com:443/live2/${streamKey}`;
  } else {
    dest = `${rtmpUrl}/${streamKey}`;
  }

  // Send 5 seconds of test signal (silent black video)
  const args = [
    '-f', 'lavfi', '-i', 'color=c=black:size=1280x720:rate=30',
    '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency',
    '-b:v', '500k', '-g', '60',
    '-c:a', 'aac', '-b:a', '64k',
    '-t', '5',
    '-f', 'flv', dest,
  ];

  let output = '';
  const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  proc.stdout.on('data', d => { output += d.toString(); });
  proc.stderr.on('data', d => { output += d.toString(); });

  proc.on('close', (code) => {
    // Redact stream key from output
    const safe = output.replace(new RegExp(streamKey, 'g'), '[KEY]');
    res.json({ code, success: code === 0, log: safe.slice(-2000) });
  });

  proc.on('error', (e) => {
    res.status(500).json({ error: e.message });
  });

  setTimeout(() => { try { proc.kill(); } catch(_) {} }, 15000);
});
app.get('/api/transcribe/health', (req, res) => {
  res.json({ available: isWhisperAvailable(), model: process.env.WHISPER_MODEL || 'base' });
});

// POST /api/transcribe — receives raw audio blob, returns transcription
app.post('/api/transcribe', async (req, res) => {
  try {
    const buffer = req.body;
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      return res.json({ text: '', segments: [], type: 'instrumental' });
    }
    const result = await transcribeAudio(buffer, 'webm');
    res.json(result);
  } catch (err) {
    console.error('[transcribe error]', err.message);
    res.status(500).json({ text: '', segments: [], type: 'instrumental', error: err.message });
  }
});

app.post('/api/sessions', (req, res) => {
  const { destinations } = req.body;

  if (!Array.isArray(destinations) || destinations.length < 1) {
    return res.status(400).json({ error: 'destinations must be a non-empty array' });
  }

  for (const dest of destinations) {
    if (!dest.rtmpUrl || !dest.streamKey) {
      return res.status(400).json({ error: 'each destination must have rtmpUrl and streamKey' });
    }
  }

  const sessionId = uuidv4();
  streamManager.createSession(sessionId, destinations);
  return res.status(201).json({ sessionId });
});

app.get('/api/sessions/:id/status', (req, res) => {
  res.json(streamManager.getStatus(req.params.id));
});

app.delete('/api/sessions/:id', (req, res) => {
  streamManager.endSession(req.params.id);
  res.status(204).send();
});

// ---------------------------------------------------------------------------
// WebSocket upgrade
// ---------------------------------------------------------------------------

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const sessionId = url.searchParams.get('sessionId');

  if (!sessionId) {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request, sessionId);
  });
});

// ---------------------------------------------------------------------------
// WebSocket connection handler
// ---------------------------------------------------------------------------

wss.on('connection', (ws, request, sessionId) => {
  console.log(`[ws] client connected, sessionId=${sessionId}`);

  ws.on('message', (data, isBinary) => {
    if (isBinary) {
      try {
        streamManager.handleChunk(sessionId, data);
      } catch (err) {
        ws.send(JSON.stringify({ type: 'error', data: { message: err.message } }));
      }
    }
  });

  ws.on('close', () => {
    console.log(`[ws] client disconnected, sessionId=${sessionId}`);
    streamManager.endSession(sessionId);
  });

  ws.on('error', (err) => {
    console.error(`[ws] error for sessionId=${sessionId}:`, err.message);
  });

  // Keep Railway proxy alive with pings every 15 seconds
  const pingInterval = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'ping', data: {} }));
    } else {
      clearInterval(pingInterval);
    }
  }, 15000);

  ws.on('close', () => clearInterval(pingInterval));
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const PORT = process.env.PORT || 7860;
server.listen(PORT, () => {
  console.log(`Broadcaster backend running on port ${PORT}`);
});
