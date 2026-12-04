// client/src/components/ErrorBoundary.jsx
//
// FE-FIX-004: without a boundary, one render error anywhere turned the
// whole site into a blank white page.
//
// It also handles the normal "new deploy" case: a tab opened before a
// deploy asks for an old JS chunk that no longer exists. That error is
// fixed by a single page reload, so we reload automatically, at most
// once per 30 seconds (time stored in sessionStorage, so it cannot loop).

import { Component } from "react";
import i18n from "../i18n";

const RELOAD_KEY = "gohs_chunk_reload_at";
const RELOAD_WINDOW_MS = 30_000;

const isChunkLoadError = (error) =>
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i.test(
    String(error?.message || ""),
  );

export default class ErrorBoundary extends Component {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    if (isChunkLoadError(error)) {
      let canReload = false;
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        canReload = Date.now() - last > RELOAD_WINDOW_MS;
        if (canReload) sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        canReload = false; // storage blocked: do not risk a loop
      }
      if (canReload) {
        window.location.reload();
        return;
      }
    }
    // Keep a trace for debugging, without user data.
    console.error("[ErrorBoundary]", error, info?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md w-full text-center bg-white border border-gray-200 rounded-xl p-8 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-800 mb-2">
            {i18n.t("common:errorBoundary.title")}
          </h2>
          <p className="text-sm text-gray-500 mb-6">
            {i18n.t("common:errorBoundary.message")}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
          >
            {i18n.t("common:actions.reloadPage")}
          </button>
        </div>
      </div>
    );
  }
}
