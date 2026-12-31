// ─── Luna Music — Audio Engine v2 (Audio Revision) ───────────────────────────
// Injects a professional-grade Web Audio API chain into YouTube Music's page context.
//
// Signal chain (v2):
//   <video> → MediaElementSource
//     → Preamp (GainNode, -12 ~ +6 dB)
//     → 10-band Parametric EQ (ISO standard frequencies)
//     → Soft Clipper (WaveShaperNode, tanh curve — clipping protection)
//     → Bass Boost (lowshelf 100Hz)
//     → Stereo Widening (optional):
//         ChannelSplitter → high-pass side (200Hz) → mid/side matrix
//         → Haas effect (DelayNode, 0.1-0.7ms) → Crossfeed → ChannelMerger
//     → Crossfade Gain (fade-out/fade-in between tracks)
//     → Loudness Normalization (optional, gentle/aggressive):
//         DynamicsCompressor → Makeup Gain
//     → AudioContext.destination
//
// Key features over v1:
//   - 10-band parametric EQ with frequency-dependent Q values
//   - Preamp with soft clipping for distortion-free boosting
//   - Haas effect for natural stereo width perception
//   - Crossfeed for comfortable headphone listening
//   - Frequency-dependent widening (bass stays mono)
//   - Gentle/Aggressive loudness normalization modes
//   - Crossfade (gapless fade) between tracks
//   - Audio quality info exposure (sampleRate, channelCount)

import type { WebContents } from 'electron'
import type { EQBands, LoudnessNormMode } from '../shared/types'

// ─── Injection Script ─────────────────────────────────────────────────────────

