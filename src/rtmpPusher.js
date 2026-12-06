'use strict';

const { spawn }      = require('child_process');
const { EventEmitter } = require('events');
const { buildFfmpegArgs } = require('./audioProcessor');

class RtmpPusher extends EventEmitter {
  constructor({ destinations, ffmpegPath = '/usr/bin/ffmpeg' }) {
    super();
    this.destinations = destinations;
    this.ffmpegPath   = ffmpegPath;
    this.process      = null;
    this.started      = false;
    this.stopping     = false;    // set when stop() is called intentionally
    this.restarts     = 0;
    this.MAX_RESTARTS = 5;
    this._chunkQueue  = [];       // buffer chunks during restart
  }

  start() {
    if (this.stopping) return;
    const args = buildFfmpegArgs(this.destinations);
    console.log('[ffmpeg] starting process');

    this.process = spawn(this.ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
    });

    // Log stderr (redact keys)
    this.process.stderr.on('data', (chunk) => {
      const lines = chunk.toString('utf8').split('\n');
      for (const line of lines) {
        if (line.trim()) console.log(`[ffmpeg] ${this._redact(line)}`);
      }
    });

    // Auto-restart on unexpected exit
    this.process.on('close', (code) => {
      console.log(`[ffmpeg] exited with code ${code}`);
      if (!this.stopping && this.restarts < this.MAX_RESTARTS) {
        this.restarts++;
        console.log(`[ffmpeg] restarting (attempt ${this.restarts}/${this.MAX_RESTARTS})...`);
        setTimeout(() => this.start(), 1000);
      } else if (!this.stopping) {
        this.emit('error', new Error(`FFmpeg exited with code ${code} after ${this.restarts} restarts`));
        this.emit('stopped');
      }
    });

    this.process.on('error', (err) => {
      console.error('[ffmpeg] spawn error:', err.message);
      this.emit('error', new Error(`Failed to start FFmpeg: ${err.message}`));
    });

    // Flush any buffered chunks
    if (this._chunkQueue.length > 0) {
      console.log(`[ffmpeg] flushing ${this._chunkQueue.length} buffered chunks`);
      const queue = this._chunkQueue.splice(0);
      for (const chunk of queue) this.write(chunk);
    }

    this.started = true;
    this.emit('started');
  }

  write(chunk) {
    if (!this.process || !this.process.stdin.writable) {
      // Buffer up to 5 chunks during restart
      if (this._chunkQueue.length < 5) this._chunkQueue.push(chunk);
      return false;
    }
    const ok = this.process.stdin.write(chunk);
    if (!ok) {
      // stdin buffer full — wait for drain, discard new chunks meanwhile
      this.process.stdin.once('drain', () => {});
    }
    return ok;
  }

  stop() {
    this.stopping = true;
    this._chunkQueue = [];
    if (!this.process) return;
    const proc  = this.process;
    this.process = null;
    try { proc.stdin.end(); } catch (_) {}
    setTimeout(() => { try { proc.kill('SIGTERM'); } catch (_) {} }, 2000);
    this.emit('stopped');
  }

  _redact(str) {
    let out = str;
    for (const dest of this.destinations) {
      if (dest.streamKey) {
        const esc = dest.streamKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(esc, 'g'), '[KEY]');
      }
    }
    return out;
  }
}

module.exports = { RtmpPusher };
