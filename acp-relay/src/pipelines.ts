import type { InfoEvent, OpenRequest, StatusEvent } from "agent-controller-core";
import { join } from "node:path";
import type { Config } from "./config.ts";
import { FileExporter } from "./exporters/file.ts";
import { HttpExporter } from "./exporters/http.ts";
import { ResendExporter } from "./exporters/resend.ts";
import type { ReportError } from "./pipeline/interfaces.ts";
import { createPipeline, type Pipeline } from "./pipeline/pipeline.ts";
import { StatusProcessor } from "./processors/status.ts";
import { SummaryProcessor } from "./processors/summary.ts";
import { AirSource, startedByAir } from "./sources/air.ts";
import { receiveOpenRequests } from "./sources/open-requests.ts";

/** 使うpipelineの一覧。processorやexporterを増やしたら、ここで組み合わせる */
export function createPipelines(config: Config, agentName: string, complain: (text: string) => void): Pipeline[] {
  // 同じ失敗が続いても、pipelineごとに1度だけ知らせる
  const reporter = (name: string): ReportError => {
    let reported = false;
    return (e) => {
      if (!reported) complain(`${name} の出力に失敗しました。中継は続けます: ${e.message}`);
      reported = true;
    };
  };

  const { logDir, logs, statusHub, airInfo } = config;
  const pipelines: Pipeline[] = [];
  if (logs.messages !== "off") {
    const report = reporter("messages");
    pipelines.push(
      createPipeline(new SummaryProcessor(logs.messages), new FileExporter(logDir, agentName, report), report),
    );
  }
  if (logs.status) {
    const report = reporter("status");
    pipelines.push(
      createPipeline(new StatusProcessor(agentName), new FileExporter(join(logDir, "status"), agentName, report), report),
    );
  }
  if (statusHub) {
    const report = reporter("statusHub");
    const exporter = new ResendExporter(new HttpExporter(statusHub, report));
    pipelines.push(createPipeline(new StatusProcessor(agentName), exporter, report));
  }
  if (statusHub && airInfo && startedByAir()) {
    const report = reporter("airInfo");
    const url = new URL("info", statusHub).href; // …/status の隣の …/info
    const exporters = {
      info: new ResendExporter<InfoEvent>(new HttpExporter(url, report)),
      status: new ResendExporter<StatusEvent>(new HttpExporter(statusHub, report)),
    };
    const air = new AirSource(agentName, exporters, report);
    pipelines.push(air);

    const stop = new AbortController();
    const onRequest = (r: OpenRequest) => void (r.agent === agentName && air.open(r.sessionId));
    void receiveOpenRequests(`${statusHub}/stream`, onRequest, stop.signal);
    pipelines.push({ accept() {}, close: async () => stop.abort() });
  }
  return pipelines;
}
