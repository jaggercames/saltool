import type { HistoryEntry } from '../domain/history.js';

/**
 * The route an instance actually took, like a browser's "back" history.
 * Replays the history entries in order:
 * - 'start' begins the trail on the initial step;
 * - 'approve' adds the step it arrived at;
 * - 'return' with mode 'follow_flow' cuts the trail back to the step returned to;
 * - 'return' with mode 'back_to_sender' keeps the trail: it is only a detour;
 * - 'resubmit' ends the detour on the last step of the trail, so nothing changes;
 * - every other action leaves the trail as it is.
 * Outside a detour, the last step of the trail is the current step.
 */
export function routeTrail(history: readonly HistoryEntry[]): string[] {
  let trail: string[] = [];

  for (const entry of history) {
    if (entry.action === 'start') {
      trail = [entry.toStepId];
    } else if (entry.action === 'approve') {
      trail = [...trail, entry.toStepId];
    } else if (entry.action === 'return' && entry.metadata['mode'] !== 'back_to_sender') {
      // Keep everything up to and including the step returned to.
      const position = trail.indexOf(entry.toStepId);
      trail = trail.slice(0, position + 1);
    }
  }

  return trail;
}
