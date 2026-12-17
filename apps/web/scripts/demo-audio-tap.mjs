// The demo clip's sound take (v2, 2026-12-17, docs/launch/demo/NOTES.md "How the sound was taken"): the game's own audio,
// recorded in the same take as its frames. A script added before the page loads wraps AudioNode.connect, so whatever
// the engine connects to an AudioContext's speakers (Godot's sample bus and its audio worklet) also feeds a tap: an
// AudioWorklet that posts every 128-sample block, with the context's frame number, to the page. The page keeps pairs of
// (context time, wall clock) so each sample has a wall time on the screencast's own clock (CDP frame timestamps are
// seconds since the epoch). The browser is muted (--mute-audio): nothing plays on the PC's speakers, the graph still runs.
//   import { AUDIO_ARGS, addAudioTap, saveAudio } from "./demo-audio-tap.mjs";
import { writeFileSync } from "node:fs";

/** Launch flags: sound starts without a gesture (headless has none before the first tap) and stays off the speakers. */
export const AUDIO_ARGS = ["--autoplay-policy=no-user-gesture-required", "--mute-audio"];

function tapInPage() {
  // Blocks are sent 64 at a time (8192 samples, ~0.17 s): one message per 128 samples slowed the page's frames.
  const TAP = `const N = 8192;
  class Tap extends AudioWorkletProcessor {
    constructor() { super(); this.fresh(); }
    fresh() { this.l = new Float32Array(N); this.r = new Float32Array(N); this.n = 0; this.f = 0; }
    flush() {
      if (this.n) this.port.postMessage({ f: this.f, l: this.l.subarray(0, this.n), r: this.r.subarray(0, this.n) }, [this.l.buffer, this.r.buffer]);
      this.fresh();
    }
    process(inputs) {
      const ch = inputs[0];
      if (!ch || !ch.length) { this.flush(); return true; }
      if (this.n && this.f + this.n !== currentFrame) this.flush();
      if (!this.n) this.f = currentFrame;
      this.l.set(ch[0], this.n);
      this.r.set(ch[1] || ch[0], this.n);
      this.n += ch[0].length;
      if (this.n + 128 > N) this.flush();
      return true;
    }
  }
  registerProcessor("demo-tap", Tap);`;
  const store = (window.__demoAudio = { blocks: [], clock: [], rate: 0, errors: [] });
  const taps = new WeakMap();
  const real = AudioNode.prototype.connect;
  function tapFor(ctx) {
    let t = taps.get(ctx);
    if (t) return t;
    const bus = ctx.createGain();
    t = { bus };
    taps.set(ctx, t);
    store.rate = ctx.sampleRate;
    const url = URL.createObjectURL(new Blob([TAP], { type: "application/javascript" }));
    ctx.audioWorklet
      .addModule(url)
      .then(() => {
        const node = new AudioWorkletNode(ctx, "demo-tap", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
        node.port.onmessage = (e) => store.blocks.push(e.data);
        const mute = ctx.createGain();
        mute.gain.value = 0; // pulled by the speakers so it runs, adds nothing to them
        real.call(bus, node);
        real.call(node, mute);
        real.call(mute, ctx.destination);
      })
      .catch((e) => store.errors.push(String(e)));
    const stamp = () => {
      if (ctx.state === "closed") return;
      store.clock.push([ctx.currentTime, performance.timeOrigin + performance.now()]);
      setTimeout(stamp, 250);
    };
    stamp();
    return t;
  }
  AudioNode.prototype.connect = function (dest, ...rest) {
    const out = real.call(this, dest, ...rest);
    if (dest instanceof AudioDestinationNode && this.context === dest.context) {
      try {
        real.call(this, tapFor(this.context).bus, ...rest);
      } catch (e) {
        store.errors.push(String(e));
      }
    }
    return out;
  };
}

/** Adds the tap to every page of the context (before any of its scripts run). */
export async function addAudioTap(ctx) {
  await ctx.addInitScript(tapInPage);
}

/**
 * Writes the page's tapped sound as a 16-bit stereo WAV at the context's rate, gaps as silence, and `<wav>.json` with the
 * wall time (epoch s) of its first sample, fitted over the page's clock pairs. Returns that info.
 */
export async function saveAudio(page, wavPath) {
  const meta = await page.evaluate(() => {
    const a = window.__demoAudio;
    return a ? { n: a.blocks.length, rate: a.rate, clock: a.clock, errors: a.errors, first: a.blocks[0]?.f ?? 0, last: (a.blocks.at(-1)?.f ?? 0) + (a.blocks.at(-1)?.l.length ?? 0) } : null;
  });
  if (!meta || !meta.n) throw new Error(`no sound was tapped: ${JSON.stringify(meta)}`);
  const total = meta.last - meta.first;
  const pcm = new Int16Array(total * 2);
  const CH = 40; // messages per pull
  for (let i = 0; i < meta.n; i += CH) {
    const part = await page.evaluate(([i, j]) => {
      const out = [];
      for (const b of window.__demoAudio.blocks.slice(i, j)) {
        const s = new Int16Array(b.l.length * 2);
        for (let k = 0; k < b.l.length; k++) {
          s[2 * k] = Math.max(-32768, Math.min(32767, Math.round(b.l[k] * 32767)));
          s[2 * k + 1] = Math.max(-32768, Math.min(32767, Math.round(b.r[k] * 32767)));
        }
        let bin = "";
        const u8 = new Uint8Array(s.buffer);
        for (let k = 0; k < u8.length; k += 0x8000) bin += String.fromCharCode(...u8.subarray(k, k + 0x8000));
        out.push([b.f, btoa(bin)]);
      }
      return out;
    }, [i, Math.min(i + CH, meta.n)]);
    for (const [f, b64] of part) pcm.set(new Int16Array(Uint8Array.from(Buffer.from(b64, "base64")).buffer), (f - meta.first) * 2);
  }
  // Wall time of context time t: a least-squares line through the (context, wall) pairs once the clock runs (the first
  // two pairs are left out: the context's start is ~35 ms off the steady clock).
  const pts = meta.clock.filter(([c]) => c > 0).slice(2);
  const mx = pts.reduce((a, [c]) => a + c, 0) / pts.length;
  const my = pts.reduce((a, [, w]) => a + w, 0) / pts.length;
  const slope = pts.reduce((a, [c, w]) => a + (c - mx) * (w - my), 0) / pts.reduce((a, [c]) => a + (c - mx) ** 2, 0);
  const wallMs = (c) => my + slope * (c - mx);
  const resid = Math.max(...pts.map(([c, w]) => Math.abs(w - wallMs(c))));
  const startEpoch = wallMs(meta.first / meta.rate) / 1000;
  const head = Buffer.alloc(44);
  const bytes = pcm.length * 2;
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + bytes, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(2, 22);
  head.writeUInt32LE(meta.rate, 24);
  head.writeUInt32LE(meta.rate * 4, 28);
  head.writeUInt16LE(4, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(bytes, 40);
  writeFileSync(wavPath, Buffer.concat([head, Buffer.from(pcm.buffer)]));
  const info = { rate: meta.rate, startEpoch, seconds: total / meta.rate, clockSlope: slope, clockResidualMs: resid, errors: meta.errors, firstFrame: meta.first, clock: pts };
  writeFileSync(`${wavPath}.json`, JSON.stringify(info, null, 1));
  return info;
}
