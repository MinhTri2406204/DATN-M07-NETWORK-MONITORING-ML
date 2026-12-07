import { mockAiApi, mockAlertApi, mockDashboardApi, mockDeviceApi, mockMetricApi, mockTrafficApi, resetMockData } from "./mockApi";

const API_URL = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000/api/v1").replace(/\/$/, "");
const USE_MOCK_DATA = import.meta.env.VITE_USE_MOCK_DATA === "true";
const TOKEN_KEY = "network_monitoring_access_token";

function normalizeErrorDetail(payload) {
  if (!payload) return "Không thể xử lý yêu cầu.";
  if (typeof payload.detail === "string") return payload.detail;
  if (Array.isArray(payload.detail)) {
    return payload.detail
      .map((item) => item?.msg || item?.message || String(item))
      .filter(Boolean)
      .join("; ");
  }
  return payload.message || "Không thể xử lý yêu cầu.";
}

export async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  const token = localStorage.getItem(TOKEN_KEY);
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    const networkError = new Error("Không thể kết nối Backend. Hãy kiểm tra dịch vụ tại cổng 8000.");
    networkError.cause = error;
    networkError.isNetworkError = true;
    throw networkError;
  }
  if (response.status === 204) return null;
  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json") ? await response.json() : await response.text();
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new Event("network-auth-expired"));
    }
    const error = new Error(typeof payload === "string" && payload ? payload : normalizeErrorDetail(payload));
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

function queryString(params) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") query.set(key, value);
  });
  const value = query.toString();
  return value ? `?${value}` : "";
}

const realDashboardApi = { getSummary: (options) => request("/dashboard/summary", options) };

const realDeviceApi = {
  list: (options) => request("/devices", options),
  get: (deviceId, options) => request(`/devices/${deviceId}`, options),
  create: (payload, options = {}) => request("/devices", { ...options, method: "POST", body: JSON.stringify(payload) }),
  update: (deviceId, payload, options = {}) => request(`/devices/${deviceId}`, { ...options, method: "PUT", body: JSON.stringify(payload) }),
  remove: (deviceId, options = {}) => request(`/devices/${deviceId}`, { ...options, method: "DELETE" }),
};

const realMetricApi = {
  list: ({ deviceId, skip = 0, limit = 120, signal } = {}) => request(`/metrics${queryString({ device_id: deviceId, skip, limit })}`, { signal }),
  get: (metricId, options) => request(`/metrics/${metricId}`, options),
  listByDevice: ({ deviceId, skip = 0, limit = 120, signal }) => request(`/devices/${deviceId}/metrics${queryString({ skip, limit })}`, { signal }),
};

const realAlertApi = {
  list: ({ deviceId, status, skip = 0, limit = 100, signal } = {}) => request(`/alerts${queryString({ device_id: deviceId, status, skip, limit })}`, { signal }),
  get: (alertId, options) => request(`/alerts/${alertId}`, options),
  updateStatus: (alertId, status, options = {}) => request(`/alerts/${alertId}`, { ...options, method: "PATCH", body: JSON.stringify({ status }) }),
};

const realAiApi = {
  list: ({ deviceId, skip = 0, limit = 20, signal } = {}) => request(`/ai-predictions${queryString({ device_id: deviceId, skip, limit })}`, { signal }),
  status: (options) => request("/ai/status", options),
};

const realAuthApi = {
  status: () => request("/auth/status"),
  bootstrap: (payload) => request("/auth/bootstrap", { method: "POST", body: JSON.stringify(payload) }),
  login: (payload) => request("/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  me: () => request("/auth/me"),
  listUsers: () => request("/auth/users"),
  createUser: (payload) => request("/auth/users", { method: "POST", body: JSON.stringify(payload) }),
  updateUser: (userId, payload) => request(`/auth/users/${userId}`, { method: "PUT", body: JSON.stringify(payload) }),
  removeUser: (userId) => request(`/auth/users/${userId}`, { method: "DELETE" }),
};

const realRuleApi = {
  list: () => request("/alert-rules"),
  create: (payload) => request("/alert-rules", { method: "POST", body: JSON.stringify(payload) }),
  update: (ruleId, payload) => request(`/alert-rules/${ruleId}`, { method: "PUT", body: JSON.stringify(payload) }),
  remove: (ruleId) => request(`/alert-rules/${ruleId}`, { method: "DELETE" }),
};

export const dashboardApi = USE_MOCK_DATA ? mockDashboardApi : realDashboardApi;
export const deviceApi = USE_MOCK_DATA ? mockDeviceApi : realDeviceApi;
export const metricApi = USE_MOCK_DATA ? mockMetricApi : realMetricApi;
export const alertApi = USE_MOCK_DATA ? mockAlertApi : realAlertApi;
export const trafficApi = USE_MOCK_DATA ? mockTrafficApi : { getFlowData: async () => null };
export const aiApi = USE_MOCK_DATA ? mockAiApi : realAiApi;
export const authApi = realAuthApi;
export const ruleApi = realRuleApi;

export function resetDemoData() {
  if (USE_MOCK_DATA) resetMockData();
}

export { API_URL, TOKEN_KEY, USE_MOCK_DATA };
