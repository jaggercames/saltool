/** Tells the current time. Injected so tests can control it. */
export interface Clock {
  now(): Date;
}
