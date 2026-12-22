const BROADCAST_EVENT = "new-drawing";
const THROTTLE_WINDOW_MS = 1_000;
const RECONNECT_DELAYS_MS: readonly number[] = [5_000, 10_000, 20_000, 30_000];

export interface LiveSignalChannel {
  on(
    type: "broadcast",
    filter: { event: string },
    callback: () => void,
  ): unknown;
  subscribe(callback?: (status: string) => void): unknown;
  unsubscribe?(): unknown;
}

export interface LiveSignalClient<
  TChannel extends LiveSignalChannel = LiveSignalChannel,
> {
  channel(name: string): TChannel;
  removeChannel?(channel: TChannel): unknown;
}

export interface ConnectLiveSignalOptions<
  TChannel extends LiveSignalChannel = LiveSignalChannel,
> {
  sessionId: string;
  onSignal: () => void;
  createClient: () => LiveSignalClient<TChannel>;
  onConnectionChange?: (connected: boolean) => void;
}

function swallowAsyncError(result: unknown): void {
  if (
    result !== null &&
    (typeof result === "object" || typeof result === "function") &&
    "then" in result &&
    typeof (result as { then: unknown }).then === "function"
  ) {
    void Promise.resolve(result).catch(() => undefined);
  }
}

export function connectLiveSignal<
  TChannel extends LiveSignalChannel = LiveSignalChannel,
>(options: ConnectLiveSignalOptions<TChannel>): () => void {
  const { onSignal, createClient, onConnectionChange } = options;
  const topic = `tank:${String(options.sessionId ?? "").toLowerCase()}`;

  let disconnected = false;
  let connected = false;
  let activeClient: LiveSignalClient<TChannel> | null = null;
  let activeChannel: TChannel | null = null;

  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let trailingPending = false;

  const notifyConnectionChange = (nextConnected: boolean): void => {
    if (connected === nextConnected) {
      return;
    }
    connected = nextConnected;
    if (!onConnectionChange) {
      return;
    }
    try {
      onConnectionChange(nextConnected);
    } catch {
      // Never throw from connection change callbacks.
    }
  };

  const emitSignal = (): void => {
    if (disconnected) {
      return;
    }
    try {
      onSignal();
    } catch {
      // Never throw from signal callbacks.
    }
  };

  const triggerSignal = (): void => {
    if (disconnected) {
      return;
    }

    if (throttleTimer === null) {
      emitSignal();
      if (disconnected) {
        return;
      }
      throttleTimer = setTimeout(() => {
        throttleTimer = null;
        if (disconnected) {
          return;
        }
        if (trailingPending) {
          trailingPending = false;
          triggerSignal();
        }
      }, THROTTLE_WINDOW_MS);
      return;
    }

    trailingPending = true;
  };

  const cleanupChannel = (
    client: LiveSignalClient<TChannel> | null,
    channel: TChannel | null,
  ): void => {
    if (!channel) {
      return;
    }
    try {
      if (client?.removeChannel) {
        swallowAsyncError(client.removeChannel(channel));
      } else if (channel.unsubscribe) {
        swallowAsyncError(channel.unsubscribe());
      }
    } catch {
      // Never throw during channel cleanup.
    }
  };

  const scheduleReconnect = (): void => {
    if (disconnected || reconnectTimer !== null) {
      return;
    }
    const index = Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1);
    const delayMs = RECONNECT_DELAYS_MS[index];
    reconnectAttempt += 1;

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (disconnected) {
        return;
      }
      connect();
    }, delayMs);
  };

  const handleChannelFailure = (channel: TChannel): void => {
    if (disconnected || activeChannel !== channel) {
      return;
    }
    activeChannel = null;
    notifyConnectionChange(false);
    cleanupChannel(activeClient, channel);
    if (!disconnected) {
      scheduleReconnect();
    }
  };

  const connect = (): void => {
    if (disconnected) {
      return;
    }

    let channel: TChannel | null = null;
    try {
      if (!activeClient) {
        activeClient = createClient();
      }
      channel = activeClient.channel(topic);
      activeChannel = channel;

      const subscribedChannel = channel;
      subscribedChannel.on("broadcast", { event: BROADCAST_EVENT }, () => {
        if (disconnected || activeChannel !== subscribedChannel) {
          return;
        }
        // Ignore broadcast payload content completely; it only means "look now".
        triggerSignal();
      });

      const subResult = subscribedChannel.subscribe((status) => {
        if (disconnected || activeChannel !== subscribedChannel) {
          return;
        }

        if (status === "SUBSCRIBED") {
          reconnectAttempt = 0;
          notifyConnectionChange(true);
          if (!disconnected) {
            triggerSignal();
          }
          return;
        }

        if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          handleChannelFailure(subscribedChannel);
        }
      });
      swallowAsyncError(subResult);
    } catch {
      if (channel !== null && activeChannel === channel) {
        activeChannel = null;
        cleanupChannel(activeClient, channel);
      }
      notifyConnectionChange(false);
      if (!disconnected) {
        scheduleReconnect();
      }
    }
  };

  connect();

  return () => {
    if (disconnected) {
      return;
    }
    disconnected = true;
    trailingPending = false;

    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (throttleTimer !== null) {
      clearTimeout(throttleTimer);
      throttleTimer = null;
    }

    const client = activeClient;
    const channel = activeChannel;
    activeChannel = null;
    activeClient = null;
    connected = false;

    cleanupChannel(client, channel);
  };
}
