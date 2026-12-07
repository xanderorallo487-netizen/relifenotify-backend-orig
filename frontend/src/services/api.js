import axios from "axios";

const configuredApiUrl =
	import.meta.env.VITE_API_URL ||
	"https://relifenotify-backend-orig-production.up.railway.app/api";

export const API_URL = configuredApiUrl.replace(/\/$/, "");

const api = axios.create({
	baseURL: API_URL,
});

api.interceptors.request.use((config) => {
	const token = localStorage.getItem("token");
	if (token) {
		config.headers.Authorization = `Bearer ${token}`;
	}
	return config;
});

export default api;
