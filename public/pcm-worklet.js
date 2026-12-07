/* 把麦克风的 128 帧小块原样送到主线程。这里不做重采样和 VAD，
   那些放在主线程做，Worklet 只负责不丢帧。 */
class PcmProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input[0] && input[0].length) {
      this.port.postMessage(input[0].slice(0));
    }
    return true;
  }
}

registerProcessor('pcm-processor', PcmProcessor);
