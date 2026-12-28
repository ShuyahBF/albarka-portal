import React, { useEffect } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";

import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import AdminTraitement from "@/pages/admin/AdminTraitement";   // lot 18 : menu « Traitements »
import ProtectedRoute from "@/components/ProtectedRoute";
import PortalLayout from "@/components/PortalLayout";
import NouvelleVersionBandeau from "@/components/NouvelleVersionBandeau";   // lot 63 : « nouvelle version disponible »
import BandeauVoirEnTantQue from "@/components/BandeauVoirEnTantQue";   // lot 139
import AdminVisas from "@/pages/admin/AdminVisas";   // lot 139

// Public
import Home from "@/pages/public/Home";
import Missions from "@/pages/public/Missions";
import Confidentialite from "@/pages/public/Confidentialite";
import Conditions from "@/pages/public/Conditions";
import SuppressionDonnees from "@/pages/public/SuppressionDonnees";
import Contact from "@/pages/public/Contact";
// Remplissage d'un formulaire par lien (sans connexion)
import FillForm from "@/pages/public/FillForm";
// Page d'erreur neutre (connexion refusée par la liste blanche du personnel)
import Error404 from "@/pages/public/Error404";

// Auth
import Login from "@/pages/auth/Login";

// Portal (client)
import Dashboard from "@/pages/portal/Dashboard";
import Documents from "@/pages/portal/Documents";
import ClientMissions from "@/pages/portal/Missions";
import ClientEcheances from "@/pages/portal/Echeances";
import Historique from "@/pages/portal/Historique";
import MyAccount from "@/pages/portal/MyAccount";
import MonContrat from "@/pages/portal/MonContrat";   // lot 67 : le client voit et télécharge son contrat
import MyForms from "@/pages/portal/MyForms";
import CabinetDocuments from "@/pages/portal/CabinetDocuments";
import Demandes from "@/pages/portal/Demandes";                       // lot 53
import AdminDemandes from "@/pages/admin/AdminDemandes";               // lot 53
import DemandeService from "@/pages/public/DemandeService";           // lot 53
import Infos from "@/pages/portal/Infos";                               // lot 54
import Formations from "@/pages/portal/Formations";                     // lot 54
import AdminContenus from "@/pages/admin/AdminContenus";               // lot 54
// Lot 9 : Outils Numériques (clients et personnel)
import OutilsNumeriques from "@/pages/portal/OutilsNumeriques";
import DocumentsParCategorie from "@/pages/portal/DocumentsParCategorie";   // lot 72 : Rapports, Ordres de mission
import Domaine from "@/pages/portal/Domaine";                               // lot 72 : Comptabilité, Fiscalité, Ressources humaines

// Admin (staff)
import AdminClients from "@/pages/admin/AdminClients";
import AdminStaff from "@/pages/admin/AdminStaff";
import AdminClientDetail from "@/pages/admin/AdminClientDetail";
import AdminReports from "@/pages/admin/AdminReports";
import AdminSettings from "@/pages/admin/AdminSettings";
import AdminEmpreintes from "@/pages/admin/AdminEmpreintes";   // lot 89
import MesServicesWeb from "@/pages/admin/MesServicesWeb";   // lot 90
import DemandesSawali from "@/pages/admin/DemandesSawali";   // lot 92
import AdminContacts from "@/pages/admin/AdminContacts";
import AdminFonctionsContacts from "@/pages/admin/AdminFonctionsContacts";   // lot 100
import AdminJournalContacts from "@/pages/admin/AdminJournalContacts";   // lot 105
import AdminContracts from "@/pages/admin/AdminContracts";
import AdminBilling from "@/pages/admin/AdminBilling";
import AdminPayments from "@/pages/admin/AdminPayments";
import AdminHR from "@/pages/admin/AdminHR";
import AdminAccounting from "@/pages/admin/AdminAccounting";
import AdminBulkReports from "@/pages/admin/AdminBulkReports";
import { AdminArchives, AdminMessaging, AdminPlatformLogs } from "@/pages/admin/AdminPhaseC";
import AdminWhatsAppConversations from "@/pages/admin/AdminWhatsAppConversations";
import AdminWhatsAppStats from "@/pages/admin/AdminWhatsAppStats";
import { AdminFormsLibrary, AdminFormDetail } from "@/pages/admin/AdminForms";
import AdminClientSpace from "@/pages/admin/AdminClientSpace";
import AdminTemplates from "@/pages/admin/AdminTemplates";
import AdminOutilsNumeriques from "@/pages/admin/AdminOutilsNumeriques";
import AdminSauvegardes from "@/pages/admin/AdminSauvegardes";
import ConfigurateurCouts from "@/pages/admin/ConfigurateurCouts";   // lots 124 et 125 : configurateur de coûts (compte admin du portail et DG)
import VerifyDocument from "@/pages/public/VerifyDocument";
import { AdminDashboard, AdminDocuments, AdminMissions, AdminEcheances } from "@/pages/admin/AdminShared";

