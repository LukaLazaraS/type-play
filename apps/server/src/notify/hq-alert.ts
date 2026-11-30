// Tells HQ (Luka's Telegram) about a problem only the business can fix, such as the Anthropic account running out of
// money (src/runs/spend-guard.ts). On the live server HQ_ALERT_URL is the hq-heartbeat container's internal alert path
// (deploy/api/hq-heartbeat/heartbeat.mjs, `POST /internal/api-alert`, reachable only on the compose network: Caddy sends
// nothing but /hq-heartbeat/* there), which forwards the text to Telegram. Unset (this PC): the API's log only.
// Never throws and never waits long: a failed alert is logged, the build path goes on.
import { Injectable, Logger } from "@nestjs/common";
import { config } from "../env.js";

@Injectable()
export class HqAlert {
  private readonly log = new Logger("hq-alert");

  /** One plain text to HQ. Resolves to whether it was delivered (false when there is no HQ_ALERT_URL). */
  async send(text: string): Promise<boolean> {
    this.log.warn(`HQ alert: ${text}`);
    const url = config.spend.hqAlertUrl;
    if (!url) return false;
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "text/plain; charset=utf-8" }, body: text.slice(0, 4000), signal: AbortSignal.timeout(10_000) });
      if (!r.ok) this.log.error(`HQ alert not delivered: HTTP ${r.status}`);
      return r.ok;
    } catch (e) {
      this.log.error(`HQ alert not delivered: ${(e as Error).name}`);
      return false;
    }
  }
}
