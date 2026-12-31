import { compare } from "./codecs.js";
import { decodeInput } from "./input.js";

self.onmessage = async ({ data }) => {
  try {
    if (data.input) {
      const decoded = await decodeInput(data.wasm, data.input);
      self.postMessage(
        decoded,
        decoded.pcm.map((c) => c.buffer),
      );
      return;
    }
    const result = await compare(data.pcm, data.id, data.wasm, data.includeOpus);
    self.postMessage(result, [
      result.velvet.buffer,
      result.lame.buffer,
      ...(result.opus?.pcm ?? []).map((c) => c.buffer),
    ]);
  } catch (error) {
    self.postMessage({ error: error.message || "Audio processing failed." });
  }
};
