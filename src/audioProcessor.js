'use strict';

/**
 * Build FFmpeg CLI arguments for a single-destination RTMP/RTMPS broadcast.
 * Input is fragmented WebM from MediaRecorder via stdin (pipe:0).
 *
 * @param {Array<{platform: string, rtmpUrl: string, streamKey: string, rtmpsUrl?: string}>} destinations
 * @param {object} options
 * @param {string} [options.videoBitrate='2500k']
 * @param {string} [options.audioBitrate='128k']
 * @param {number} [options.fps=30]
 * @returns {string[]}
 */
function buildFfmpegArgs(destinations, options = {}) {
  const {
    videoBitrate = '2500k',
    audioBitrate = '128k',
    fps = 30,
  } = options;

  // bufsize = 2× videoBitrate for CBR mode
  const bufsizeValue = parseInt(videoBitrate, 10) * 2;
  const bufsizeUnit = videoBitrate.replace(/[0-9]/g, '');
  const bufsize = `${bufsizeValue}${bufsizeUnit}`;

  // Build the destination URL for the first (primary) destination.
  // Single-output direct FLV — tee muxer removed for reliability.
  const dest = destinations[0];
  const platform = (dest.platform || '').toLowerCase();

  let destUrl;
  if (platform === 'youtube') {
    // YouTube requires RTMPS on port 443 (Render free tier blocks 1935)
    destUrl = `rtmps://a.rtmps.youtube.com:443/live2/${dest.streamKey}`;
  } else if (platform === 'twitter' || platform === 'x') {
    destUrl = dest.rtmpsUrl || `${dest.rtmpUrl}/${dest.streamKey}`;
  } else {
    destUrl = `${dest.rtmpUrl}/${dest.streamKey}`;
  }

  return [
    // Input: handle fragmented/corrupt WebM gracefully; generate missing PTS
    '-fflags', '+genpts+discardcorrupt',
    '-i', 'pipe:0',

    // Video encoding — CBR, constant frame rate, YouTube-compatible
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-x264-params', 'nal-hrd=cbr:force-cfr=1',
    '-b:v', videoBitrate,
    '-minrate', videoBitrate,
    '-maxrate', videoBitrate,
    '-bufsize', bufsize,
    '-pix_fmt', 'yuv420p',
    '-g', '60',
    '-keyint_min', '60',

    // Audio encoding
    '-c:a', 'aac',
    '-b:a', audioBitrate,
    '-ar', '44100',
    '-ac', '2',

    // Single direct FLV output
    '-f', 'flv',
    destUrl,
  ];
}

module.exports = { buildFfmpegArgs };
