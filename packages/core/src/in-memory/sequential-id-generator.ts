import type { IdGenerator } from '../ports/id-generator.js';

/** Generates 'id-1', 'id-2', ... For tests and examples. */
export class SequentialIdGenerator implements IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}
