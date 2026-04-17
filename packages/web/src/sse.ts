import type { SSEMessage } from "@mudrovacky/core";

type Subscriber = (msg: SSEMessage) => void;

export class SSEHub {
  private subs = new Set<Subscriber>();

  subscribe(sub: Subscriber): () => void {
    this.subs.add(sub);
    return () => this.subs.delete(sub);
  }

  broadcast(msg: SSEMessage): void {
    for (const sub of this.subs) {
      try { sub(msg); } catch { /* drop broken subscriber */ }
    }
  }

  size(): number { return this.subs.size; }
}
