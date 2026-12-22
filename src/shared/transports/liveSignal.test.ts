import { afterEach, describe, expect, it, vi } from "vitest";
import { newId } from "../id";
import {
  connectLiveSignal,
  type LiveSignalChannel,
  type LiveSignalClient,
} from "./liveSignal";

interface FakeChannel extends LiveSignalChannel {
  readonly name: string;
  readonly eventFilters: Array<{ type: string; event: string }>;
  unsubscribed: boolean;
  emitMessage(payload?: unknown): void;
  emitStatus(status: string): void;
}

interface FakeClient extends LiveSignalClient<FakeChannel> {
  readonly channels: FakeChannel[];
  readonly removedChannels: FakeChannel[];
  channel: ReturnType<typeof vi.fn<(name: string) => FakeChannel>>;
  removeChannel: ReturnType<typeof vi.fn<(ch: FakeChannel) => Promise<string>>>;
}

function createFakeChannel(name: string): FakeChannel {
  let messageHandler: ((payload?: unknown) => void) | null = null;
  let statusHandler: ((status: string) => void) | null = null;

  const channel: FakeChannel = {
    name,
    eventFilters: [],
    unsubscribed: false,
    on(type, filter, callback) {
      channel.eventFilters.push({ type, event: filter.event });
      messageHandler = callback as (payload?: unknown) => void;
      return channel;
    },
    subscribe(callback) {
      statusHandler = callback ?? null;
      return channel;
    },
    unsubscribe() {
      channel.unsubscribed = true;
      return Promise.resolve("ok");
    },
    emitMessage(payload?: unknown) {
      messageHandler?.(payload);
    },
    emitStatus(status: string) {
      statusHandler?.(status);
    },
  };

  return channel;
}

function createFakeClient(options?: {
  onChannelCreated?: (channel: FakeChannel) => void;
  emitClosedOnRemove?: boolean;
}): FakeClient {
  const channels: FakeChannel[] = [];
  const removedChannels: FakeChannel[] = [];

  const channelFn = vi.fn<(name: string) => FakeChannel>((name) => {
    const ch = createFakeChannel(name);
    channels.push(ch);
    options?.onChannelCreated?.(ch);
    return ch;
  });

  const removeChannelFn = vi.fn<(ch: FakeChannel) => Promise<string>>((ch) => {
    removedChannels.push(ch);
    ch.unsubscribed = true;
    if (options?.emitClosedOnRemove) {
      ch.emitStatus("CLOSED");
    }
    return Promise.resolve("ok");
  });

  return {
    channels,
    removedChannels,
    channel: channelFn,
    removeChannel: removeChannelFn,
  };
}

