'use strict';

const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { buildFfmpegArgs } = require('./audioProcessor');

class RtmpPusher extends EventEmitter {
  /**
   * @param {object} opts
   * @param {Array<{platform: string, rtmpUrl: string, streamKey: string, rtmpsUrl?: string}>} opts.destinations
   * @param {string} [opts.ffmpegPath]
   */
  constructor({ destinations, ffmpegPath = '/usr/bin/ffmpeg' }) {
    super();
    this.destinations = destinations;
    this.ffmpegPath = ffmpegPath;
    this.process = null;
    this.started = false;
  }

  start() {
    const args = buildFfmpegArgs(this.destinations);

    this.process = spawn(this.ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
    });

    this.process.stderr.on('data', (chunk) => {
      const raw = chunk.toString('utf8');
      const lines = raw.split('\n');
      for (const line of lines) {
        if (line.trim()) {
          console.log(`[ffmpeg] ${this._redactKey(line)}`);
        }
      }
    });

    this.process.on('close', (code) => {
      if (code !== 0 && this.started) {
        this.emit('error', new Error(`FFmpeg exited with code ${code}`));
      }
      this.emit('stopped');
    });

    this.process.on('error', (err) => {
      this.emit('error', new Error(`Failed to start FFmpeg: ${err.message}`));
    });

    this.started = true;
    this.emit('started');
  }

  write(chunk) {
    if (this.process && this.process.stdin.writable) {
      const ok = this.process.stdin.write(chunk);
      if (!ok) {
        // stdin buffer is full — wait for drain before accepting more data.
        // We do not queue chunks: a growing queue causes increasing latency.
        this.process.stdin.once('drain', () => {});
      }
      return ok;
    }
    return false;
  }

  stop() {
    if (!this.process) return;

    const proc = this.process;
    this.process = null;

    try {
      proc.stdin.end();
    } catch (_) {
      // stdin may already be closed
    }

    setTimeout(() => {
      try {
        proc.kill('SIGTERM');
      } catch (_) {
        // process may have already exited
      }
    }, 2000);

    this.emit('stopped');
  }

  _redactKey(str) {
    let result = str;
    for (const dest of this.destinations) {
      if (dest.streamKey) {
        // Escape special regex characters in the stream key before substituting
        const escaped = dest.streamKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        result = result.replace(new RegExp(escaped, 'g'), '[REDACTED]');
      }
    }
    return result;
  }
}

module.exports = { RtmpPusher };
