'use strict';

const { RtmpPusher } = require('./rtmpPusher');

class StreamManager {
  constructor() {
    /** @type {Map<string, {pusher: RtmpPusher, startedAt: Date, bytesSent: number, destinations: Array, started: boolean}>} */
    this.sessions = new Map();
  }

  /**
   * Register a new session. FFmpeg is NOT started yet — it starts on the first chunk.
   * @param {string} sessionId
   * @param {Array<{platform: string, rtmpUrl: string, streamKey: string, rtmpsUrl?: string}>} destinations
   */
  createSession(sessionId, destinations) {
    const pusher = new RtmpPusher({
      destinations,
      ffmpegPath: process.env.FFMPEG_PATH || 'ffmpeg',
    });

    // Surface pusher errors as console warnings so the server stays up
    pusher.on('error', (err) => {
      console.error(`[stream] session=${sessionId} error: ${err.message}`);
    });

    this.sessions.set(sessionId, {
      pusher,
      startedAt: new Date(),
      bytesSent: 0,
      destinations,
      started: false,
    });
  }

  /**
   * Feed a binary chunk into the session's FFmpeg process.
   * @param {string} sessionId
   * @param {Buffer|Uint8Array} binaryData
   */
  handleChunk(sessionId, binaryData) {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    if (!session.started) {
      session.pusher.start();
      session.started = true;
    }

    session.pusher.write(binaryData);
    session.bytesSent += binaryData.length !== undefined ? binaryData.length : binaryData.byteLength;
  }

  /**
   * Stop and remove a session. No-op if sessionId is unknown.
   * @param {string} sessionId
   */
  endSession(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;

    session.pusher.stop();
    this.sessions.delete(sessionId);
  }

  /**
   * Return public status for a session. Stream keys are never included.
   * @param {string} sessionId
   * @returns {object}
   */
  getStatus(sessionId) {
    const session = this.sessions.get(sessionId);
    return {
      active: this.sessions.has(sessionId),
      sessionId,
      startedAt: session ? session.startedAt : null,
      bytesSent: session ? session.bytesSent : 0,
      destinations: session
        ? session.destinations.map((d) => ({ platform: d.platform, rtmpUrl: d.rtmpUrl }))
        : [],
    };
  }

  /**
   * Return all active session IDs.
   * @returns {string[]}
   */
  listSessions() {
    return Array.from(this.sessions.keys());
  }
}

module.exports = { StreamManager };