function RootRedirect() {
  const { user, loading, isStaff } = useAuth();
  if (loading) return null;
  if (!user) return <Home />;
  return <Navigate to={isStaff ? "/admin" : "/portal"} replace />;
}

function App() {
  useEffect(() => {
    const APP_TITLE = "ALBARKA Consulting BF";
    document.title = APP_TITLE;
    // Re-assert the title if any external script rewrites it (Emergent injects at runtime).
    const observer = new MutationObserver(() => {
      if (document.title !== APP_TITLE) document.title = APP_TITLE;
    });
    const titleEl = document.querySelector("title");
    if (titleEl) observer.observe(titleEl, { childList: true });
    return () => observer.disconnect();
  }, []);
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster richColors position="top-right" />
        <NouvelleVersionBandeau />
        <BandeauVoirEnTantQue />
        <Routes>
          {/* Public */}
          <Route path="/" element={<RootRedirect />} />
          <Route path="/missions" element={<Missions />} />
          <Route path="/services" element={<Missions />} />
          <Route path="/contact" element={<Contact />} />
          {/* Lot 53 : demande de service sans connexion (accueil ou lien WhatsApp) */}
          <Route path="/demande-service" element={<DemandeService />} />
          {/* Politique de confidentialité : page publique (adresse demandée par Meta pour l'application WhatsApp) */}
          <Route path="/confidentialite" element={<Confidentialite />} />
          <Route path="/politique-de-confidentialite" element={<Confidentialite />} />
          {/* Conditions de service : page publique (adresse demandée par Meta) */}
          <Route path="/conditions" element={<Conditions />} />
          <Route path="/conditions-de-service" element={<Conditions />} />
          {/* Instructions de suppression des données : page publique (adresse demandée par Meta) */}
          <Route path="/suppression-donnees" element={<SuppressionDonnees />} />
          <Route path="/login" element={<Login />} />
          {/* Formulaire à remplir via un lien reçu ou partagé — public, sans connexion */}
          <Route path="/f/:token" element={<FillForm />} />
          {/* Lot 7 : page ouverte par le QR code imprimé sur les documents */}
          <Route path="/verifier/:token" element={<VerifyDocument />} />
          <Route path="/erreur-404" element={<Error404 />} />

          {/* Client portal */}
          <Route path="/portal" element={<ProtectedRoute><PortalLayout admin={false} /></ProtectedRoute>}>
            <Route index element={<Dashboard />} />
            <Route path="documents" element={<Documents />} />
            <Route path="missions" element={<ClientMissions />} />
            <Route path="echeances" element={<ClientEcheances />} />
            <Route path="historique" element={<Historique />} />
            <Route path="formulaires" element={<MyForms />} />
            <Route path="documents-cabinet" element={<CabinetDocuments />} />
            <Route path="demandes" element={<Demandes />} />
            <Route path="infos" element={<Infos />} />
            <Route path="formations" element={<Formations />} />
            <Route path="outils-numeriques" element={<OutilsNumeriques />} />
            <Route path="rapports" element={<DocumentsParCategorie categorie="rapport" />} />
            <Route path="ordres-mission" element={<DocumentsParCategorie categorie="ordre_mission" />} />
            <Route path="comptabilite" element={<Domaine domaine="comptabilite" />} />
            <Route path="fiscalite" element={<Domaine domaine="fiscalite" />} />
            <Route path="ressources-humaines" element={<Domaine domaine="rh" />} />
            <Route path="mon-contrat" element={<MonContrat />} />
            <Route path="mon-compte" element={<MyAccount />} />
          </Route>

          {/* Admin */}
          <Route path="/admin" element={<ProtectedRoute staffOnly><PortalLayout admin /></ProtectedRoute>}>
            <Route index element={<AdminDashboard />} />
            <Route path="visas" element={<AdminVisas />} />
            <Route path="mes-visas" element={<AdminVisas mes />} />
            <Route path="clients" element={<AdminClients />} />
            <Route path="clients/:id" element={<AdminClientDetail />} />
            <Route path="contacts" element={<AdminContacts />} />
            <Route path="fonctions-contacts" element={<AdminFonctionsContacts />} />
            <Route path="journal-contacts" element={<AdminJournalContacts />} />
            <Route path="staff" element={<AdminStaff />} />
            <Route path="documents" element={<AdminDocuments />} />
            <Route path="missions" element={<AdminMissions />} />
            <Route path="demandes" element={<AdminDemandes />} />
            <Route path="contenus" element={<AdminContenus />} />
            <Route path="modeles" element={<AdminTemplates />} />
            <Route path="traitements/:domaine" element={<AdminTraitement />} />   {/* lot 18 : Fiscal, Comptable, RH */}
            <Route path="echeances" element={<AdminEcheances />} />
            <Route path="rapports" element={<AdminReports />} />
            <Route path="rapports/bulk" element={<AdminBulkReports />} />
            <Route path="contrats" element={<AdminContracts />} />
            <Route path="caisse" element={<AdminBilling />} />
            <Route path="paiements" element={<AdminPayments />} />
            <Route path="paie" element={<AdminHR />} />
            <Route path="archives" element={<AdminArchives />} />
            <Route path="messagerie" element={<AdminMessaging />} />
            <Route path="whatsapp" element={<AdminWhatsAppConversations />} />
            <Route path="whatsapp/stats" element={<AdminWhatsAppStats />} />
            <Route path="comptabilite" element={<AdminAccounting />} />
            {/* Formulaires (rôle « formulaires ») : bibliothèque puis fiche d'un formulaire */}
            <Route path="forms" element={<AdminFormsLibrary />} />
            <Route path="forms/:id" element={<AdminFormDetail />} />
            {/* Dépôt de documents dans l'espace d'un client (sans OCR) */}
            <Route path="espace-client" element={<AdminClientSpace />} />
            <Route path="logs" element={<AdminPlatformLogs />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="empreintes" element={<AdminEmpreintes />} />
            <Route path="services-web" element={<MesServicesWeb />} />
            <Route path="demandes-sawali" element={<DemandesSawali />} />
            {/* Lot 9 : outils à télécharger ; gestion + historique réservés au compte admin du portail */}
            <Route path="outils-numeriques" element={<OutilsNumeriques admin />} />
            <Route path="outils-numeriques/gestion" element={<AdminOutilsNumeriques />} />
            {/* Lot 13.2 : sauvegardes de la base — compte admin du portail uniquement */}
            <Route path="sauvegardes" element={<AdminSauvegardes />} />
            {/* Lots 124 et 125 : configurateur de coûts des missions de terrain — compte admin du portail et DG uniquement */}
            <Route path="configurateur-couts" element={<ConfigurateurCouts />} />
            <Route path="mon-compte" element={<MyAccount />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
