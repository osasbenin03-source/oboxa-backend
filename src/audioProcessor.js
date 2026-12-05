'use strict';

/**
 * Build FFmpeg CLI arguments for an RTMP multi-destination tee broadcast.
 *
 * @param {Array<{platform: string, rtmpUrl: string, streamKey: string, rtmpsUrl?: string}>} destinations
 * @param {object} options
 * @param {string} [options.videoBitrate='2500k']
 * @param {string} [options.audioBitrate='128k']
 * @param {number} [options.fps=30]
 * @param {number} [options.width=1280]
 * @param {number} [options.height=720]
 * @returns {string[]}
 */
function buildFfmpegArgs(destinations, options = {}) {
  const {
    videoBitrate = '2500k',
    audioBitrate = '128k',
    fps = 30,
    width = 1280,
    height = 720,
  } = options;

  // Double the numeric part of videoBitrate for bufsize
  const bufsizeValue = parseInt(videoBitrate, 10) * 2;
  const bufsizeUnit = videoBitrate.replace(/[0-9]/g, '');
  const bufsize = `${bufsizeValue}${bufsizeUnit}`;

  // Build tee output segments per destination
  const teeSegments = destinations.map((dest) => {
    const platform = (dest.platform || '').toLowerCase();

    if (platform === 'facebook' || platform === 'instagram') {
      // RTMPS destinations (port 443)
      return `[onfail=ignore:f=flv]${dest.rtmpUrl}/${dest.streamKey}`;
    }

    if (platform === 'twitter' || platform === 'x') {
      // rtmpsUrl already contains the full path including stream key
      return `[onfail=ignore:f=flv]${dest.rtmpsUrl || dest.rtmpUrl}`;
    }

    // YouTube and all others
    return `[f=flv]${dest.rtmpUrl}/${dest.streamKey}`;
  });

  const teeOutput = teeSegments.join('|');

  return [
    // Input options — low-latency pipe
    '-probesize', '32',
    '-analyzeduration', '0',
    '-fflags', 'nobuffer',
    '-flags', 'low_delay',
    '-re',
    '-i', 'pipe:0',

    // Video encoding
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-tune', 'zerolatency',
    '-b:v', videoBitrate,
    '-maxrate', videoBitrate,
    '-bufsize', bufsize,
    '-g', '60',
    '-keyint_min', '60',
    '-sc_threshold', '0',

    // Video scale (ensure even dimensions)
    '-vf', `scale=${width}:${height}`,

    // Audio encoding
    '-c:a', 'aac',
    '-b:a', audioBitrate,
    '-ar', '44100',

    // Tee mux output
    '-f', 'tee',
    '-map', '0:v',
    '-map', '0:a',
    teeOutput,
  ];
}

module.exports = { buildFfmpegArgs };
