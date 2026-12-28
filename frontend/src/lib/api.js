import axios from "axios";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// Lot 139 — « Voir en tant que » : le jeton de la personne regardée est gardé pour CET onglet seulement ;
// le jeton du DG / super-admin reste intact dans le navigateur.
export const CLE_VUE_JETON = "albarka_vue_jeton";
export const CLE_VUE_INFO = "albarka_vue_info";
export const jetonCourant = () => sessionStorage.getItem(CLE_VUE_JETON) || localStorage.getItem("albarka_token");
export const infoVue = () => {
  try { return JSON.parse(sessionStorage.getItem(CLE_VUE_INFO) || "null"); } catch { return null; }
};
export function quitterVue() {
  const retour = infoVue()?.retour || "/admin";
  sessionStorage.removeItem(CLE_VUE_JETON);
  sessionStorage.removeItem(CLE_VUE_INFO);
  window.location.href = retour;
}

export const apiClient = axios.create({
  baseURL: API,
  headers: { "Content-Type": "application/json" },
});

apiClient.interceptors.request.use((config) => {
  // Lot 80 : envoi de fichiers (FormData) sans en-tête « application/json ». Avec cet en-tête par défaut, axios 1.x transforme le
  // formulaire en JSON et le serveur répond « Field required » (demande de service, note vocale, pièces jointes). Sans en-tête,
  // le navigateur fixe lui-même « multipart/form-data » avec sa frontière.
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    config.headers = config.headers || {};
    if (typeof config.headers.delete === "function") config.headers.delete("Content-Type");
    else delete config.headers["Content-Type"];
  }
  const token = jetonCourant();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (r) => r,
  (err) => {
    // Lot 139 : session « Voir en tant que » expirée ou close → retour à son propre compte
    if (err?.response?.status === 401 && sessionStorage.getItem(CLE_VUE_JETON)) {
      quitterVue();
      return Promise.reject(err);
    }
    // Lot 44 : maintenance du portail — connexion suspendue (503) ou session fermée : retour à la page de connexion
    const detail = err?.response?.data?.detail;
    const maintenance = err?.response?.status === 503 && detail?.code === "maintenance_portail";
    const sessionFermee = err?.response?.status === 401 && typeof detail === "string" && detail.includes("maintenance du portail");
    if ((maintenance || sessionFermee) && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      localStorage.removeItem("albarka_token");
      window.location.href = "/login";
    }
    if (err?.response?.status === 401 && typeof window !== "undefined") {
      const path = window.location.pathname;
      if (!path.startsWith("/login") && !path.startsWith("/")) {
        localStorage.removeItem("albarka_token");
        window.location.href = "/login";
      }
    }
    return Promise.reject(err);
  }
);

export function extractError(err, fallback = "Une erreur est survenue") {
  const detail = err?.response?.data?.detail;
  // Erreur de validation FastAPI/Pydantic (422) : `detail` est alors un
  // tableau d'objets {type, loc, msg, ...}, jamais une chaîne — le rendre
  // tel quel (ex. dans un toast) fait planter React ("Objects are not
  // valid as a React child"), d'où une page blanche après une saisie
  // invalide (ex. mot de passe trop court) plutôt qu'un message d'erreur.
  if (Array.isArray(detail)) {
    const msgs = detail.map((d) => (typeof d === "string" ? d : d?.msg)).filter(Boolean);
    if (msgs.length) return msgs.join(" · ");
  } else if (typeof detail === "string" && detail) {
    return detail;
  } else if (detail && typeof detail === "object" && typeof detail.message === "string") {
    return detail.message;   // lot 41 : détail structuré {code, message} (ex. 409 hors fenêtre de 24 h)
  }
  if (err?.response?.data?.message) return err.response.data.message;
  // Lot 11 : erreur du serveur sans explication (500, 502…) — plutôt que
  // « Request failed with status code 500 », un message en français
  const status = err?.response?.status;
  if (status >= 500) {
    return `Erreur du serveur (code ${status}) : l'opération n'a pas abouti. Réessayez ; si le problème persiste, `
      + "signalez-le à l'administrateur en indiquant l'heure.";
  }
  if (!err?.response && err?.message === "Network Error") {
    return "Serveur injoignable : vérifiez la connexion Internet puis réessayez.";
  }
  return err?.message || fallback;
}
