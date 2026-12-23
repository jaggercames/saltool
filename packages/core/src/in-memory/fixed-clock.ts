import type { Clock } from '../ports/clock.js';

/** A clock that only moves when a test tells it to. For tests and examples. */
export class FixedClock implements Clock {
  // Stored as a number: a Date object could be changed from outside.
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
