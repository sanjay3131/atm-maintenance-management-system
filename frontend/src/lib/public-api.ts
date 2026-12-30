import axios from "axios";

const publicApi = axios.create({
  baseURL: import.meta.env.API_URL,
  withCredentials: false,
  headers: {
    "Content-Type": "application/json",
  },
});

export default publicApi;
