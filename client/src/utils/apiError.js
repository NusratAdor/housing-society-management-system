// client/src/utils/apiError.js
//
// One place that turns an axios error into the message the user sees.
// The backend now returns real messages with 400/404/409/413/429
// (see backend Batches 5–8), so the UI should show them instead of a
// hard-coded "Failed to ...".
//
// Usage:
//   catch (err) { toast.error(getApiErrorMessage(err, "Could not save")); }

export function getApiErrorMessage(error, fallback = "Something went wrong. Please try again.") {
  const res = error?.response;

  // No response at all: offline, DNS, CORS, or the 15 s timeout.
  if (!res) {
    if (error?.code === "ECONNABORTED") {
      return "The server took too long to respond. Please try again.";
    }
    return "Could not connect to the server. Check your internet and try again.";
  }

  const serverMessage =
    typeof res.data?.message === "string" ? res.data.message.trim() : "";

  // 5xx: the backend sends a generic text on purpose; keep our fallback.
  if (res.status >= 500) return fallback;

  if (serverMessage) return serverMessage;

  if (res.status === 401) return "Your session has expired. Please sign in again.";
  if (res.status === 403) return "You do not have permission to do this.";
  if (res.status === 429) return "Too many requests. Please wait a few minutes and try again.";

  return fallback;
}

// Logs an API failure WITHOUT the axios config: a logged AxiosError
// object carries `config.headers.Authorization` (the member's or admin's
// Bearer token) into the browser console. Status + message are enough to
// debug (FE-FIX-022).
export function logApiError(label, error) {
  console.error(
    label,
    error?.response?.status ?? error?.code ?? "",
    error?.response?.data?.message ?? error?.message ?? "",
  );
}
