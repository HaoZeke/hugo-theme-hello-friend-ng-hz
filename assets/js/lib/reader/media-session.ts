// Connects Read Aloud to the browser and OS media controls (lock screen, media keys, notification shade).

export interface MediaBookInfo {
  title: string;
  authors: readonly string[];
  cover?: string | undefined;
}

export interface MediaSessionHandlers {
  play(): void;
  pause(): void;
  previous(): void;
  next(): void;
  stop(): void;
}

export interface MediaSessionBridge {
  update(chapterTitle: string, state: MediaSessionPlaybackState): void;
  clear(): void;
}

const ACTIONS = ["play", "pause", "previoustrack", "nexttrack", "stop"] as const;

function setHandler(
  session: MediaSession,
  action: (typeof ACTIONS)[number],
  handler: MediaSessionActionHandler | null,
): void {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // Some browsers do not support every Media Session action.
  }
}

function artworkFor(cover: string | undefined): MediaImage[] {
  if (!cover) return [];
  try {
    return [{ src: new URL(cover, location.href).href }];
  } catch {
    return [];
  }
}

/** Binds Media Session metadata and transport controls when the browser exposes navigator.mediaSession. */
export function createMediaSession(info: MediaBookInfo, handlers: MediaSessionHandlers): MediaSessionBridge {
  const getSession = (): MediaSession | undefined =>
    typeof navigator !== "undefined" && "mediaSession" in navigator ? navigator.mediaSession : undefined;

  let bound = false;
  let hasMetadata = false;
  let lastTitle: string | undefined;
  let lastState: MediaSessionPlaybackState = "none";

  const bindHandlers = (session: MediaSession): void => {
    if (bound) return;
    setHandler(session, "play", () => handlers.play());
    setHandler(session, "pause", () => handlers.pause());
    setHandler(session, "previoustrack", () => handlers.previous());
    setHandler(session, "nexttrack", () => handlers.next());
    setHandler(session, "stop", () => handlers.stop());
    bound = true;
  };

  const clear = (): void => {
    const session = getSession();
    hasMetadata = false;
    lastTitle = undefined;
    lastState = "none";
    if (!session) {
      bound = false;
      return;
    }
    if (bound) {
      for (const action of ACTIONS) setHandler(session, action, null);
      bound = false;
    }
    if (session.metadata !== null) session.metadata = null;
    if (session.playbackState !== "none") session.playbackState = "none";
  };

  return {
    update(chapterTitle, state) {
      if (state === "none") return clear();
      const session = getSession();
      if (!session) return;
      const title = chapterTitle || info.title;
      if (bound && hasMetadata && title === lastTitle && state === lastState) return;
      bindHandlers(session);
      if (!hasMetadata || title !== lastTitle) {
        const init: MediaMetadataInit = {
          title,
          artist: info.authors.join(", "),
          album: info.title,
          artwork: artworkFor(info.cover),
        };
        session.metadata = typeof MediaMetadata === "function" ? new MediaMetadata(init) : (init as MediaMetadata);
        hasMetadata = true;
        lastTitle = title;
      }
      if (state !== lastState) {
        session.playbackState = state;
        lastState = state;
      }
    },
    clear,
  };
}
