const currentHost = window.location.hostname || "127.0.0.1";
const apiProtocol = window.location.protocol === "https:" ? "https:" : "http:";
export const API_BASE_URL = `${apiProtocol}//${currentHost}:5000/api`;
