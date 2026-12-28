import { titreMenu } from "@/lib/titreMenu";   // règle 18 : majuscule à chaque mot des menus
import React, { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  FileText,
  CalendarClock,
  Briefcase,
  Inbox,
  Newspaper,
  GraduationCap,
  Users,
  UserCog,
  Contact,
  Sprout,
  LogOut,
  Menu,
  X,
  History,
  Scale,
  Wallet,
  ClipboardList,
  Settings,
  FileSignature,
  MessageSquare,
  Receipt,
  Archive,
  Send,
  MessageCircle,
  BookOpen,
  ScrollText,
  Zap,
  CreditCard,
  ClipboardCheck,
  FolderOpen,
  FolderUp,
  FilePen,
  HardDriveDownload,
  SlidersHorizontal,
  DatabaseBackup,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import BandeauAlerte from "@/components/BandeauAlerte";   // lot 44
import MaintenancePortail from "@/components/MaintenancePortail";   // lot 44
import EtatServeur from "@/components/EtatServeur";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api";
import ChatBubble from "@/components/ChatBubble";
import PaymentBubble from "@/components/PaymentBubble";
import { usePresenceHeartbeat, sendOffline } from "@/components/Presence";
import AutoLogoutGate from "@/components/AutoLogoutGate";
import SidebarInfoBar from "@/components/SidebarInfoBar";
import InstallerApplication from "@/components/InstallerApplication";
import BandeauContrat from "@/components/BandeauContrat";   // lot 21 : contrat SAWALI
import SupportSawali from "@/components/SupportSawali";   // lot 23 : pictogramme « Assistance » (support SAWALI)
import RappelsServicesWeb from "@/components/RappelsServicesWeb";
import InfosConnexionDG from "@/components/InfosConnexionDG";   // lot 117 : paiements et réponses SAWALI montrés au DG à sa connexion
import { Globe, Fingerprint, ChevronDown, Layers, Landmark, Calculator, UsersRound } from "lucide-react";   // lot 18 : menu « Traitements »
import { TRAITEMENTS } from "@/lib/traitements";
import { jouerBip, sonActif } from "@/lib/sonNotification";   // lot 62 : bip sur toutes les pages

// Actualisation des badges non-lus (WhatsApp/Diffusion) par polling — pas de
// WebSocket/SSE dans l'application, même convention que ChatBubble.jsx.
const BADGES_POLL_MS = 15000;

// Doit rester identique à PAYMENTS_ROLES côté backend (albarka_models.py).
const PAYMENTS_ROLES = ["caissier"];
// Doit rester identique à FORMS_ROLES côté backend (albarka_models.py).
const FORMS_ROLES = ["formulaires"];

// Client sidebar (unchanged for pure clients).
// `module` = clé du module (CLIENT_PORTAL_MODULES côté backend) que le cabinet
// peut fermer client par client ; sans `module`, le lien est toujours visible.
const CLIENT_LINKS = [
  // Lot 72 : les 10 rubriques de l'espace client, dans cet ordre (demande du propriétaire du 26/10/2026)
  { to: "/portal", label: "Tableaux de bord", icon: LayoutDashboard, end: true },
  { to: "/portal/formulaires", label: "Questionnaires", icon: ClipboardCheck, module: "formulaires" },   // formulaires envoyés par le cabinet (à remplir / déjà répondus)
  { to: "/portal/demandes", label: "Demande de services", icon: MessageCircle },                         // lot 53 : demander un service (texte, voix, pièces jointes)
  { to: "/portal/missions", label: "Missions", icon: Briefcase, module: "missions" },
  { to: "/portal/rapports", label: "Rapports", icon: ClipboardList, module: "cabinet_documents", depuis: "2026-10-26" },
  { to: "/portal/echeances", label: "Échéances", icon: CalendarClock, module: "echeances" },
  { to: "/portal/ordres-mission", label: "Ordres de mission", icon: FileSignature, module: "cabinet_documents", depuis: "2026-10-26" },
  { to: "/portal/comptabilite", label: "Comptabilité", icon: Calculator, depuis: "2026-10-26" },
  { to: "/portal/fiscalite", label: "Fiscalité", icon: Landmark, depuis: "2026-10-26" },
  { to: "/portal/ressources-humaines", label: "Ressources humaines", icon: UsersRound, depuis: "2026-10-26" },
  // Groupe « Plus » : les autres rubriques de l'espace client (rien n'est supprimé)
  // Lot 51 : « Documents » = ce que le client envoie au cabinet, rangé par mois et par section
  { to: "/portal/documents", label: "Documents", icon: FileText, module: "documents", depuis: "2026-10-19", entete: "Plus" },
  // Lot 51 : « Factures » = factures, proformas et reçus envoyés par le cabinet (les autres documents : onglet de la page)
  { to: "/portal/documents-cabinet", label: "Factures", icon: FolderOpen, depuis: "2026-10-19", module: "cabinet_documents" },
  // Lot 54 : contenu utile de la semaine et formations (gratuites ou payantes)
  { to: "/portal/infos", label: "Infos", icon: Newspaper, depuis: "2026-10-20" },
  { to: "/portal/formations", label: "Formations", icon: GraduationCap , depuis: "2026-10-20" },
  { to: "/portal/historique", label: "Historique", icon: History, module: "historique" },
  // Lot 9 : logiciels, documents, applications à télécharger (toujours visible)
  { to: "/portal/outils-numeriques", label: "Outils Numériques", icon: HardDriveDownload },
  // Lot 67 : le client voit son contrat et télécharge le document joint par le cabinet (toujours visible)
  { to: "/portal/mon-contrat", label: "Mon contrat", icon: FileSignature, depuis: "2026-10-21" },
  { to: "/portal/mon-compte", label: "Mon compte", icon: UserCog },
];
// Doit rester identique à CLIENT_SPACE_ROLES côté backend (albarka_models.py).
const CLIENT_SPACE_ROLES = ["administrateur", "direction", "dg", "secretariat", "comptable", "fiscaliste", "aide_comptable", "caissier"];

// Staff menu items with the roles that grant access. `superviseur` = full access.
const STAFF_MENU = [
  // Tableau de bord du cabinet : doit rester identique à DASHBOARD_ROLES côté
  // backend (albarka_models.py). Lot 10 : plus l'Administrateur seul (il arrive
  // sur « Personnels ») ni le Caissier seul (il arrive sur la Caisse).
  { to: "/admin", label: "Tableau de bord", icon: LayoutDashboard, end: true,
    roles: ["superviseur", "direction", "secretariat", "fiscaliste", "comptable", "aide_comptable", "rh"] },
  // Lot 139 : visas du DG et suivi par le collaborateur de ses propres traitements
  { to: "/admin/visas", label: "Visas", icon: ClipboardCheck, dgOuSuper: true, badgeKey: "visas_en_attente", depuis: "2026-12-28" },
  { to: "/admin/mes-visas", label: "Mes Visas", icon: ClipboardCheck, suiviSeul: true, depuis: "2026-12-28" },
  { to: "/admin/clients", label: "Clients", icon: Users,
    roles: ["superviseur", "direction", "administrateur", "secretariat"] },
  // Lot 78 : « Contrats clients » juste sous « Clients »
  { to: "/admin/contrats", label: "Contrats clients", icon: FileSignature,
    roles: ["superviseur", "direction", "administrateur", "secretariat"] },
  // Lot 110 : menu « Contacts Clients » dépliable : Gestion des contacts (l'ancien menu « Contacts »), Fonctions, Parcours
  { to: "/admin/contacts", label: "Gestion des contacts", icon: Contact, groupe: "contacts_clients",
    roles: ["superviseur", "direction", "secretariat", "comptable", "fiscaliste"] },
  { to: "/admin/staff", label: "Personnels", icon: UserCog,
    roles: ["superviseur", "direction", "administrateur"] },
  { to: "/admin/documents", label: "Pièces", icon: FileText,
    roles: ["superviseur", "direction", "secretariat", "fiscaliste", "comptable", "aide_comptable", "rh"] },
  // Lot 53 : demandes de services reçues (clients et visiteurs)
  { to: "/admin/demandes", label: "Demandes de services", depuis: "2026-10-20", icon: Inbox,
    roles: ["superviseur", "direction", "secretariat", "fiscaliste", "comptable", "aide_comptable", "rh"] },
  // Lot 54 : publier les infos de la semaine et les formations
  { to: "/admin/contenus", label: "Infos & formations", depuis: "2026-10-20", icon: GraduationCap,
    roles: ["superviseur", "direction", "secretariat", "administrateur"] },
  { to: "/admin/missions", label: "Missions", icon: Briefcase,
    roles: ["superviseur", "direction", "secretariat", "fiscaliste", "comptable", "aide_comptable"] },
  // Lot 7 : ordres / avis de mission, courriers… rédigés comme dans Word, modèles à variables
  { to: "/admin/modeles", label: "Documents & modèles", icon: FilePen,
    roles: ["superviseur", "direction", "administrateur", "secretariat", "fiscaliste", "comptable", "aide_comptable", "rh"] },
  // Lot 18 : menu dépliable « Traitements » (Fiscal, Comptable, RH) — chaque collaborateur voit les sous-menus de son rôle
  ...TRAITEMENTS.map((t) => ({ to: `/admin/traitements/${t.cle}`, label: t.label, roles: t.roles, groupe: "traitements",
    icon: { fiscal: Landmark, comptable: Calculator, rh: UsersRound }[t.cle] })),
  { to: "/admin/echeances", label: "Échéances fiscales", icon: Scale,
    roles: ["superviseur", "direction", "secretariat", "fiscaliste", "comptable"] },
  { to: "/admin/paie", label: "Paie & RH", icon: Wallet,
    roles: ["superviseur", "direction", "administrateur", "rh"] },
  { to: "/admin/rapports", label: "Rapports client", icon: ClipboardList, end: true, // end : pas surligné sur « Rapports en masse »
    roles: ["superviseur", "direction", "secretariat", "comptable", "fiscaliste"] },
  { to: "/admin/rapports/bulk", label: "Rapports en masse", icon: Zap,
    roles: ["superviseur", "direction", "comptable", "fiscaliste"] },
  // Caisse : le Caissier y accède aussi (seul habilité à encaisser / délivrer un reçu).
  { to: "/admin/caisse", label: "Caisse", icon: Receipt,
    roles: ["superviseur", "direction", "administrateur", "comptable", "secretariat", "caissier"] },
  // Réservé au rôle "caissier" — masqué pour tous les autres, y compris les
  // rôles Caisse ci-dessus (paiements mobile money, distinct de la caisse
  // manuelle). Le passe-droit "superviseur" standard reste appliqué.
  { to: "/admin/paiements", label: "Paiements", icon: CreditCard, roles: PAYMENTS_ROLES },
  // Formulaires : visible UNIQUEMENT pour les collaborateurs ayant coché le
  // rôle « Formulaires » dans leur fiche (plus le superviseur, passe-droit standard).
  { to: "/admin/forms", label: "Formulaires", icon: ClipboardCheck, roles: FORMS_ROLES },
  // Déposer des documents faits hors du portail dans l'espace d'un client
  { to: "/admin/espace-client", label: "Dépôt espace client", icon: FolderUp, roles: CLIENT_SPACE_ROLES },
  { to: "/admin/comptabilite", label: "Comptabilité OHADA", icon: BookOpen,
    roles: ["superviseur", "direction", "administrateur", "comptable", "aide_comptable", "fiscaliste"] },
  { to: "/admin/messagerie", label: "Diffusion", icon: Send, badgeKey: "diffusion_new",
    roles: ["superviseur", "direction", "administrateur", "communication"] },
  { to: "/admin/whatsapp", label: "WhatsApp", icon: MessageCircle, badgeKey: "wa_unread",
    roles: ["superviseur", "direction", "administrateur", "communication"] },
  { to: "/admin/archives", label: "Archives", icon: Archive,
    roles: ["superviseur", "direction", "administrateur", "secretariat", "fiscaliste", "comptable"] },
  { to: "/admin/logs", label: "Journal plateforme", icon: ScrollText,
    roles: ["superviseur", "direction", "administrateur"] },
  // Paramètres : Superviseur uniquement (SETTINGS_ROLES côté backend)
  { to: "/admin/settings", label: "Paramètres", icon: Settings, roles: ["superviseur"] },
  // Lot 9 : gestion des outils + historique des téléchargements — compte
  // admin du portail UNIQUEMENT (ni le Superviseur ni la Direction).
  { to: "/admin/outils-numeriques/gestion", label: "Gestion des outils", icon: SlidersHorizontal, superAdminOnly: true },
  // Lot 13.2 : sauvegardes de la base — compte admin du portail UNIQUEMENT
  { to: "/admin/sauvegardes", label: "Sauvegardes", icon: DatabaseBackup, superAdminOnly: true },
  // Lots 124 et 125 : configurateur de coûts des missions de terrain — consultation pour le compte admin du portail et le DG UNIQUEMENT (lot 127 : la saisie est dans Paramètres)
  { to: "/admin/configurateur-couts", label: "Configurateur de coûts", icon: Calculator, adminPortailOuDg: true, depuis: "2026-12-15" },
  // Lot 9 : outils à télécharger, pour tout collaborateur
  { to: "/admin/outils-numeriques", label: "Outils Numériques", icon: HardDriveDownload, end: true, alwaysAllowed: true },
  // Lot 89 : enrôlement des empreintes digitales — DG uniquement (fonction activée par le super-admin)
  { to: "/admin/empreintes", label: "Empreintes digitales", icon: Fingerprint, dgOnly: true, depuis: "2026-11-13" },
  // Lot 100 : fonctions des contacts (profils d'accès) — DG et super-admin seulement
  { to: "/admin/journal-contacts", label: "Parcours", icon: History, dgOuSuper: true, depuis: "2026-11-14", groupe: "contacts_clients" },   // lot 105 : journal des contacts des clients
  { to: "/admin/fonctions-contacts", label: "Fonctions", icon: Briefcase, dgOuSuper: true, depuis: "2026-11-14", groupe: "contacts_clients" },
  // Lot 92 : demandes de corrections / nouveautés à SAWALI — DG, Direction, Secrétariat (mêmes droits ; le DG hérite de la Direction)
  { to: "/admin/demandes-sawali", label: "Demandes à SAWALI", icon: Send, roles: ["direction", "secretariat"], depuis: "2026-11-13", badgeKey: "demandes_sawali_maj" },   // lot 108 : pastille = demandes mises à jour par SAWALI
  // Lot 90 : frais des services web, rappelés au DG (configurés par le super-admin) — DG uniquement
  { to: "/admin/services-web", label: "Mes Services Web", icon: Globe, servicesWeb: true, depuis: "2026-11-13" },
  // Accessible à TOUT collaborateur, quel que soit son rôle (alwaysAllowed) —
  // voir allowedFor() ci-dessous.
  { to: "/admin/mon-compte", label: "Mon compte", icon: UserCog, alwaysAllowed: true },
];

// Doit rester identique à ADMIN_ACCOUNT_EMAIL côté backend (albarka_models.py)
const ADMIN_ACCOUNT_EMAIL = "admin@sawalismartsystems.com";

// Lot 22 : lien du menu → code du service qui peut être suspendu (contrat SAWALI échu, services cochés dans SAWALI).
// Le lien reste visible mais grisé ; le serveur répond de toute façon « Service suspendu… » (423).
const SERVICE_DU_LIEN = {
  "/admin/rapports": "cr", "/admin/rapports/bulk": "cr", "/admin/whatsapp": "conversations_wa",
  "/admin/modeles": "modeles", "/admin/paie": "paie", "/admin/forms": "formulaires",
  "/admin/espace-client": "espace_client", "/admin/comptabilite": "compta",
  "/portal/formulaires": "formulaires", "/portal/documents-cabinet": "espace_client",
};

// Menu « nouveau » (règle ALBARKA, confirmée le 14/11/2026 : « on garde les étoiles, 7 jours ») : un lien porte
// `depuis: "AAAA-MM-JJ"` (date de sa mise en ligne). Pendant 7 jours il affiche une petite étoile 🌟 ; ensuite elle disparaît
// toute seule. À renseigner pour TOUTE nouvelle option visible de la barre latérale (sinon aucune étoile ne s'affiche).
const JOURS_NOUVEAU = 7;
export function estNouveau(link, maintenant = Date.now()) {
  if (!link.depuis) return false;
  const age = maintenant - new Date(`${link.depuis}T00:00:00`).getTime();
  // Une date `depuis` à venir (erreur de saisie, décalage d'horloge) compte comme « nouveau » : jamais d'étoile perdue
  return age < JOURS_NOUVEAU * 24 * 3600 * 1000;
}

function allowedFor(link, roles, email = "") {
  // Lot 89 : réservé au DG (ni le super-admin, ni la Direction)
  if (link.dgOnly) return roles.includes("dg");
  // Lot 100 : réservé au DG ET au super-admin
  if (link.dgOuSuper) return roles.includes("dg") || roles.includes("superviseur");
  // Lot 125 : réservé au compte admin du portail ET au DG (ni superviseur, ni Direction)
  if (link.adminPortailOuDg) return (email || "").toLowerCase() === ADMIN_ACCOUNT_EMAIL || roles.includes("dg");
  // Réservé au compte admin du portail, quel que soit le rôle
  if (link.superAdminOnly) return (email || "").toLowerCase() === ADMIN_ACCOUNT_EMAIL;
  if (link.alwaysAllowed) return true;
  if (roles.includes("superviseur")) return true;
  // La DG a les mêmes liens que la Direction (droits identiques côté serveur)
  const effective = roles.includes("dg") ? [...roles, "direction"] : roles;
  return (link.roles || []).some((r) => effective.includes(r));
}

export default function PortalLayout({ admin = false }) {
  const { user, logout } = useAuth();
  // Keep-alive : signale au cabinet que ce compte (client ou collaborateur) est connecté
  usePresenceHeartbeat(!!user);
  const [openSidebar, setOpenSidebar] = useState(false);
  // Lot 120.4 : à la connexion de tout collaborateur (jamais d'un client), le serveur relit en arrière-plan les statuts et le planning des demandes chez SAWALI
  useEffect(() => { if (admin) apiClient.post("/demandes-sawali/relire-connexion").catch(() => {}); }, [admin]);
  const [rappelsFinis, setRappelsFinis] = useState(false);   // lot 120.3 : « Du nouveau chez SAWALI » s'ouvre APRÈS le rappel des services web
  // Lot 34 : numéro WhatsApp du cabinet affiché dans l'en-tête (mis en forme « +226 73 37 48 48 »)
  const [numeroCabinet, setNumeroCabinet] = useState("");
  useEffect(() => {
    if (!admin || !user) return;
    apiClient.get("/whatsapp/numero-cabinet").then(({ data }) => {
      const n = (data?.numero || "").replace(/\s+/g, "");
      setNumeroCabinet(/^\+226\d{8}$/.test(n) ? n.replace(/^(\+226)(\d{2})(\d{2})(\d{2})(\d{2})$/, "$1 $2 $3 $4 $5") : (data?.numero || ""));
    }).catch(() => {});
    // eslint-disable-next-line
  }, [admin, !!user]);
  const navigate = useNavigate();
  const location = useLocation();
  const roles = user?.roles || [];
  // Lot 22 : services suspendus en ce moment ({code: libellé}), pour griser les liens concernés
  const [suspendus, setSuspendus] = useState({});
  useEffect(() => {
    if (!user) return;
    apiClient.get("/services-suspendus")
      .then(({ data }) => setSuspendus(Object.fromEntries((data.services || []).map((s) => [s.code, s.libelle]))))
      .catch(() => {});
  }, [user]);
  // Adresse désignée par admin pour créer des accès temporaires : elle voit
  // « Personnels » (où se trouve le bouton), même sans le rôle Direction.
  const [canIssueTokens, setCanIssueTokens] = useState(false);
  useEffect(() => {
    if (!admin) return;
    apiClient.get("/access/me").then(({ data }) => setCanIssueTokens(!!data.can_issue_tokens)).catch(() => {});
  }, [admin]);
  // Lot 93.1 : « Mes Services Web » est dans le menu du DG et des rôles que le super-admin a autorisés (consultation seule)
  const [accesServicesWeb, setAccesServicesWeb] = useState(false);
  useEffect(() => {
    if (!admin) return;
    apiClient.get("/me/services-web/acces").then(({ data }) => setAccesServicesWeb(!!data.consultation)).catch(() => {});
  }, [admin]);
  const links = admin
    ? STAFF_MENU.filter((l) => (l.suiviSeul ? !!user?.suivi_restreint : l.servicesWeb ? (roles.includes("dg") || accesServicesWeb) : allowedFor(l, roles, user?.email)) || (canIssueTokens && l.to === "/admin/staff"))
    // Espace client : seuls les modules ouverts par le cabinet (aucun réglage = tous)
    // Un CONTACT du client (lots 100-104) ne gère pas le compte du client : « Mon compte » ne lui est pas proposé
    : CLIENT_LINKS.filter((l) => (!l.module || !Array.isArray(user?.portal_modules) || user.portal_modules.includes(l.module)) && !(user?.contact_nom && l.to === "/portal/mon-compte"));
  // Rôle sans « Tableau de bord » dans son menu (ex. Administrateur, Caissier,
  // Communication, Formulaires) : à l'arrivée sur /admin, on ouvre sa page
  // d'accueil — « Personnels » s'il gère le personnel (Administrateur), sinon
  // son premier lien autorisé (la Caisse pour le Caissier).
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const leaveDashboard = admin && path === "/admin" && links.length > 0 && !links.some((l) => l.to === "/admin");
  // Espace client : page d'un module fermé par le cabinet (adresse tapée ou
  // ancien favori) → retour au tableau de bord du client.
  const closedModulePage = !admin && CLIENT_LINKS.some((l) => l.module && l.to === path && !links.includes(l));
  useEffect(() => {
    if (leaveDashboard) {
      const home = links.find((l) => l.to === "/admin/staff" && allowedFor(l, roles, user?.email)) || links[0];
      navigate(home.to, { replace: true });
    } else if (closedModulePage) {
      navigate("/portal", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaveDashboard, closedModulePage]);
  const canUsePayments = roles.includes("superviseur") || roles.some((r) => PAYMENTS_ROLES.includes(r));

  // Badges non-lus (WhatsApp/Diffusion) affichés à côté du lien correspondant
  // dans le menu — voir albarka_badges.py. Uniquement côté staff (admin).
  const [badges, setBadges] = useState({});
  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    const refresh = () => {
      apiClient.get("/me/badges").then(({ data }) => { if (!cancelled) setBadges(data); }).catch(() => {});
    };
    refresh();
    const id = setInterval(refresh, BADGES_POLL_MS);
    return () => { cancelled = true; clearInterval(id); };
  }, [admin]);

  // Lot 62 — SON sur toutes les pages du portail : quand le nombre de messages WhatsApp non lus augmente (relevé toutes les
  // 15 s), un bip est joué — sauf sur la page WhatsApp, qui joue déjà son propre bip + notification. Réglage commun avec le
  // bouton « Alertes activées / désactivées » de la page WhatsApp. Le tout premier relevé ne sonne jamais.
  const nonLusWaRef = React.useRef(null);
  useEffect(() => {
    if (!admin || typeof badges.wa_unread !== "number") return;
    const avant = nonLusWaRef.current;
    nonLusWaRef.current = badges.wa_unread;
    if (avant !== null && badges.wa_unread > avant && sonActif() && !location.pathname.startsWith("/admin/whatsapp")) jouerBip();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [badges.wa_unread]);

  const markSeen = (page) => {
    apiClient.post("/me/badges/mark-seen", { page }).catch(() => {});
    setBadges((b) => ({ ...b, [{ diffusion: "diffusion_new", demandes_sawali: "demandes_sawali_maj" }[page] || page]: 0 }));
  };

  // Thème « portail » (design SAWALI) : classe sur <body> pour couvrir aussi
  // les fenêtres rendues hors de la page ; retirée en quittant le portail.
  useEffect(() => {
    document.body.classList.add("portal-ui");
    return () => document.body.classList.remove("portal-ui");
  }, []);

  // Lot 18 — groupe dépliable « Traitements » (comme les menus dépliables de SAWALI) : ouvert d'office quand la page
  // affichée en fait partie, sinon il garde le dernier choix (navigateur)
  const [rolesOuverts, setRolesOuverts] = useState(false);   // boîte des rôles : repliée par défaut
  const [contactsOuvert, setContactsOuvert] = useState(false);   // lot 110 : « Contacts Clients » replié au lancement
  const [traitementsOuvert, setTraitementsOuvert] = useState(() => {
    try { return localStorage.getItem("albarka.menu.traitements") === "1"; } catch { return false; }
  });
  const basculerTraitements = () => setTraitementsOuvert((avant) => {
    try { localStorage.setItem("albarka.menu.traitements", avant ? "0" : "1"); } catch { /* ignore */ }
    return !avant;
  });

  const handleLogout = async () => {
    await sendOffline(); // hors ligne tout de suite, avant de perdre le jeton
    logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside
        data-testid="portal-sidebar"
        // La hauteur n'est plus donnée par une unité vh/dvh (peu fiable selon les
        // navigateurs mobiles : sur certains, la sidebar restait plus courte que la
        // fenêtre visible réelle, laissant un espace en bas). En `fixed` (mobile),
        // `top-0 bottom-0` ancre le bloc directement aux deux bords de l'écran —
        // exactement comme le voile de fond `fixed inset-0` juste en dessous, qui
        // lui s'affichait déjà correctement — donc la hauteur est déduite par le
        // navigateur, sans dépendre d'aucune unité de viewport. En `md:sticky`
        // (desktop), on revient à `h-screen`, sans le souci de barre d'adresse
        // mobile qui rétrécit/agrandit la fenêtre visible.
        className={`fixed md:sticky top-0 bottom-0 md:bottom-auto md:h-screen z-40 w-64 min-w-[16rem] max-w-[16rem] bg-[#0B1912] text-white flex-shrink-0 flex flex-col transition-transform md:translate-x-0 ${
          openSidebar ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Barre jaune : date/heure en temps réel à gauche, n° de version à droite */}
        <SidebarInfoBar />
        <div className="px-5 py-6 border-b border-white/10 flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#0F6B4A] to-[#E5A24B] flex items-center justify-center">
            <Sprout className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="font-display text-lg leading-tight">ALBARKA</div>
            <div className="text-[10px] uppercase tracking-widest text-white/50">
              {admin ? "Cabinet" : "Espace client"}
            </div>
          </div>
        </div>
        {/* flex-1 + min-h-0 (au lieu d'un max-h calculé en dur) : le menu prend
            exactement l'espace restant, quelle que soit la hauteur réelle du
            bloc utilisateur ci-dessous — un compte cumulant beaucoup de rôles
            (les badges passent sur plusieurs lignes) ne fait plus recouvrir
            les derniers liens (ex. "Paramètres") par ce bloc, qui était
            positionné en `absolute` par-dessus le menu. */}
        <nav className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1 [scrollbar-gutter:stable]">
          {links.filter((l) => l.to !== "/admin/settings").map((link, index) => {
            const count = link.badgeKey ? badges[link.badgeKey] : 0;
            // Lot 18 : les liens du groupe « Traitements » sont dessinés sous un seul titre dépliable,
            // à la place du premier d'entre eux (les suivants sont sautés ici)
            const G = {
              traitements: { libelle: "Traitements", Icone: Layers, ouvert: traitementsOuvert, basculer: basculerTraitements, id: "traitements" },
              contacts_clients: { libelle: "Contacts Clients", Icone: Contact, ouvert: contactsOuvert, basculer: () => setContactsOuvert((v) => !v), id: "contacts-clients" },   // lot 110
            }[link.groupe];
            if (G) {
              if (links.findIndex((l) => l.groupe === link.groupe) !== index) return null;
              const enfants = links.filter((l) => l.groupe === link.groupe);
              const actif = enfants.some((e) => location.pathname.startsWith(e.to));
              const ouvert = G.ouvert || actif;
              return (
                <div key={`groupe-${G.id}`} data-testid={`sidebar-groupe-${G.id}`}>
                  <button type="button" onClick={G.basculer} aria-expanded={ouvert}
                    className={`albarka-sidebar-link w-full ${actif && !ouvert ? "active" : ""}`}
                    title={ouvert ? `Replier le menu ${titreMenu(G.libelle)}` : `Déplier le menu ${titreMenu(G.libelle)}`}>
                    <G.Icone className="w-4 h-4" />
                    <span className="flex-1 text-left">{titreMenu(G.libelle)}</span>
                    <span className="text-[10px] text-white/50">{enfants.length}</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${ouvert ? "rotate-180" : ""}`} />
                  </button>
                  {ouvert && (
                    <div className="ml-3 mt-1 space-y-1 border-l border-white/10 pl-2">
                      {enfants.map((e) => (
                        <NavLink key={e.to} to={e.to} onClick={() => setOpenSidebar(false)}
                          className={({ isActive }) => `albarka-sidebar-link ${isActive ? "active" : ""}`}
                          data-testid={`sidebar-link-${G.id}-${e.to.split("/").pop()}`}>
                          <e.icon className="w-4 h-4" />
                          <span className="flex-1">{titreMenu(e.label, e.casseLibre)}</span>
                          {estNouveau(e) && <span className="text-[11px] leading-none" title="Nouveau (moins d'une semaine)" aria-label="Nouveau" data-testid="sidebar-nouveau">🌟</span>}
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            }
            // Lot 22 : lien grisé si son service est suspendu
            const suspendu = suspendus[SERVICE_DU_LIEN[link.to]];
            return (
            <React.Fragment key={link.to}>
            {/* Lot 72 : titre du groupe « Plus » avant le premier de ses liens */}
            {link.entete && <div className="px-3 pt-4 pb-1 text-[10px] uppercase tracking-widest text-white/40" data-testid="sidebar-entete-plus">{link.entete}</div>}
            <NavLink
              to={link.to}
              end={link.end}
              title={suspendu ? `Service suspendu (contrat SAWALI échu) : ${suspendu}` : undefined}
              className={({ isActive }) => `albarka-sidebar-link ${isActive ? "active" : ""} ${suspendu ? "opacity-50" : ""}`}
              onClick={() => {
                setOpenSidebar(false);
                if (link.badgeKey === "diffusion_new") markSeen("diffusion");
                if (link.badgeKey === "demandes_sawali_maj") markSeen("demandes_sawali");
              }}
              data-testid={`sidebar-link-${link.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            >
              <link.icon className="w-4 h-4" />
              <span className="flex-1">{titreMenu(link.label, link.casseLibre)}</span>
              {estNouveau(link) && <span className="text-[11px] leading-none" title="Nouveau (moins d'une semaine)" aria-label="Nouveau" data-testid="sidebar-nouveau">🌟</span>}
              {suspendu && <span className="text-[10px]" aria-label="suspendu">⛔</span>}
              {!!count && (
                <span
                  className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold flex items-center justify-center"
                  data-testid={`sidebar-badge-${link.badgeKey}`}
                >
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </NavLink>
            </React.Fragment>
            );
          })}
        </nav>
        <div className="shrink-0 p-4 border-t border-white/10 bg-[#0B1912]">
          {/* Nom affiché + engrenage « Paramètres » à sa droite (libère une ligne du menu) */}
          <div className="flex items-center gap-2 mb-1">
            <div className="text-xs text-white/70 truncate font-medium flex-1" title={user?.contact_nom ? `${user.contact_nom} (${user.contact_fonction}) pour ${user.full_name}` : undefined}>{user?.contact_nom ? `${user.contact_nom} · pour ${user.full_name}` : user?.full_name}</div>
            {admin && links.some((l) => l.to === "/admin/settings") && (
              <NavLink to="/admin/settings" onClick={() => setOpenSidebar(false)} title="Paramètres" aria-label="Paramètres"
                className={({ isActive }) => `shrink-0 p-1.5 rounded-md hover:bg-white/10 ${isActive ? "bg-white/15 text-[#E5A24B]" : "text-white/70"}`}
                data-testid="sidebar-link-paramètres">
                <Settings className="w-4 h-4" />
              </NavLink>
            )}
          </div>
          {/* Rôles de l'utilisateur : boîte dépliable, repliée par défaut */}
          {!!(user?.roles || []).length && (
            <div className="mb-2" data-testid="sidebar-roles">
              <button type="button" onClick={() => setRolesOuverts((v) => !v)} aria-expanded={rolesOuverts}
                className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-white/50 hover:text-white/80"
                data-testid="sidebar-roles-bascule">
                <ChevronDown className={`w-3 h-3 transition-transform ${rolesOuverts ? "rotate-180" : ""}`} />
                Rôles ({(user?.roles || []).length})
              </button>
              {rolesOuverts && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {(user?.roles || []).map((r) => (
                    <span key={r} className="text-[9px] uppercase tracking-wider bg-white/10 text-[#E5A24B] px-1.5 py-0.5 rounded" data-testid={`role-badge-${r}`}>
                      {r.replace("_", " ")}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          {user?.last_login && (
            <div
              className="text-[10px] text-white/50 mb-2 leading-tight"
              data-testid="sidebar-last-login"
            >
              {/* Libellé clarifié (16/10/2026) : il s'agit de la connexion de CE compte, pas d'un déploiement du site */}
              Votre dernière connexion (compte) :{" "}
              {new Date(user.last_login).toLocaleString("fr-FR", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
          )}
          {/* Application Android : installer le portail (masqué si déjà installé) */}
          <InstallerApplication sombre className="w-full mb-2" testId="sidebar-installer" />
          <Button
            variant="outline"
            size="sm"
            onClick={handleLogout}
            className="w-full border-white/20 text-white bg-transparent hover:bg-white/10 hover:text-[#E5A24B]"
            data-testid="logout-btn"
          >
            <LogOut className="w-4 h-4 mr-2" />
            Déconnexion
          </Button>
        </div>
      </aside>

      {openSidebar && (
        <div
          className="md:hidden fixed inset-0 bg-black/50 z-30"
          onClick={() => setOpenSidebar(false)}
        />
      )}

      {/* Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-[hsl(var(--border))]">
          {/* Lot 44 : alerte / incident du super-admin (image à gauche) et déconnexion programmée */}
          <BandeauAlerte />
          <MaintenancePortail />
          {/* Lot 22.1 : bandeau du contrat SAWALI pour le DG, tout en haut de la zone de droite (hors barre latérale),
              dans l'en-tête fixe : il reste visible même quand on fait défiler la page */}
          {admin && <BandeauContrat />}
          <div className="flex items-center justify-between px-5 py-3 md:px-8">
            <div className="flex items-center gap-3">
              <button
                className="md:hidden p-2 rounded-lg hover:bg-black/5"
                onClick={() => setOpenSidebar((v) => !v)}
                aria-label="Menu"
                data-testid="topbar-menu-toggle"
              >
                {openSidebar ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
              <div>
                <div className="text-[11px] uppercase tracking-widest text-muted-foreground">
                  Portail
                </div>
                <div className="font-display text-lg text-foreground">
                  {admin ? "Cabinet ALBARKA" : "Bienvenue"}
                </div>
                {/* Lot 34 : numéro WhatsApp du cabinet, sous son nom (côté cabinet seulement ; rien s'il n'est pas renseigné) */}
                {admin && numeroCabinet && (
                  <div className="text-xs text-muted-foreground" data-testid="topbar-numero-whatsapp">WhatsApp {numeroCabinet}</div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3">
              {/* État de la connexion au serveur, toujours visible dans l'en-tête fixe */}
              <EtatServeur className="hidden md:flex mr-3" />
              {/* Lot 23 : pictogramme « Assistance » → discussion avec le support SAWALI, pour tout utilisateur
                  connecté (cabinet et espace client) ; caché si ALBARKA n'est pas relié à SAWALI */}
              <SupportSawali />
              <div className="hidden sm:block text-right">
                <div className="text-sm font-medium text-foreground">{user?.contact_nom ? `${user.contact_nom} (pour ${user.full_name})` : user?.full_name}</div>
                {user?.company && (
                  <div className="text-[11px] text-muted-foreground">{user.company}</div>
                )}
              </div>
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#0F6B4A] to-[#E5A24B] flex items-center justify-center text-white font-semibold">
                {user?.full_name?.[0] || "?"}
              </div>
            </div>
          </div>
        </header>
        <main className="flex-1 p-5 md:p-8 max-w-7xl w-full mx-auto">
          {/* Rien n'est affiché (ni chargé) pendant la redirection ci-dessus :
              le tableau de bord ne s'ouvre pas, même un instant. */}
          {!leaveDashboard && !closedModulePage && <Outlet />}
          {/* Lot 90 : fenêtre de rappel des services web — DG seul */}
          {admin && (user?.roles || []).includes("dg") && <RappelsServicesWeb onFini={() => setRappelsFinis(true)} />}
          {/* Lot 117 : nouveaux paiements reçus et réponses de SAWALI à ses demandes — DG seul */}
          {admin && (user?.roles || []).includes("dg") && <InfosConnexionDG actif={rappelsFinis} />}
        </main>
      </div>
      {/* Chat interne — strictement réservé aux collaborateurs, jamais aux clients */}
      {admin && <ChatBubble />}
      {/* Déconnexion automatique après inactivité (sauf tâche en cours) */}
      <AutoLogoutGate />
      {/* Bulle Paiements — accès rapide à un lien PawaPay, réservée au rôle caissier */}
      {admin && canUsePayments && <PaymentBubble />}
    </div>
  );
}
