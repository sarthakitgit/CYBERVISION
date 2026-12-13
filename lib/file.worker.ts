import { fingerprint } from "./fingerprint";
self.onmessage = async (event: MessageEvent<File>) => {
  try {
    const rows = await fingerprint(event.data, (progress) =>
      self.postMessage({ progress }),
    );
    self.postMessage({ rows });
  } catch {
    self.postMessage({
      error: "Could not read that file. Choose a readable local file.",
    });
  }
};
