import axios from 'axios';

const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api',
});

// While the admin builds a module for a specialist, requests go out as that
// specialist (the server honors this only for an admin, and only on a module's
// details, materials and test). The builder page sets it and clears it on leave.
let actingSpecialistId = null;
export function setActingSpecialist(id) {
  actingSpecialistId = id || null;
}

axiosClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (actingSpecialistId) config.headers['X-Act-As-Specialist'] = String(actingSpecialistId);
  return config;
});

// Auto-refresh access token once on a 401, then retry the original request.
// Not for signing in or up: there a 401 means a wrong email or password, and
// the page should show that message instead of reloading.
const AUTH_REQUEST = /\/auth\/(login|register|refresh)$/;

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._retry && !AUTH_REQUEST.test(original.url || '')) {
      original._retry = true;
      try {
        const refreshToken = localStorage.getItem('refreshToken');
        const { data } = await axios.post(
          `${axiosClient.defaults.baseURL}/auth/refresh`,
          { refreshToken }
        );
        localStorage.setItem('accessToken', data.data.accessToken);
        original.headers.Authorization = `Bearer ${data.data.accessToken}`;
        return axiosClient(original);
      } catch (refreshErr) {
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        // Without this the landing page still sees a user and bounces back to /dashboard, looping forever.
        localStorage.removeItem('user');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default axiosClient;
