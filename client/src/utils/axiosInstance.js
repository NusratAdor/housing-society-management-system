// client/src/utils/axiosInstance.js
// Axios instance configured once at module load time.
// Import this instead of bare 'axios' throughout the frontend.
//
// FE-FIX-001: no silent localhost fallback in production. A missing
// VITE_BACKEND_URL on Vercel used to make every API call go to
// http://localhost:5000 (on the visitor's own machine) and fail quietly.
// Now the production build stops at startup with a clear message, so a
// wrong deploy is noticed immediately.

import axios from "axios";

const rawBaseUrl =
  import.meta.env.VITE_BACKEND_URL ||
  (import.meta.env.DEV ? "http://localhost:5000" : "");

if (!rawBaseUrl) {
  throw new Error("VITE_BACKEND_URL is not set for this production build.");
}

// No trailing slash, so `${API_BASE_URL}/api/...` never becomes "//api".
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, "");

const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
});

export default axiosInstance;