function getAudioInjectorScript(): string {
  return /* javascript */ `
(function() {
  if (window.__lunaAudioInstalled__) {
    console.log('[Luna Audio v2] Already installed, skipping');
    return;
  }
  window.__lunaAudioInstalled__ = true;

  // ── State ───────────────────────────────────────────────────────────────
  var ctx = null;
  var source = null;
  var connectedVideo = null;

  // Preamp
  var preampGain = null;

  // EQ
  var filters = [];
  var eqEnabled = true;
  var eqAutoGain = null;  // GainNode — automatic compensation after EQ

  // Soft clipper
  var softClipper = null;

  // Bass boost
  var bassBoostFilter = null;

  // Stereo widening
  var splitter = null;
  var merger = null;
  var midGain = null;
  var sideGainL = null;
  var sideGainR = null;
  var rightInvertL = null;
  var rightInvertR = null;
  var sideHighPass = null;      // high-pass on side channel (keep bass mono)
  var wideningEnabled = false;
  var wideningAmount = 0.5;     // 0-1

  // Haas effect
  var haasDelay = null;
  var haasEnabled = false;
  var haasDelayMs = 0.3;        // 0.1-0.7 ms

  // Crossfeed
  var crossfeedLtoR = null;     // left → right (low-passed, attenuated)
  var crossfeedRtoL = null;     // right → left
  var crossfeedLPF_L = null;    // low-pass filter for L→R
  var crossfeedLPF_R = null;    // low-pass filter for R→L
  var crossfeedEnabled = false;
  var crossfeedAmount = 0.3;    // 0-1

  // Crossfade
  var crossfadeGain = null;
  var crossfadeEnabled = false;
  var crossfadeDuration = 5;    // seconds
  var crossfadeActive = false;

  // Loudness normalization
  var compressor = null;
  var makeupGain = null;
  var compressorBypass = null;
  var loudnessMode = 'off';     // 'off' | 'gentle' | 'aggressive'

  // 10-band ISO frequencies + frequency-dependent Q values
  var FREQS = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  var Q_VALUES = [0.7, 0.7, 1.0, 1.0, 1.2, 1.2, 1.4, 1.4, 1.4, 0.7];
  var BAND_KEYS = ['hz31', 'hz63', 'hz125', 'hz250', 'hz500', 'hz1000', 'hz2000', 'hz4000', 'hz8000', 'hz16000'];

  // ── Build the audio processing chain on a video element ────────────────
  function attachToVideo(video) {
    if (connectedVideo === video && ctx) {
      console.log('[Luna Audio v2] Already attached to this video');
      return true;
    }

    if (video.__lunaSourceAttached) {
      console.log('[Luna Audio v2] Video already has source attached');
      return true;
    }

    try {
      if (!ctx) {
        ctx = new AudioContext();
      }

      source = ctx.createMediaElementSource(video);
      video.__lunaSourceAttached = true;

      // ── Preamp ───────────────────────────────────────────────────────
      preampGain = ctx.createGain();
      preampGain.gain.value = 1.0; // 0 dB default
      source.connect(preampGain);

      // ── 10-band Parametric EQ ────────────────────────────────────────
      var prev = preampGain;
      filters = [];
      for (var i = 0; i < FREQS.length; i++) {
        var f = ctx.createBiquadFilter();
        f.type = 'peaking';
        f.frequency.value = FREQS[i];
        f.Q.value = Q_VALUES[i];
        f.gain.value = 0;
        filters.push(f);
        prev.connect(f);
        prev = f;
      }

      // ── EQ Auto-Gain Compensation ──────────────────────────────────
      // Automatically reduces gain after EQ to prevent clipping.
      // Calculates reduction based on peak EQ boost.
      eqAutoGain = ctx.createGain();
      eqAutoGain.gain.value = 1.0;
      prev.connect(eqAutoGain);
      prev = eqAutoGain;

      // ── Soft Clipper (WaveShaperNode) — transparent clipping protection ──
      // Uses a gentle cubic soft-knee curve that stays linear up to ~0.8
      // and only rounds off near ±1.0.  Much more transparent than tanh.
      softClipper = ctx.createWaveShaper();
      var curveSize = 65536;
      var curve = new Float32Array(curveSize);
      for (var ci = 0; ci < curveSize; ci++) {
        var x = (ci * 2) / curveSize - 1;
        var ax = Math.abs(x);
        // Linear below 0.8, cubic knee above — preserves dynamics
        if (ax <= 0.8) {
          curve[ci] = x;
        } else {
          // Smooth compression: y = sign(x) * (0.8 + (1-0.8) * tanh((ax-0.8)/(1-0.8)))
          var excess = (ax - 0.8) / 0.2;
          curve[ci] = (x > 0 ? 1 : -1) * (0.8 + 0.2 * Math.tanh(excess));
        }
      }
      softClipper.curve = curve;
      softClipper.oversample = '4x';
      prev.connect(softClipper);
      prev = softClipper;

      // ── Bass Boost (lowshelf at 100Hz) ──────────────────────────────
      bassBoostFilter = ctx.createBiquadFilter();
      bassBoostFilter.type = 'lowshelf';
      bassBoostFilter.frequency.value = 100;
      bassBoostFilter.gain.value = 0;
      prev.connect(bassBoostFilter);

      // ── Stereo Widening (enhanced mid/side with Haas + crossfeed) ───
      // Splitter: stereo → 2 mono channels
      splitter = ctx.createChannelSplitter(2);
      merger = ctx.createChannelMerger(2);

      // Mid channel (L+R combined)
      // IMPORTANT: When summing L+R into mono, divide by 2 to prevent +6dB gain
      midGain = ctx.createGain();
      midGain.gain.value = 0.5;  // gain compensation: (L+R)/2

      // Side channel processing (L-R difference)
      sideGainL = ctx.createGain();
      sideGainL.gain.value = 0;
      sideGainR = ctx.createGain();
      sideGainR.gain.value = 0;

      // High-pass filter on side channel — keeps bass mono (< 200Hz)
      sideHighPass = ctx.createBiquadFilter();
      sideHighPass.type = 'highpass';
      sideHighPass.frequency.value = 200;
      sideHighPass.Q.value = 0.707;

      // Input gain scaling for side channel — also /2 to match mid level
      var sideInputGain = ctx.createGain();
      sideInputGain.gain.value = 0.5;

      // Connect splitter → mid (both channels sum, /2 compensated)
      splitter.connect(midGain, 0);
      splitter.connect(midGain, 1);

      // Connect splitter → side with inversion for subtraction
      // Side = (L - R) / 2: left positive, right negative
      splitter.connect(sideInputGain, 0);     // left → scale
      rightInvertL = ctx.createGain();
      rightInvertL.gain.value = -1;
      splitter.connect(rightInvertL, 1);       // right inverted
      rightInvertL.connect(sideInputGain);     // → scale

      sideInputGain.connect(sideHighPass);     // → highpass
      sideHighPass.connect(sideGainL);         // → side gain L

      // Side for right channel (inverted)
      sideGainR = ctx.createGain();
      sideGainR.gain.value = 0;

      // Create a second side path for right (negative side)
      var sideInputGain2 = ctx.createGain();
      sideInputGain2.gain.value = 0.5;

      var sideHighPass2 = ctx.createBiquadFilter();
      sideHighPass2.type = 'highpass';
      sideHighPass2.frequency.value = 200;
      sideHighPass2.Q.value = 0.707;

      splitter.connect(sideInputGain2, 0);
      rightInvertR = ctx.createGain();
      rightInvertR.gain.value = -1;
      splitter.connect(rightInvertR, 1);
      rightInvertR.connect(sideInputGain2);
      sideInputGain2.connect(sideHighPass2);
      sideHighPass2.connect(sideGainR);

      // Haas effect — tiny delay on one channel for width perception
      haasDelay = ctx.createDelay(0.01); // max 10ms
      haasDelay.delayTime.value = 0;     // off by default

      // Merge mid + side back to stereo
      // Left output = mid + side
      midGain.connect(merger, 0, 0);
      sideGainL.connect(merger, 0, 0);

      // Right output = mid - side (sideGainR is already negative)
      // Apply Haas delay to right channel for width
      midGain.connect(haasDelay);
      haasDelay.connect(merger, 0, 1);
      sideGainR.connect(merger, 0, 1);

      // Crossfeed — bleed opposite channels through low-pass for headphone comfort
      crossfeedLPF_L = ctx.createBiquadFilter();
      crossfeedLPF_L.type = 'lowpass';
      crossfeedLPF_L.frequency.value = 700;
      crossfeedLPF_L.Q.value = 0.707;

      crossfeedLPF_R = ctx.createBiquadFilter();
      crossfeedLPF_R.type = 'lowpass';
      crossfeedLPF_R.frequency.value = 700;
      crossfeedLPF_R.Q.value = 0.707;

      crossfeedLtoR = ctx.createGain();
      crossfeedLtoR.gain.value = 0; // off by default
      crossfeedRtoL = ctx.createGain();
      crossfeedRtoL.gain.value = 0;

      // L → lowpass → attenuate → merge to R
      // We tap from the merger output, so crossfeed is post-widening
      // Actually, for cleaner implementation, tap from splitter directly
      splitter.connect(crossfeedLPF_L, 0);
      crossfeedLPF_L.connect(crossfeedLtoR);
      crossfeedLtoR.connect(merger, 0, 1); // left bleeds into right

      splitter.connect(crossfeedLPF_R, 1);
      crossfeedLPF_R.connect(crossfeedRtoL);
      crossfeedRtoL.connect(merger, 0, 0); // right bleeds into left

      // ── Crossfade Gain ──────────────────────────────────────────────
      crossfadeGain = ctx.createGain();
      crossfadeGain.gain.value = 1.0;

      // ── Loudness Normalization (DynamicsCompressor) ─────────────────
      compressor = ctx.createDynamicsCompressor();
      // Will be configured by setLoudnessNorm()
      compressor.threshold.value = -18;
      compressor.knee.value = 20;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.3;

      makeupGain = ctx.createGain();
      makeupGain.gain.value = 1.0;

      compressorBypass = ctx.createGain();
      compressorBypass.gain.value = 1;

      // Default routing: build chain
      rebuildChain();

      // ── Crossfade: monitor track end ────────────────────────────────
      video.addEventListener('timeupdate', handleCrossfadeTimeUpdate);
      video.addEventListener('play', function() {
        // Fade in on new track
        if (crossfadeActive && crossfadeGain) {
          crossfadeGain.gain.cancelScheduledValues(ctx.currentTime);
          crossfadeGain.gain.setValueAtTime(0.01, ctx.currentTime);
          crossfadeGain.gain.exponentialRampToValueAtTime(1.0, ctx.currentTime + 1.0);
          crossfadeActive = false;
        }
        // Resume AudioContext on play
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().then(function() {
            console.log('[Luna Audio v2] AudioContext resumed');
          });
        }
      });

      if (!video.paused && ctx.state === 'suspended') {
        ctx.resume();
      }

      connectedVideo = video;
      console.log('[Luna Audio v2] Attached — full pipeline ready');
      return true;
    } catch(e) {
      console.error('[Luna Audio v2] Init error:', e);
      return false;
    }
  }

  // ── Crossfade timeupdate handler ──────────────────────────────────────
  function handleCrossfadeTimeUpdate() {
    if (!crossfadeEnabled || !crossfadeGain || !ctx || !connectedVideo) return;
    var video = connectedVideo;
    if (!video.duration || !isFinite(video.duration)) return;

    var remaining = video.duration - video.currentTime;
    if (remaining <= crossfadeDuration && remaining > 0 && !crossfadeActive) {
      crossfadeActive = true;
      crossfadeGain.gain.cancelScheduledValues(ctx.currentTime);
      crossfadeGain.gain.setValueAtTime(crossfadeGain.gain.value, ctx.currentTime);
      crossfadeGain.gain.linearRampToValueAtTime(0.01, ctx.currentTime + remaining);
      console.log('[Luna Audio v2] Crossfade out started, ' + remaining.toFixed(1) + 's remaining');
    }
  }

  // ── Rebuild signal chain from bassBoost → destination ─────────────────
  // Mutes output briefly during reconnect to avoid audible pops
  function rebuildChain() {
    if (!ctx || !bassBoostFilter) return;

    // Brief mute during reconnect (5ms fade out, reconnect, 5ms fade in)
    if (crossfadeGain) {
      var now = ctx.currentTime;
      crossfadeGain.gain.cancelScheduledValues(now);
      crossfadeGain.gain.setValueAtTime(crossfadeGain.gain.value, now);
      crossfadeGain.gain.linearRampToValueAtTime(0.001, now + 0.005);
    }

    // Disconnect everything after bassBoostFilter
    try { bassBoostFilter.disconnect(); } catch(e) {}
    try { merger.disconnect(); } catch(e) {}
    try { crossfadeGain.disconnect(); } catch(e) {}
    try { compressor.disconnect(); } catch(e) {}
    try { makeupGain.disconnect(); } catch(e) {}
    try { compressorBypass.disconnect(); } catch(e) {}

    var chainEnd;

    if (wideningEnabled) {
      bassBoostFilter.connect(splitter);
      chainEnd = merger;
    } else {
      chainEnd = bassBoostFilter;
    }

    // → Crossfade gain
    chainEnd.connect(crossfadeGain);
    chainEnd = crossfadeGain;

    // → Loudness normalization or bypass
    if (loudnessMode !== 'off') {
      chainEnd.connect(compressor);
      compressor.connect(makeupGain);
      makeupGain.connect(ctx.destination);
    } else {
      chainEnd.connect(compressorBypass);
      compressorBypass.connect(ctx.destination);
    }

    // Fade back in after reconnect
    if (crossfadeGain) {
      var fadeIn = ctx.currentTime + 0.008; // small delay for connections to settle
      crossfadeGain.gain.setValueAtTime(0.001, fadeIn);
      crossfadeGain.gain.linearRampToValueAtTime(1.0, fadeIn + 0.005);
    }
  }

  // ── Smooth parameter change helper (prevents clicks/pops) ─────────────
  // Ramps a param to target over ~20ms — inaudible transition time
  function smoothParam(param, target) {
    var now = ctx ? ctx.currentTime : 0;
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
    param.linearRampToValueAtTime(target, now + 0.02);
  }

  // ── Auto-gain compensation for EQ ────────────────────────────────────
  // When EQ bands boost the signal, we reduce the post-EQ gain to keep
  // the overall level roughly the same.  Uses the peak boost among all
  // active bands (worst-case scenario) with a conservative factor so
  // the EQ still *feels* like it does something, just without clipping.
  function updateEQAutoGain() {
    if (!eqAutoGain || !ctx) return;
    if (!eqEnabled) {
      smoothParam(eqAutoGain.gain, 1.0);
      return;
    }
    // Find peak positive gain among all EQ bands
    var peakDb = 0;
    for (var i = 0; i < filters.length; i++) {
      var g = filters[i].gain.value;
      if (g > peakDb) peakDb = g;
    }
    // Also consider bass boost contribution
    if (bassBoostFilter) {
      var bbGain = bassBoostFilter.gain.value;
      if (bbGain > peakDb) peakDb = bbGain;
    }
    // Compensate: reduce by ~70% of peak boost
    // e.g. peak +12dB → reduce by ~8.4dB → net +3.6dB
    // e.g. peak +6dB  → reduce by ~4.2dB → net +1.8dB
    // This keeps the EQ audible while preventing clipping
    var compensationDb = peakDb * 0.7;
    var linear = compensationDb > 0 ? Math.pow(10, -compensationDb / 20) : 1.0;
    smoothParam(eqAutoGain.gain, linear);
  }

  // ── Update stereo widening gains ──────────────────────────────────────
  function updateWideningGains() {
    if (!midGain || !sideGainL || !sideGainR) return;
    // Non-linear curve: subtle at low amounts, more dramatic at high
    // Note: midGain base is 0.5 (gain compensation for L+R sum)
    var amount = wideningAmount;
    // At amount=0: mid=0.5 (unity), side=0 (no widening)
    // At amount=1: mid=0.35, side=0.35 (max widening, total gain preserved)
    var midLevel = 0.5 * (1.0 - amount * 0.3);       // 0.5 → 0.35
    var sideLevel = amount * 0.25 + amount * amount * 0.1; // 0.0 → 0.35 (nonlinear)

    smoothParam(midGain.gain, midLevel);
    smoothParam(sideGainL.gain, sideLevel);
    smoothParam(sideGainR.gain, -sideLevel);
  }

  // ── Update crossfeed gains ────────────────────────────────────────────
  function updateCrossfeedGains() {
    if (!crossfeedLtoR || !crossfeedRtoL) return;
    if (crossfeedEnabled) {
      // -20dB to -14dB range based on amount (0-1)
      // Kept conservative to avoid adding too much gain
      var dbRange = -20 + crossfeedAmount * 6;
      var gain = Math.pow(10, dbRange / 20);
      smoothParam(crossfeedLtoR.gain, gain);
      smoothParam(crossfeedRtoL.gain, gain);
    } else {
      smoothParam(crossfeedLtoR.gain, 0);
      smoothParam(crossfeedRtoL.gain, 0);
    }
  }

  // ── Update Haas delay time ────────────────────────────────────────────
  function updateHaasDelay() {
    if (!haasDelay || !ctx) return;
    var target = haasEnabled ? haasDelayMs / 1000 : 0;
    // DelayNode.delayTime is an AudioParam — use smooth ramp
    smoothParam(haasDelay.delayTime, target);
  }

  // ── Configure compressor for loudness mode ────────────────────────────
  function configureCompressor(mode) {
    if (!compressor || !makeupGain) return;
    if (mode === 'gentle') {
      compressor.threshold.value = -18;
      compressor.knee.value = 20;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.3;
      smoothParam(makeupGain.gain, Math.pow(10, 2 / 20)); // +2 dB (conservative)
    } else if (mode === 'aggressive') {
      compressor.threshold.value = -24;
      compressor.knee.value = 30;
      compressor.ratio.value = 6;   // reduced from 8 — less distortion
      compressor.attack.value = 0.005;
      compressor.release.value = 0.25;
      smoothParam(makeupGain.gain, Math.pow(10, 4 / 20)); // +4 dB (reduced from +6)
    }
  }

  // ── Re-attach audio chain to a new video element ──────────────────────
  // When YTM swaps the <video> element (e.g. on track change), we must
  // tear down the old chain and rebuild with a fresh MediaElementSource.
  function reattachToNewVideo(newVideo) {
    console.log('[Luna Audio v2] Video element changed — rebuilding audio chain');

    // Disconnect old source if it exists
    if (source) {
      try { source.disconnect(); } catch(e) {}
    }

    // Clear the old flag so we can re-attach
    if (connectedVideo) {
      try { delete connectedVideo.__lunaSourceAttached; } catch(e) {}
    }
    connectedVideo = null;

    // Disconnect all existing nodes from the chain
    try { if (preampGain) preampGain.disconnect(); } catch(e) {}
    for (var i = 0; i < filters.length; i++) {
      try { filters[i].disconnect(); } catch(e) {}
    }
    try { if (eqAutoGain) eqAutoGain.disconnect(); } catch(e) {}
    try { if (softClipper) softClipper.disconnect(); } catch(e) {}
    try { if (bassBoostFilter) bassBoostFilter.disconnect(); } catch(e) {}
    try { if (splitter) splitter.disconnect(); } catch(e) {}
    try { if (merger) merger.disconnect(); } catch(e) {}
    try { if (crossfadeGain) crossfadeGain.disconnect(); } catch(e) {}
    try { if (compressor) compressor.disconnect(); } catch(e) {}
    try { if (makeupGain) makeupGain.disconnect(); } catch(e) {}
    try { if (compressorBypass) compressorBypass.disconnect(); } catch(e) {}

    // Create new source from the new video element
    try {
      source = ctx.createMediaElementSource(newVideo);
      newVideo.__lunaSourceAttached = true;

      // Reconnect: source → preamp → EQ chain → ...
      source.connect(preampGain);
      var prev = preampGain;
      for (var fi = 0; fi < filters.length; fi++) {
        prev.connect(filters[fi]);
        prev = filters[fi];
      }
      prev.connect(eqAutoGain);
      eqAutoGain.connect(softClipper);
      softClipper.connect(bassBoostFilter);

      // Rebuild the rest of the chain (widening, crossfade, loudness)
      connectedVideo = newVideo;
      rebuildChain();

      // Re-attach crossfade listener
      newVideo.addEventListener('timeupdate', handleCrossfadeTimeUpdate);

      // Resume context if needed
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      console.log('[Luna Audio v2] Re-attached to new video element successfully');
    } catch(e) {
      console.error('[Luna Audio v2] Re-attach failed:', e);
    }
  }

  // ── MutationObserver + periodic check: detect video element ───────────
  function watchForVideo() {
    var video = document.querySelector('video');
    if (video) {
      attachToVideo(video);
    } else {
      var observer = new MutationObserver(function(mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var nodes = mutations[i].addedNodes;
          for (var j = 0; j < nodes.length; j++) {
            var node = nodes[j];
            if (node.nodeName === 'VIDEO') {
              attachToVideo(node);
              observer.disconnect();
              return;
            }
            if (node.querySelector) {
              var v = node.querySelector('video');
              if (v) {
                attachToVideo(v);
                observer.disconnect();
                return;
              }
            }
          }
        }
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true
      });

      // Safety timeout
      setTimeout(function() {
        observer.disconnect();
        var v = document.querySelector('video');
        if (v) attachToVideo(v);
      }, 15000);
    }

    // Continuous monitoring: check every 2s if YTM swapped the video element.
    // This catches cases where YTM destroys and recreates <video> on track change.
    setInterval(function() {
      var currentVideo = document.querySelector('video');
      if (!currentVideo || !connectedVideo) return;
      if (currentVideo !== connectedVideo) {
        reattachToNewVideo(currentVideo);
      }
    }, 2000);
  }

  // Start watching immediately
  watchForVideo();

  // ── Public API ─────────────────────────────────────────────────────────
  window.__lunaEQ = {
    init: function() {
      var video = document.querySelector('video');
      return video ? attachToVideo(video) : false;
    },

    // ── Preamp ─────────────────────────────────────────────────────────
    setPreamp: function(gainDb) {
      if (!preampGain || !ctx) return;
      // Convert dB to linear: 10^(dB/20)
      var linear = Math.pow(10, Math.max(-12, Math.min(6, gainDb)) / 20);
      smoothParam(preampGain.gain, linear);
    },

    // ── EQ ──────────────────────────────────────────────────────────────
    setBands: function(bands) {
      if (!ctx || filters.length === 0) return;
      for (var i = 0; i < BAND_KEYS.length; i++) {
        var gain = bands[BAND_KEYS[i]];
        if (typeof gain === 'number') {
          // Smooth ramp each band — prevents clicks when adjusting EQ
          smoothParam(filters[i].gain, eqEnabled ? gain : 0);
        }
      }
      window.__lunaEQ._storedBands = bands;
      updateEQAutoGain();
    },

    getBands: function() {
      var result = {};
      for (var i = 0; i < BAND_KEYS.length; i++) {
        result[BAND_KEYS[i]] = filters[i] ? filters[i].gain.value : 0;
      }
      return result;
    },

    setEnabled: function(enabled) {
      eqEnabled = enabled;
      if (!ctx || filters.length === 0) return;
      if (enabled && window.__lunaEQ._storedBands) {
        window.__lunaEQ.setBands(window.__lunaEQ._storedBands);
      } else if (!enabled) {
        for (var i = 0; i < filters.length; i++) {
          smoothParam(filters[i].gain, 0);
        }
      }
      updateEQAutoGain();
    },

    // ── Bass Boost ─────────────────────────────────────────────────────
    setBassBoost: function(enabled, gain) {
      if (!bassBoostFilter || !ctx) return;
      smoothParam(bassBoostFilter.gain, enabled ? (gain || 6) : 0);
      updateEQAutoGain();
    },

    // ── Loudness Normalization ─────────────────────────────────────────
    setLoudnessNorm: function(mode) {
      if (!ctx || !compressor) return;
      var oldMode = loudnessMode;
      loudnessMode = mode || 'off';
      if (loudnessMode !== 'off') {
        configureCompressor(loudnessMode);
      }
      if ((oldMode === 'off') !== (loudnessMode === 'off')) {
        rebuildChain();
      } else if (oldMode !== loudnessMode && loudnessMode !== 'off') {
        configureCompressor(loudnessMode);
      }
      console.log('[Luna Audio v2] Loudness normalization:', loudnessMode);
    },

    // ── Stereo Widening ────────────────────────────────────────────────
    setStereoWidening: function(enabled, amount) {
      if (!ctx || !splitter) return;
      var wasEnabled = wideningEnabled;
      wideningEnabled = enabled;
      if (typeof amount === 'number') {
        wideningAmount = Math.max(0, Math.min(1, amount / 100));
      }
      updateWideningGains();
      if (wasEnabled !== enabled) rebuildChain();
      console.log('[Luna Audio v2] Stereo widening', enabled ? 'ON (' + Math.round(wideningAmount * 100) + '%)' : 'OFF');
    },

    // ── Crossfeed ──────────────────────────────────────────────────────
    setCrossfeed: function(enabled, amount) {
      crossfeedEnabled = enabled;
      if (typeof amount === 'number') {
        crossfeedAmount = Math.max(0, Math.min(1, amount / 100));
      }
      updateCrossfeedGains();
      console.log('[Luna Audio v2] Crossfeed', enabled ? 'ON (' + Math.round(crossfeedAmount * 100) + '%)' : 'OFF');
    },

    // ── Haas Effect ────────────────────────────────────────────────────
    setHaasEffect: function(enabled, delayMs) {
      haasEnabled = enabled;
      if (typeof delayMs === 'number') {
        haasDelayMs = Math.max(0.1, Math.min(0.7, delayMs));
      }
      updateHaasDelay();
      console.log('[Luna Audio v2] Haas effect', enabled ? 'ON (' + haasDelayMs + 'ms)' : 'OFF');
    },

    // ── Crossfade ──────────────────────────────────────────────────────
    setCrossfade: function(enabled, duration) {
      crossfadeEnabled = enabled;
      if (typeof duration === 'number') {
        crossfadeDuration = Math.max(1, Math.min(12, duration));
      }
      console.log('[Luna Audio v2] Crossfade', enabled ? 'ON (' + crossfadeDuration + 's)' : 'OFF');
    },

    // ── State ──────────────────────────────────────────────────────────
    getState: function() {
      return {
        initialized: !!ctx,
        eqEnabled: eqEnabled,
        bands: window.__lunaEQ.getBands(),
        preampGain: preampGain ? (20 * Math.log10(Math.max(0.001, preampGain.gain.value))) : 0,
        bassBoostGain: bassBoostFilter ? bassBoostFilter.gain.value : 0,
        loudnessMode: loudnessMode,
        stereoWideningEnabled: wideningEnabled,
        stereoWideningAmount: Math.round(wideningAmount * 100),
        crossfeedEnabled: crossfeedEnabled,
        crossfeedAmount: Math.round(crossfeedAmount * 100),
        haasEffectEnabled: haasEnabled,
        haasDelayMs: haasDelayMs,
        crossfadeEnabled: crossfadeEnabled,
        crossfadeDuration: crossfadeDuration
      };
    },

    // ── Audio Quality Info ─────────────────────────────────────────────
    getAudioInfo: function() {
      return {
        sampleRate: ctx ? ctx.sampleRate : 0,
        channelCount: ctx ? ctx.destination.channelCount : 0,
        state: ctx ? ctx.state : 'closed'
      };
    },

    _storedBands: null
  };

  console.log('[Luna Audio v2] Engine installed (10-band EQ, Haas, crossfeed, crossfade)');
})();
`
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function injectAudioEngine(wc: WebContents): void {
  if (wc.isDestroyed()) return
  const script = getAudioInjectorScript()
  wc.executeJavaScript(script).then(() => {
    console.log('[Luna Audio v2] Engine injected into page context')
  }).catch((err: unknown) => {
    console.error('[Luna Audio v2] Injection failed:', err)
  })
}

export async function applyEQSettings(
  wc: WebContents,
  enabled: boolean,
  bands: EQBands,
  preampGainDb: number,
  bassBoost: boolean,
  bassBoostGain: number,
  loudnessNorm: LoudnessNormMode,
  stereoWidening?: boolean,
  stereoWideningAmount?: number,
  crossfeedEnabled?: boolean,
  crossfeedAmount?: number,
  haasEffectEnabled?: boolean,
  haasDelayMs?: number,
  crossfadeEnabled?: boolean,
  crossfadeDuration?: number,
): Promise<void> {
  if (wc.isDestroyed()) return

  try {
    await wc.executeJavaScript(`
      if (window.__lunaEQ) {
        window.__lunaEQ.setPreamp(${preampGainDb});
        window.__lunaEQ.setEnabled(${enabled});
        ${enabled ? `window.__lunaEQ.setBands(${JSON.stringify(bands)});` : ''}
        window.__lunaEQ.setBassBoost(${bassBoost}, ${bassBoostGain});
        window.__lunaEQ.setLoudnessNorm('${loudnessNorm}');
        window.__lunaEQ.setStereoWidening(${stereoWidening ?? false}, ${stereoWideningAmount ?? 50});
        window.__lunaEQ.setCrossfeed(${crossfeedEnabled ?? false}, ${crossfeedAmount ?? 30});
        window.__lunaEQ.setHaasEffect(${haasEffectEnabled ?? false}, ${haasDelayMs ?? 0.3});
        window.__lunaEQ.setCrossfade(${crossfadeEnabled ?? false}, ${crossfadeDuration ?? 5});
      }
    `)
    console.log('[Luna Audio v2] All settings applied')
  } catch {
    // Not yet injected — will be applied on next injection
  }
}
