'use strict';

const { spawn }    = require('child_process');
const { writeFile, unlink } = require('fs/promises');
const { existsSync } = require('fs');
const path  = require('path');
const os    = require('os');
const crypto = require('crypto');

const PYTHON_BIN = process.env.PYTHON_BIN || '/opt/whisper-env/bin/python3';
const SCRIPT     = path.join(__dirname, '..', 'whisper_service.py');

function isWhisperAvailable() {
  return existsSync(PYTHON_BIN) && existsSync(SCRIPT);
}

async function transcribeAudio(audioBuffer, ext = 'webm') {
  if (!isWhisperAvailable()) {
    throw new Error('Whisper not available on this server.');
  }

  const id      = crypto.randomUUID();
  const tmpDir  = os.tmpdir();
  const inFile  = path.join(tmpDir, `oboxa_${id}.${ext}`);

  try {
    await writeFile(inFile, audioBuffer);

    const result = await new Promise((resolve, reject) => {
      const proc = spawn(PYTHON_BIN, [SCRIPT, inFile], {
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', d => { stdout += d.toString(); });
      proc.stderr.on('data', d => { stderr += d.toString(); });

      const timer = setTimeout(() => {
        proc.kill('SIGTERM');
        reject(new Error('Whisper timed out'));
      }, 55000);

      proc.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(`Whisper error: ${stderr.slice(-200)}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch (e) {
          reject(new Error(`Bad JSON from whisper: ${stdout.slice(0, 100)}`));
        }
      });

      proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    });

    return result;

  } finally {
    await unlink(inFile).catch(() => {});
  }
}

module.exports = { transcribeAudio, isWhisperAvailable };
