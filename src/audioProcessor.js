'use strict';

/**
 * Build FFmpeg CLI arguments for RTMP/RTMPS broadcast.
 * Input: fragmented WebM from browser MediaRecorder via stdin (pipe:0).
 * Output: H.264/AAC FLV to one or more RTMP destinations via tee muxer.
 */
function buildFfmpegArgs(destinations, options = {}) {
  const {
    videoBitrate = '2500k',
    audioBitrate = '128k',
  } = options;

  const bufsizeValue = parseInt(videoBitrate, 10) * 2;
  const bufsizeUnit  = videoBitrate.replace(/[0-9]/g, '');
  const bufsize      = `${bufsizeValue}${bufsizeUnit}`;

  // Build output URL per destination
  const teeSegments = destinations.map((dest) => {
    const platform = (dest.platform || '').toLowerCase();
    let url;
    if (platform === 'youtube') {
      // Always use RTMPS port 443 — Render free tier blocks 1935
      url = `rtmps://a.rtmps.youtube.com:443/live2/${dest.streamKey}`;
    } else if (platform === 'twitter' || platform === 'x') {
      url = dest.rtmpsUrl || `${dest.rtmpUrl}/${dest.streamKey}`;
    } else {
      url = `${dest.rtmpUrl}/${dest.streamKey}`;
    }
    // onfail=ignore — if one platform fails, others keep going
    return `[onfail=ignore:f=flv]${url}`;
  });

  // Single destination = direct output (no tee overhead)
  // Multiple destinations = tee muxer
  const useTee = teeSegments.length > 1;

  const outputArgs = useTee
    ? ['-f', 'tee', '-map', '0:v?', '-map', '0:a?', teeSegments.join('|')]
    : ['-f', 'flv', teeSegments[0].replace('[onfail=ignore:f=flv]', '')];

  return [
    // Input — handle fragmented/corrupt WebM gracefully
    '-fflags', '+genpts+discardcorrupt',
    '-err_detect', 'ignore_err',
    '-i', 'pipe:0',

    // Video — CBR, constant frame rate, YouTube-compatible pixel format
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
    '-sc_threshold', '0',
    '-r', '30',              // force constant 30fps output

    // Audio
    '-c:a', 'aac',
    '-b:a', audioBitrate,
    '-ar', '44100',
    '-ac', '2',

    ...outputArgs,
  ];
}

module.exports = { buildFfmpegArgs };
