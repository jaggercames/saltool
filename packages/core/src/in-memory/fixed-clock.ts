import type { Clock } from '../ports/clock.js';

/** A clock that only moves when told to. For tests. */
export class FixedClock implements Clock {
  // A number, because a Date could be mutated from outside.
  private time: number;

  constructor(date: Date) {
    this.time = date.getTime();
  }

  now(): Date {
    return new Date(this.time);
  }

  /** Lets a test simulate time passing between two actions. */
  setTo(date: Date): void {
    this.time = date.getTime();
  }
}
