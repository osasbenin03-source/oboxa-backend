'use strict';

/**
 * Whisper-based audio transcription.
 * Receives an audio buffer (WebM/MP3), runs OpenAI Whisper CLI,
 * returns { text, segments, type } where type is 'vocal' | 'instrumental'.
 */

const { spawn }    = require('child_process');
const { writeFile, readFile, unlink } = require('fs/promises');
const { existsSync } = require('fs');
const path         = require('path');
const os           = require('os');
const crypto       = require('crypto');

const WHISPER_BIN   = process.env.WHISPER_BIN   || '/opt/whisper-env/bin/whisper';
const WHISPER_MODEL = process.env.WHISPER_MODEL  || 'base';
const TIMEOUT_MS    = 55000; // 55s — just under HF's 60s request timeout

function isWhisperAvailable() {
  return existsSync(WHISPER_BIN);
}

/**
 * Detect if a chunk is mostly instrumental (no vocals detectable).
 * Simple heuristic: Whisper returns empty or very short text for instrumental sections.
 */
function classifySegment(text) {
  const clean = (text || '').trim();
  if (!clean || clean.length < 4) return 'instrumental';
  // Common Whisper markers for music-only sections
  if (/^\[.*\]$/.test(clean)) return 'instrumental'; // e.g. [Music] [Applause]
  if (/^\(.*\)$/.test(clean)) return 'instrumental';
  return 'vocal';
}

async function transcribeAudio(audioBuffer, ext = 'webm') {
  if (!isWhisperAvailable()) {
    throw new Error('Whisper not installed. Deploy backend to Hugging Face Spaces.');
  }

  const id      = crypto.randomUUID();
  const tmpDir  = os.tmpdir();
  const inFile  = path.join(tmpDir, `oboxa_${id}.${ext}`);
  // Whisper names output based on input filename (without extension)
  const outBase = path.join(tmpDir, `oboxa_${id}`);
  const outJson = `${outBase}.json`;

  try {
    await writeFile(inFile, audioBuffer);

    await new Promise((resolve, reject) => {
      const args = [
        inFile,
        '--model',         WHISPER_MODEL,
        '--output_format', 'json',
        '--output_dir',    tmpDir,
        '--fp16',          'False',   // CPU mode — no float16
        '--language',      'auto',    // auto-detect language
        '--task',          'transcribe',
        '--condition_on_previous_text', 'False', // faster for short chunks
      ];

      console.log(`[transcribe] Running whisper on ${ext} chunk (${audioBuffer.length} bytes)`);
      const proc = spawn(WHISPER_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });

      let stderr = '';
      proc.stderr.on('data', d => { stderr += d.toString(); });
      proc.stdout.on('data', () => {}); // discard stdout

      const timer = setTimeout(() => {
        proc.kill('SIGTERM');
        reject(new Error('Whisper timed out after 55s'));
      }, TIMEOUT_MS);

      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`Whisper exited ${code}: ${stderr.slice(-300)}`));
      });

      proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    });

    // Read JSON output
    const raw  = await readFile(outJson, 'utf8');
    const data = JSON.parse(raw);

    const text     = (data.text || '').trim();
    const segments = (data.segments || []).map(s => ({
      start: s.start,
      end:   s.end,
      text:  (s.text || '').trim(),
      type:  classifySegment(s.text),
    }));

    // If no segments or all instrumental, classify whole chunk
    const overallType = segments.length === 0 || segments.every(s => s.type === 'instrumental')
      ? 'instrumental'
      : 'vocal';

    console.log(`[transcribe] Done. type=${overallType} text="${text.slice(0, 60)}"`);
    return { text, segments, type: overallType };

  } finally {
    await unlink(inFile).catch(() => {});
    await unlink(outJson).catch(() => {});
  }
}

module.exports = { transcribeAudio, isWhisperAvailable };
