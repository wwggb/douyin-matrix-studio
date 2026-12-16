import { EventEmitter } from 'node:events';
import type { RealtimeEvent } from '@douyin-matrix/shared';

class RealtimeEventBus {
  private emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emitEvent(
    type: RealtimeEvent['type'],
    payload: Record<string, unknown>,
    accountId?: string
  ): RealtimeEvent {
    const event: RealtimeEvent = {
      type,
      accountId,
      payload,
      timestamp: new Date().toISOString(),
    };
    this.emitter.emit('event', event);
    return event;
  }

  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.emitter.on('event', listener);
    return () => {
      this.emitter.off('event', listener);
    };
  }
}

export const eventBus = new RealtimeEventBus();