describe("connectLiveSignal", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("subscribes to lowercase tank:<sessionId> broadcast event new-drawing and signals on connect, messages, and reconnect", () => {
    vi.useFakeTimers();

    const sessionId = newId().toUpperCase();
    const client = createFakeClient();
    const onSignal = vi.fn<() => void>();
    const onConnectionChange = vi.fn<(connected: boolean) => void>();

    const disconnect = connectLiveSignal({
      sessionId,
      onSignal,
      createClient: () => client,
      onConnectionChange,
    });
    cleanups.push(disconnect);

    expect(client.channel).toHaveBeenCalledTimes(1);
    expect(client.channel).toHaveBeenCalledWith(
      `tank:${sessionId.toLowerCase()}`,
    );

    const firstChannel = client.channels[0];
    expect(firstChannel.eventFilters).toEqual([
      { type: "broadcast", event: "new-drawing" },
    ]);
    expect(onSignal).toHaveBeenCalledTimes(0);

    // Connecting triggers a signal.
    firstChannel.emitStatus("SUBSCRIBED");
    expect(onSignal).toHaveBeenCalledTimes(1);
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);

    // Advance past the 1 s throttle window, then send a message.
    vi.advanceTimersByTime(1_000);
    firstChannel.emitMessage({ payload: { id: newId() } });
    expect(onSignal).toHaveBeenCalledTimes(2);

    // Channel closes -> reconnects after 5 s -> connecting again triggers a signal.
    firstChannel.emitStatus("CLOSED");
    expect(onConnectionChange).toHaveBeenLastCalledWith(false);
    expect(client.removedChannels).toEqual([firstChannel]);

    vi.advanceTimersByTime(5_000);
    expect(client.channels).toHaveLength(2);

    const secondChannel = client.channels[1];
    secondChannel.emitStatus("SUBSCRIBED");
    expect(onConnectionChange).toHaveBeenLastCalledWith(true);
    expect(onSignal).toHaveBeenCalledTimes(3);
  });

  it("ignores odd or hostile broadcast payloads completely and still triggers a signal", () => {
    vi.useFakeTimers();

    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const sessionId = newId();
    const client = createFakeClient();
    const onSignal = vi.fn<() => void>();

    const disconnect = connectLiveSignal({
      sessionId,
      onSignal,
      createClient: () => client,
    });
    cleanups.push(disconnect);

    const channel = client.channels[0];
    channel.emitStatus("SUBSCRIBED");
    onSignal.mockClear();

    const getterSpy = vi.fn(() => {
      throw new Error("Hostile getter should never be read");
    });
    const hostileWithGetter = {};
    Object.defineProperty(hostileWithGetter, "payload", {
      enumerable: true,
      get: getterSpy,
    });

    const circular: Record<string, unknown> = {
      xss: "<script>alert(1)</script>",
    };
    circular.self = circular;

    const payloads: unknown[] = [
      null,
      undefined,
      "",
      42,
      Symbol("odd"),
      hostileWithGetter,
      circular,
      JSON.parse('{"__proto__":{"polluted":true},"id":"<img onerror=1>"}'),
      "x".repeat(100_000),
    ];

    for (let i = 0; i < payloads.length; i += 1) {
      vi.advanceTimersByTime(1_000);
      expect(() => channel.emitMessage(payloads[i])).not.toThrow();
      expect(onSignal).toHaveBeenCalledTimes(i + 1);
      expect(onSignal.mock.calls[i]).toEqual([]);
    }

    expect(getterSpy).not.toHaveBeenCalled();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("limits a burst of 50 messages in a second to at most 2 checks with the last after the last message", () => {
    vi.useFakeTimers();

    const sessionId = newId();
    const client = createFakeClient();
    const signalTimes: number[] = [];
    const onSignal = vi.fn(() => {
      signalTimes.push(Date.now());
    });

    const disconnect = connectLiveSignal({
      sessionId,
      onSignal,
      createClient: () => client,
    });
    cleanups.push(disconnect);

    const channel = client.channels[0];
    channel.emitStatus("SUBSCRIBED");
    vi.advanceTimersByTime(2_000);
    signalTimes.length = 0;
    onSignal.mockClear();

    // Send 50 messages spread across 1 second (every 20 ms: 0..980 ms).
    let lastMessageTime = 0;
    for (let i = 0; i < 50; i += 1) {
      lastMessageTime = Date.now();
      channel.emitMessage({ payload: { index: i } });
      if (i < 49) {
        vi.advanceTimersByTime(20);
      }
    }

    // Only the leading check should have run so far during the 980 ms burst.
    expect(onSignal).toHaveBeenCalledTimes(1);

    // Advance past the end of the 1 s window so the trailing check fires.
    vi.advanceTimersByTime(20);
    expect(onSignal).toHaveBeenCalledTimes(2);
    expect(signalTimes[signalTimes.length - 1]).toBeGreaterThan(
      lastMessageTime,
    );

    // No extra checks fire after the burst settles.
    vi.advanceTimersByTime(5_000);
    expect(onSignal).toHaveBeenCalledTimes(2);

    // A single isolated message produces only 1 check (no trailing duplicate).
    onSignal.mockClear();
    channel.emitMessage({ payload: { single: true } });
    expect(onSignal).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5_000);
    expect(onSignal).toHaveBeenCalledTimes(1);
  });

  it("reconnects after 5, 10, 20, then every 30 seconds and resets backoff after reconnecting", () => {
    vi.useFakeTimers();

    const sessionId = newId();
    const client = createFakeClient({ emitClosedOnRemove: true });
    const onSignal = vi.fn<() => void>();

    const disconnect = connectLiveSignal({
      sessionId,
      onSignal,
      createClient: () => client,
    });
    cleanups.push(disconnect);

    expect(client.channels).toHaveLength(1);

    const expectedWaits = [5_000, 10_000, 20_000, 30_000, 30_000];
    const failureStatuses = [
      "CHANNEL_ERROR",
      "TIMED_OUT",
      "CLOSED",
      "CHANNEL_ERROR",
      "TIMED_OUT",
    ];

    for (let i = 0; i < expectedWaits.length; i += 1) {
      const currentChannel = client.channels[i];
      currentChannel.emitStatus(failureStatuses[i]);

      vi.advanceTimersByTime(expectedWaits[i] - 1);
      expect(client.channels).toHaveLength(i + 1);

      vi.advanceTimersByTime(1);
      expect(client.channels).toHaveLength(i + 2);
    }

    // Reconnect succeeds -> signals and resets backoff back to 5 s.
    const recoveredChannel = client.channels[client.channels.length - 1];
    recoveredChannel.emitStatus("SUBSCRIBED");
    expect(onSignal).toHaveBeenCalledTimes(1);

    // Subsequent failure starts back at 5 s.
    recoveredChannel.emitStatus("CHANNEL_ERROR");
    const countBefore = client.channels.length;
    vi.advanceTimersByTime(4_999);
    expect(client.channels).toHaveLength(countBefore);
    vi.advanceTimersByTime(1);
    expect(client.channels).toHaveLength(countBefore + 1);
  });

  it("never throws and never calls console.error when client, channel, or callbacks fail", () => {
    vi.useFakeTimers();

    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    let attempts = 0;
    const client = createFakeClient();
    client.removeChannel.mockImplementation(() =>
      Promise.reject(new Error("remove failed")),
    );

    const onSignal = vi.fn(() => {
      throw new Error("onSignal blew up");
    });

    const disconnect = connectLiveSignal({
      sessionId: newId(),
      onSignal,
      createClient: () => {
        attempts += 1;
        if (attempts === 1) {
          throw new Error("createClient failed");
        }
        return client;
      },
    });
    cleanups.push(disconnect);

    expect(attempts).toBe(1);
    expect(client.channels).toHaveLength(0);

    // Retries after 5 s when createClient threw.
    vi.advanceTimersByTime(5_000);
    expect(attempts).toBe(2);
    expect(client.channels).toHaveLength(1);

    // Callback throwing during SUBSCRIBED or message does not escape.
    expect(() => client.channels[0].emitStatus("SUBSCRIBED")).not.toThrow();
    vi.advanceTimersByTime(1_000);
    expect(() => client.channels[0].emitMessage({ ok: true })).not.toThrow();
    expect(onSignal).toHaveBeenCalledTimes(2);

    expect(() => disconnect()).not.toThrow();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("closes the channel and clears all timers on disconnect", () => {
    vi.useFakeTimers();

    const sessionId = newId();
    const client = createFakeClient();
    const onSignal = vi.fn<() => void>();

    const disconnect = connectLiveSignal({
      sessionId,
      onSignal,
      createClient: () => client,
    });

    const channel = client.channels[0];
    channel.emitStatus("SUBSCRIBED");
    // Queue a trailing throttle timer and trigger a disconnect during cooldown.
    channel.emitMessage({ id: "1" });
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    disconnect();
    // Idempotent second call.
    disconnect();

    expect(client.removedChannels).toEqual([channel]);
    expect(vi.getTimerCount()).toBe(0);

    // Late messages or status events after disconnect are ignored.
    const countAtDisconnect = onSignal.mock.calls.length;
    channel.emitMessage({ id: "2" });
    channel.emitStatus("CLOSED");
    vi.advanceTimersByTime(60_000);

    expect(onSignal).toHaveBeenCalledTimes(countAtDisconnect);
    expect(client.channels).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
