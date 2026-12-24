import type { HistoryEntry } from '../domain/history.js';

/**
 * The steps the instance actually passed, rebuilt from its history:
 * - 'start' begins the trail; 'approve' adds a step;
 * - 'return' with 'follow_flow' cuts the trail back to the target;
 * - other actions, including a 'back_to_sender' return, change nothing.
 */
export function routeTrail(history: readonly HistoryEntry[]): string[] {
  let trail: string[] = [];

  for (const entry of history) {
    if (entry.action === 'start') {
      trail = [entry.toStepId];
    } else if (entry.action === 'approve') {
      trail = [...trail, entry.toStepId];
    } else if (entry.action === 'return' && entry.metadata['mode'] !== 'back_to_sender') {
      const position = trail.indexOf(entry.toStepId);
      trail = trail.slice(0, position + 1);
    }
  }

  return trail;
}
