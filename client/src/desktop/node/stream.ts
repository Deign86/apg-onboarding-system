// node:stream for the desktop app. The servers write files straight into the response (express.ts), which takes every
// write at once, so nothing here ever has to wait. Readable.fromWeb(...).pipe(res) copies a fetched body across.
export class Writable {}

interface Out {
  write(chunk: Uint8Array): unknown;
  end(): unknown;
  destroy?(error?: unknown): unknown;
}

export class Readable {
  private constructor(private readonly body: ReadableStream<Uint8Array> | null) {}

  static fromWeb(body: ReadableStream<Uint8Array> | null): Readable {
    return new Readable(body);
  }

  pipe<T extends Out>(out: T): T {
    void (async () => {
      const reader = this.body?.getReader();
      if (reader) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          out.write(value);
        }
      }
      out.end();
    })().catch((error) => out.destroy?.(error) ?? out.end());
    return out;
  }
}

export const finished = async () => {};
export const pipeline = async () => {};
export default { Writable, Readable, finished, pipeline };
