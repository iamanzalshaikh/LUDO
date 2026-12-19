"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import { useSession } from "./store";

const url = () => (process.env.NEXT_PUBLIC_API_BASE || window.location.origin).replace(/^http/, "ws") + "/ws";

/** Live match updates over WebSocket. Reconnects by itself until the component unmounts or `done`. */
export function useMatchSocket<T>(id: string, done: boolean, onMatch: (match: T) => void) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!id || done) return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;
    let failures = 0;

    const connect = () => {
      socket = new WebSocket(url());
      socket.onopen = () => socket?.send(JSON.stringify({ type: "watch", token: useSession.getState().tokens?.access_token, match_id: id }));
      socket.onmessage = (event) => {
        failures = 0;
        setLive(true);
        const message = JSON.parse(event.data);
        if (message.type === "match") onMatch(message.match);
      };
      socket.onclose = async (event) => {
        setLive(false);
        // An expired token is renewed by any normal API call.
        if (event.code === 4401) await api("GET", `/matches/${id}`).catch(() => undefined);
        // Some hosts (Vercel) have no socket server: give up and leave it to polling.
        if (!stopped && ++failures < 4) retry = setTimeout(connect, 700 * failures);
      };
    };
    connect();

    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
    // onMatch is stable for a given id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, done]);
  return live;
}

/** New chat messages the moment they are sent. */
export function useChatSocket<T>(chatId: string, onMessage: (message: T) => void) {
  const [live, setLive] = useState(false);
  useEffect(() => {
    let socket: WebSocket;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;
    let failures = 0;
    const connect = () => {
      socket = new WebSocket(url());
      socket.onopen = () => {
        // The server does not reply until there is a message, so give a dead host a moment to close first.
        setTimeout(() => {
          if (!stopped && socket.readyState === WebSocket.OPEN) {
            failures = 0;
            setLive(true);
          }
        }, 2000);
        socket.send(JSON.stringify({ type: "chat", token: useSession.getState().tokens?.access_token, chat_id: chatId }));
      };
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === "message") onMessage(data.message);
      };
      socket.onclose = () => {
        setLive(false);
        if (!stopped && ++failures < 4) retry = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket.close();
    };
    // onMessage is stable for a given chat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);
  return live;
}
