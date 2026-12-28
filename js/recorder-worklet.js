// Copies the microphone in blocks, each stamped with the exact frame it began on.
class Rec extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(2048); this.n = 0; this.at = 0; this.on = true; this.port.onmessage = () => { this.flush(); this.on = false; }; }
  flush() { if (this.n) this.port.postMessage({ at: this.at, d: this.b.slice(0, this.n) }); this.n = 0; }
  process(inputs) {
    const x = inputs[0][0];
    if (x) {
      if (!this.n) this.at = currentFrame;
      this.b.set(x, this.n); this.n += x.length;
      if (this.n >= 2048) this.flush();
    }
    return this.on;
  }
}
registerProcessor('rec', Rec);
