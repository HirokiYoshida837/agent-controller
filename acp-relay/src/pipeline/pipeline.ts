import type { AcpRecord, Exporter, Processor, ReportError } from "./interfaces.ts";

const CLOSE_TIMEOUT_MS = 2000;

/** 中継側から見たpipeline。どちらのメソッドも失敗しない */
export interface Pipeline {
  accept(record: AcpRecord): void;
  close(): Promise<void>;
}

/** processorとexporterをつなぐ。中で起きた失敗は report に渡し、中継や他のpipelineには広げない */
export function createPipeline<T>(processor: Processor<T>, exporter: Exporter<T>, report: ReportError): Pipeline {
  return {
    accept(record) {
      try {
        for (const value of processor.process(record)) exporter.export(value);
      } catch (e) {
        report(e as Error);
      }
    },
    async close() {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("終了処理が時間内に終わりませんでした")), CLOSE_TIMEOUT_MS);
      });
      try {
        await Promise.race([exporter.close(), timeout]);
      } catch (e) {
        report(e as Error);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
