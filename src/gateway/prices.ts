// What each paid endpoint costs. The gateway refuses an endpoint it cannot
// price. Prices are estimates for the caps; fal does not return a per-request
// cost in its result, so the estimate is also what the ledger records.

/** What a request to an endpoint will cost: the expected amount and the most it can be. */
export interface Estimate {
  estimated_usd: number;
  max_cost_usd: number;
}

/** What a price needs to know about a request. */
export interface PriceBasis {
  /** Seconds of audio, for per-minute endpoints. */
  audio_sec?: number;
  /** Seconds of video generated, for per-second endpoints. */
  video_sec?: number;
  /** Output resolution, for endpoints priced by it. */
  resolution?: string;
  /** Reference files sent, for endpoints that charge for them. */
  reference_images?: number;
  reference_audios?: number;
}

interface Price {
  /** Human-readable rate, for messages. */
  rate: string;
  estimate(basis: PriceBasis): Estimate;
}

const round = (usd: number) => Math.round(usd * 1e6) / 1e6;

function perAudioMinute(usdPerMinute: number): Price {
  return {
    rate: `$${usdPerMinute}/audio minute`,
    estimate({ audio_sec }) {
      if (audio_sec === undefined || !(audio_sec >= 0)) {
        throw new UnpricedError("a per-minute price needs the audio duration");
      }
      const minutes = audio_sec / 60;
      // Billing granularity is not documented: the ceiling assumes whole minutes, rounded up.
      return { estimated_usd: round(minutes * usdPerMinute), max_cost_usd: round(Math.max(1, Math.ceil(minutes)) * usdPerMinute) };
    },
  };
}

/**
 * Video priced per generated second, by resolution. The provider calls its
 * figures rough, so the ceiling adds a margin. Requests with video inputs are
 * billed differently and must not be priced with this.
 */
function perVideoSecond(usdPerSecond: Record<string, number>, margin = 1.1): Price {
  return {
    rate: Object.entries(usdPerSecond)
      .map(([res, usd]) => `$${usd}/s at ${res}`)
      .join(", "),
    estimate({ video_sec, resolution }) {
      const rate = resolution === undefined ? undefined : usdPerSecond[resolution];
      if (rate === undefined) {
        throw new UnpricedError(`no price for resolution ${JSON.stringify(resolution)}; priced: ${Object.keys(usdPerSecond).join(", ")}`);
      }
      if (video_sec === undefined || !(video_sec > 0)) {
        throw new UnpricedError("a per-second price needs the video duration");
      }
      return { estimated_usd: round(video_sec * rate), max_cost_usd: round(video_sec * rate * margin) };
    },
  };
}

/** A per-second price plus what the endpoint charges for reference files. */
function withReferences(base: Price, note: string, extra: (images: number, audios: number) => Estimate): Price {
  return {
    rate: `${base.rate}, ${note}`,
    estimate(basis) {
      const video = base.estimate(basis);
      const more = extra(basis.reference_images ?? 0, basis.reference_audios ?? 0);
      return {
        estimated_usd: round(video.estimated_usd + more.estimated_usd),
        max_cost_usd: round(video.max_cost_usd + more.max_cost_usd),
      };
    },
  };
}

export const SPEECH_TO_TEXT = "fal-ai/elevenlabs/speech-to-text";
export const SEEDANCE_REFERENCE = "bytedance/seedance-2.5/reference-to-video";
export const SEEDANCE_IMAGE = "bytedance/seedance-2.5/image-to-video";
export const SEEDANCE_FLASH_REFERENCE = "bytedance/seedance-2.5/flash/reference-to-video";
export const WAN_REFERENCE = "alibaba/wan-3.0/reference-to-video";
export const H3_REFERENCE = "minimax/h3/reference-to-video";
export const H3_MAX_REFERENCE = "minimax/h3-max/reference-to-video";
export const H3_MAX_IMAGE = "minimax/h3-max/image-to-video";

// https://fal.ai/models/bytedance/seedance-2.5/reference-to-video/llms.txt and
// .../image-to-video/llms.txt, read 2026-11-21: "For 480p ... roughly $0.2205
// per second of generated video, for 720p roughly $0.4730". Audio is included.
// Only 720p is listed: all video is generated at 720p (design 8).
const SEEDANCE = perVideoSecond({ "720p": 0.473 });

// H3 Max includes 4,096 reference tokens, then charges $0.02 per 1,000. A
// square image is 1,024 tokens. fal's page does not say what other shapes or
// audio cost, so the estimate counts 1,024 for each file and the ceiling
// 2,048. The result reports `reference_tokens`, which settles it.
const h3MaxTokens = (files: number, each: number) => (Math.max(0, files * each - 4096) / 1000) * 0.02;

const PRICES: Record<string, Price> = {
  // https://fal.ai/models/fal-ai/elevenlabs/speech-to-text/llms.txt, read 2026-11-20:
  // "Price: $0.03 per minutes". Another source said $0.008/min; the live page settles it.
  [SPEECH_TO_TEXT]: perAudioMinute(0.03),
  [SEEDANCE_REFERENCE]: SEEDANCE,
  [SEEDANCE_IMAGE]: SEEDANCE,
  // The five below: https://fal.ai/models/<endpoint>/llms.txt, read 2026-12-16.
  // "for 720p ... roughly $0.3024 per second of generated video"; audio is included.
  [SEEDANCE_FLASH_REFERENCE]: perVideoSecond({ "720p": 0.3024 }),
  // "For every second of video you generate ... $0.10 720p".
  [WAN_REFERENCE]: perVideoSecond({ "720p": 0.1 }),
  // "$0.06 per second at 768p ... the first 5 reference images are free and each additional image costs $0.08".
  [H3_REFERENCE]: withReferences(perVideoSecond({ "768P": 0.06 }), "$0.08 per reference image after the fifth", (images) => {
    const usd = Math.max(0, images - 5) * 0.08;
    return { estimated_usd: usd, max_cost_usd: usd };
  }),
  // "$0.08 for 768p", plus reference tokens.
  [H3_MAX_REFERENCE]: withReferences(perVideoSecond({ "768P": 0.08 }), "$0.02 per 1,000 reference tokens after 4,096", (images, audios) => ({
    estimated_usd: h3MaxTokens(images + audios, 1024),
    max_cost_usd: h3MaxTokens(images + audios, 2048),
  })),
  // "$0.08 per second at 768p"; this page charges nothing for the images.
  [H3_MAX_IMAGE]: perVideoSecond({ "768P": 0.08 }),
};

export class UnpricedError extends Error {}

/** The estimate for a request to `endpoint`. Throws UnpricedError for an endpoint not in the table. */
export function estimate(endpoint: string, basis: PriceBasis): Estimate {
  const price = PRICES[endpoint];
  if (!price) {
    throw new UnpricedError(`the gateway has no price for endpoint ${endpoint}, so it will not call it`);
  }
  return price.estimate(basis);
}

export function rateOf(endpoint: string): string | undefined {
  return PRICES[endpoint]?.rate;
}
