// Runs on the audio thread, so busy moments in the app never drop sound. Sends 100 ms blocks.
class PcmTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(1600);
    this.used = 0;
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    for (let i = 0; i < input.length; ) {
      const n = Math.min(input.length - i, this.block.length - this.used);
      this.block.set(input.subarray(i, i + n), this.used);
      this.used += n;
      i += n;
      if (this.used === this.block.length) {
        this.port.postMessage(this.block.slice());
        this.used = 0;
      }
    }
    return true;
  }
}
registerProcessor('osmium-pcm-tap', PcmTap);
