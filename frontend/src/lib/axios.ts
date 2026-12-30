import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import {
  clearAccessToken,
  getAccessToken,
  storeAccessToken,
} from "./access-token";

const apiConfig = {
  baseURL: import.meta.env.API_URL,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
};

const api = axios.create(apiConfig);

export const loginApi = axios.create(apiConfig);

let isRefreshing = false;

let refreshSubscribers: Array<{ resolve: (token: string) => void; reject: (error: unknown) => void }> = [];
const authCleanupHandledErrors = new WeakSet<object>();

export const wasAuthCleanupHandled = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  authCleanupHandledErrors.has(error);

const notifyRefreshSubscribers = (token: string) => {
  refreshSubscribers.forEach((subscriber) => subscriber.resolve(token));
  refreshSubscribers = [];
};

const clearAuthAndRedirect = (error: AxiosError) => {
  authCleanupHandledErrors.add(error);
  clearAccessToken();

  if (window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
};

api.interceptors.request.use(
  (config) => {
    const token = getAccessToken();

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error),
);

api.interceptors.response.use(
  (response) => response,

  async (error: AxiosError) => {
    const originalRequest = error.config as
      | (InternalAxiosRequestConfig & { _retry?: boolean })
      | undefined;

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      originalRequest.url?.includes("/auth/refresh")
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    if (isRefreshing) {
      return new Promise((resolve, reject) => {
        refreshSubscribers.push({ reject, resolve(newToken) {
          originalRequest.headers.Authorization = `Bearer ${newToken}`;

          api(originalRequest).then(resolve).catch(reject);
        } });
      });
    }

    isRefreshing = true;

    try {
      const response = await api.post("/auth/refresh");

      const newToken = response.data.data.accessToken;

      storeAccessToken(newToken);

      notifyRefreshSubscribers(newToken);

      originalRequest.headers.Authorization = `Bearer ${newToken}`;

      return api(originalRequest);
    } catch (refreshError) {
      refreshSubscribers.forEach((subscriber) => subscriber.reject(refreshError));
      refreshSubscribers = [];
      if (
        axios.isAxiosError(refreshError) &&
        (refreshError.response?.status === 401 ||
          refreshError.response?.status === 403)
      ) {
        clearAuthAndRedirect(refreshError);
      }

      return Promise.reject(refreshError);
    } finally {
      isRefreshing = false;
    }
  },
);

export default api;
