/// <reference lib="webworker" />
import { computeStrata, transferables, type StrataComputeRequest } from './strataCompute';

const ctx = self as unknown as DedicatedWorkerGlobalScope;

// The last layout this worker made: a request sent before that result reached the page can reuse it.
let lastLayout: StrataComputeRequest['previous'] = null;

ctx.onmessage = (e: MessageEvent<StrataComputeRequest>) => {
  try {
    const req = e.data;
    if (
      !req.frozen &&
      lastLayout &&
      (!req.previous || req.previous.signature !== lastLayout.signature)
    ) {
      req.previous = {
        ...lastLayout,
        positions: { ...(req.previous?.positions ?? {}), ...lastLayout.positions },
      };
    }
    const result = computeStrata(req, (p) => ctx.postMessage({ type: 'progress', ...p }));
    if (result.layout) lastLayout = result.layout;
    ctx.postMessage({ type: 'done', result }, transferables(result));
  } catch (err) {
    ctx.postMessage({
      type: 'error',
      id: e.data.id,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
