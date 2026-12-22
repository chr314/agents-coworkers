/** An office page or wall screen that is connected now. */
export interface OpenStream {
  officeId: string;
  /** Closes the stream when whoever opened it may no longer see the office. */
  recheck(): void;
}

/**
 * Access is checked when a stream opens, but it can be taken away while the stream is open: call
 * `recheck` after anything that does. Streams also recheck themselves on every ping, which catches
 * what happens outside this process (the admin command line) or by itself (a sign-in running out).
 */
export class Streams {
  private open = new Set<OpenStream>();

  add(stream: OpenStream): void {
    this.open.add(stream);
  }

  delete(stream: OpenStream): void {
    this.open.delete(stream);
  }

  /** The streams of one office, or all of them. */
  recheck(officeId?: string): void {
    for (const stream of [...this.open]) if (officeId === undefined || stream.officeId === officeId) stream.recheck();
  }
}
