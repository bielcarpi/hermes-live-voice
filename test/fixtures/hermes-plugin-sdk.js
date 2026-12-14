// The slice of @hermes/plugin-sdk that the Live Voice Desktop plugin uses, for
// tests that load the shipped plugin.js outside Hermes.
import React, { useSyncExternalStore } from "react";

export function atom(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    get: () => value,
    set(next) {
      value = next;
      listeners.forEach((listener) => listener(value));
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useValue(store) {
  return useSyncExternalStore(store.listen, store.get);
}

// The test imports this file through Vite and the plugin bundle loads it through
// Node, so shared state lives on globalThis to keep one copy.
const shared = (globalThis.__hermesPluginSdkFixture ??= {
  host: { state: { focusedStoredSessionId: atom(null) } },
  sibling: { url: null, calls: [] },
});
export const host = shared.host;
export const sibling = shared.sibling;

export const Button = ({ variant, size, ...props }) => React.createElement("button", props);

const icon = (name) => (props) => React.createElement("svg", { ...props, "data-icon": name });
export const icons = new Proxy({}, { get: (_target, name) => icon(String(name)) });

export async function resolveSiblingWsUrl(route, path) {
  sibling.calls.push({ route, path });
  return sibling.url;
}
