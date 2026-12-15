import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Save, Send, Building, MessageCircle, Bell, Hash, KeyRound, Image as ImageIcon,
  CreditCard, FlaskConical, CheckCircle2, XCircle, FileText,
} from "lucide-react";
import { apiClient, extractError } from "@/lib/api";
import MentionVersion from "@/components/MentionVersion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ClientDocsNotifPanel from "@/pages/admin/ClientDocsNotifPanel";
import StaffAccessPanel from "@/pages/admin/StaffAccessPanel";
import AccesConnexionPanel from "@/pages/admin/AccesConnexionPanel";   // lot 89
import ServicesWebPanel from "@/pages/admin/ServicesWebPanel";   // lot 90
import CertificatesPanel from "@/pages/admin/CertificatesPanel";
import BrandingPanel from "@/pages/admin/BrandingPanel";
import DocSettingsPanel from "@/pages/admin/DocSettingsPanel";
// Lot 14 : encaissement PI-SPI (QR de la banque imprimé sur les factures)
import PispiPanel from "@/pages/admin/PispiPanel";
import { useAuth } from "@/contexts/AuthContext";
import AlerteMaintenanceCard from "@/pages/admin/AlerteMaintenanceCard";   // lot 44
import ConfigurateurCouts from "@/pages/admin/ConfigurateurCouts";   // lot 127 : saisie du configurateur de coûts (super admin)

const FIELDS_TABS = ["cabinet", "whatsapp", "notifications", "rapports"];

import { Copy as Ico15Copy, Sparkles as Ico15Sparkles } from "lucide-react";
export default function AdminSettings() {
  const { user } = useAuth();
  // RGPD : modifiable par le Superviseur (seul à accéder aux Paramètres)
  const isAdministrateur = (user?.roles || []).includes("superviseur");
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testMode, setTestMode] = useState("modele");     // "modele" = modèle Meta hello_world ; "texte" = texte libre
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState(null);         // diagnostic renvoyé par le serveur
  const [wa_new_token, setWaNewToken] = useState("");
  const [wa_new_verify, setWaNewVerify] = useState("");   // jeton de vérification du webhook Meta (saisi ou généré, jamais relu)
  const [recaptchaNewSecret, setRecaptchaNewSecret] = useState("");
  const [pawapaySandboxNewToken, setPawapaySandboxNewToken] = useState("");
  const [pawapayProductionNewToken, setPawapayProductionNewToken] = useState("");
  // Bouton "Tester" reCAPTCHA/PawaPay — testent les valeurs SAISIES à
  // l'écran (pas nécessairement enregistrées), via /admin/settings/test/*.
  const [recaptchaTestToken, setRecaptchaTestToken] = useState(null);
  const [recaptchaTesting, setRecaptchaTesting] = useState(false);
  const [recaptchaTestResult, setRecaptchaTestResult] = useState(null); // {success, reason}
  const recaptchaTestRef = useRef(null);
  const [pawapayTesting, setPawapayTesting] = useState(false);
  const [pawapayTestResult, setPawapayTestResult] = useState(null); // {success, reason}

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await apiClient.get("/admin/settings");
      setSettings(data);
    } catch (err) {
      toast.error(extractError(err));
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const save = async (partial) => {
    setSaving(true);
    try {
      const payload = { ...partial };
      // If wa_access_token / recaptcha_secret_key / jetons PawaPay sont masqués, ne pas les renvoyer.
      if (payload.wa_access_token === "********") delete payload.wa_access_token;
      if (payload.recaptcha_secret_key === "********") delete payload.recaptcha_secret_key;
      if (payload.pawapay_api_token_sandbox === "********") delete payload.pawapay_api_token_sandbox;
      if (payload.pawapay_api_token_production === "********") delete payload.pawapay_api_token_production;
      const { data } = await apiClient.put("/admin/settings", payload);
      setSettings(data);
      setWaNewToken("");
      setWaNewVerify("");
      setRecaptchaNewSecret("");
      setPawapaySandboxNewToken("");
      setPawapayProductionNewToken("");
      toast.success("Paramètres enregistrés");
    } catch (err) {
      toast.error(extractError(err));
    } finally { setSaving(false); }
  };

  // Test d'envoi WhatsApp par le compte d'ALBARKA : affiche le résultat ET la raison d'un refus de Meta
  const testWA = async () => {
    if (!testPhone.trim().startsWith("+")) {
      toast.error("Numéro attendu au format international +226…");
      return;
    }
    setTestBusy(true);
    setTestResult(null);
    try {
      const { data } = await apiClient.post("/admin/settings/wa/test", { to: testPhone.trim(), mode: testMode });
      setTestResult(data);
      if (data.ok) toast.success("Message accepté par Meta");
      else toast.error("Envoi refusé — voir le diagnostic sous le bouton");
    } catch (err) {
      setTestResult({ ok: false, diagnostic: extractError(err) });
      toast.error(extractError(err));
    } finally {
      setTestBusy(false);
    }
  };

  // Widget reCAPTCHA affiché directement dans Paramètres, avec la clé de
  // site actuellement SAISIE (même non enregistrée) — nécessaire pour
  // pouvoir tester avant de sauvegarder.
  useEffect(() => {
    const siteKey = settings?.recaptcha_site_key;
    if (!siteKey) return;
    setRecaptchaTestToken(null);
    const renderWidget = () => {
      try {
        window.grecaptcha?.render(recaptchaTestRef.current, {
          sitekey: siteKey,
          callback: setRecaptchaTestToken,
        });
      } catch { /* déjà rendu pour cette clé */ }
    };
    if (document.getElementById("recaptcha-script")) {
      window.grecaptcha?.ready(renderWidget);
      return;
    }
    const s = document.createElement("script");
    s.id = "recaptcha-script";
    s.src = "https://www.google.com/recaptcha/api.js?render=explicit";
    s.async = true;
    s.defer = true;
    s.onload = () => window.grecaptcha?.ready(renderWidget);
    document.head.appendChild(s);
  }, [settings?.recaptcha_site_key]);

  const testRecaptcha = async () => {
    setRecaptchaTesting(true);
    setRecaptchaTestResult(null);
    try {
      const secret = recaptchaNewSecret || (settings.recaptcha_secret_key !== "********" ? settings.recaptcha_secret_key : "");
      const { data } = await apiClient.post("/admin/settings/test/recaptcha", {
        site_key: settings.recaptcha_site_key || "",
        secret_key: secret || "",
        token: recaptchaTestToken || "",
      });
      setRecaptchaTestResult(data);
    } catch (err) {
      setRecaptchaTestResult({ success: false, reason: extractError(err) });
    } finally { setRecaptchaTesting(false); }
  };

  const testPawapay = async () => {
    setPawapayTesting(true);
    setPawapayTestResult(null);
    try {
      const env = settings.pawapay_environment || "sandbox";
      const token = env === "production"
        ? (pawapayProductionNewToken || (settings.pawapay_api_token_production !== "********" ? settings.pawapay_api_token_production : ""))
        : (pawapaySandboxNewToken || (settings.pawapay_api_token_sandbox !== "********" ? settings.pawapay_api_token_sandbox : ""));
      const { data } = await apiClient.post("/admin/settings/test/pawapay", {
        environment: env, token: token || "", country: settings.pawapay_country || "BFA",
      });
      setPawapayTestResult(data);
    } catch (err) {
      setPawapayTestResult({ success: false, reason: extractError(err) });
    } finally { setPawapayTesting(false); }
  };

  if (loading || !settings) return <div className="text-muted-foreground">Chargement…</div>;

  return (
    <div className="space-y-6" data-testid="admin-settings-page">
      <div>
        <div className="text-xs uppercase tracking-[0.2em] text-[#0F6B4A] mb-2">Paramètres</div>
        <h1 className="font-display text-3xl md:text-4xl text-foreground">
          Administration système
        </h1>
        {/* Règle du propriétaire : libellé de version COMPLET sur les pages d'administration */}
        <MentionVersion detaille testId="admin-settings-version" className="block text-xs text-muted-foreground mt-1" />
        <p className="text-muted-foreground mt-1 max-w-2xl">
          Configuration du cabinet, WhatsApp Business, notifications et numérotation des rapports.
        </p>
      </div>

      <Tabs defaultValue="cabinet">
        <TabsList data-testid="settings-tabs">
          <TabsTrigger value="cabinet" data-testid="tab-cabinet">
            <Building className="w-4 h-4 mr-1.5" /> Cabinet
          </TabsTrigger>
          <TabsTrigger value="whatsapp" data-testid="tab-whatsapp">
            <MessageCircle className="w-4 h-4 mr-1.5" /> WhatsApp
          </TabsTrigger>
          <TabsTrigger value="notifications" data-testid="tab-notifications">
            <Bell className="w-4 h-4 mr-1.5" /> Notifications
          </TabsTrigger>
          <TabsTrigger value="rapports" data-testid="tab-rapports">
            <Hash className="w-4 h-4 mr-1.5" /> Rapports
          </TabsTrigger>
          <TabsTrigger value="branding" data-testid="tab-branding">
            <ImageIcon className="w-4 h-4 mr-1.5" /> Branding
          </TabsTrigger>
          {/* Lot 7 : papiers à en-tête, signataire des factures et documents */}
          <TabsTrigger value="documents" data-testid="tab-documents">
            <FileText className="w-4 h-4 mr-1.5" /> Documents
          </TabsTrigger>
          <TabsTrigger value="signature" data-testid="tab-signature">
            <KeyRound className="w-4 h-4 mr-1.5" /> Signature
          </TabsTrigger>
          <TabsTrigger value="paiements" data-testid="tab-paiements">
            <CreditCard className="w-4 h-4 mr-1.5" /> Paiements
          </TabsTrigger>
          {/* Liste blanche du personnel (appareils, IP) et accès temporaires */}
          <TabsTrigger value="acces" data-testid="tab-acces">Accès du personnel</TabsTrigger>
          {/* Lot 90.1 : réglages de connexion des clients (contrat) et empreinte — le client n'est pas du personnel */}
          {isAdministrateur && <TabsTrigger value="acces-client" data-testid="tab-acces-client">Accès du Client</TabsTrigger>}
          {/* Lot 90 : services web (frais rappelés au DG) — super-admin seul */}
          {isAdministrateur && <TabsTrigger value="services-web" data-testid="tab-services-web">Services Web</TabsTrigger>}
          {/* Lot 44 : alerte / incident et déconnexion programmée — super-admin seul */}
          {(user?.email || "").toLowerCase() === "admin@sawalismartsystems.com" && (
            <TabsTrigger value="alerte" data-testid="tab-alerte">Alerte et maintenance</TabsTrigger>
          )}
          {/* Lot 127 : saisie du configurateur de coûts (lignes, prix de revient, marge) — super-admin seul */}
          {(user?.email || "").toLowerCase() === "admin@sawalismartsystems.com" && (
            <TabsTrigger value="configurateur-couts" data-testid="tab-configurateur-couts">Configurateur de coûts</TabsTrigger>
          )}
        </TabsList>

        {/* --- CABINET --- */}
        <TabsContent value="cabinet" className="pt-6">
          <div className="albarka-card p-6 space-y-4 max-w-2xl">
            <div>
              <Label>Nom du cabinet</Label>
              <Input value={settings.cabinet_name || ""} onChange={(e) => setSettings({ ...settings, cabinet_name: e.target.value })} data-testid="cabinet-name-input" />
            </div>
            <div>
              <Label>Email de contact</Label>
              <Input type="email" value={settings.cabinet_email || ""} onChange={(e) => setSettings({ ...settings, cabinet_email: e.target.value })} data-testid="cabinet-email-input" />
            </div>
            <div>
              <Label>Téléphone</Label>
              <Input value={settings.cabinet_phone || ""} onChange={(e) => setSettings({ ...settings, cabinet_phone: e.target.value })} data-testid="cabinet-phone-input" />
            </div>
            <div>
              <Label>Numéro WhatsApp du cabinet</Label>
              {/* Lot 34 : affiché sous le nom du cabinet dans l'en-tête du portail ; vide = rien d'affiché */}
              <Input value={settings.cabinet_whatsapp_number || ""} placeholder="+226 73 37 48 48" onChange={(e) => setSettings({ ...settings, cabinet_whatsapp_number: e.target.value })} data-testid="cabinet-whatsapp-input" />
            </div>
            <div>
              <Label>Adresse</Label>
              <Textarea value={settings.cabinet_address || ""} onChange={(e) => setSettings({ ...settings, cabinet_address: e.target.value })} rows={2} data-testid="cabinet-address-input" />
            </div>

            <div className="border-t pt-4 mt-4">
              <div className="text-sm font-semibold mb-1">Domaine d'expédition email</div>
              <div className="text-xs text-muted-foreground mb-3">
                Une fois votre domaine vérifié chez Resend, indiquez ici l'adresse expéditrice
                (ex&nbsp;: <span className="font-mono">noreply@albarka-bf.com</span>).
                Sans ce champ, les emails partent depuis l'adresse générique de la plateforme.
              </div>
              <Label>Adresse d'expéditeur (from)</Label>
              <Input
                value={settings.email_from_address || ""}
                onChange={(e) => setSettings({ ...settings, email_from_address: e.target.value })}
                placeholder="noreply@votre-domaine.bf"
                data-testid="email-from-input"
              />
              <div className="mt-2"><Label>Adresse de réponse (reply-to)</Label>
                <Input
                  value={settings.email_reply_to || ""}
                  onChange={(e) => setSettings({ ...settings, email_reply_to: e.target.value })}
                  placeholder="contact@votre-domaine.bf"
                  data-testid="email-replyto-input"
                />
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                Étapes de vérification&nbsp;:
                <ol className="list-decimal ml-4 mt-1 space-y-0.5">
                  <li>Ouvrir <a href="https://resend.com/domains" className="underline" target="_blank" rel="noreferrer">resend.com/domains</a></li>
                  <li>Ajouter votre domaine, copier les enregistrements DNS (SPF, DKIM, DMARC)</li>
                  <li>Ajouter les enregistrements chez votre registrar (Cloudflare, OVH…)</li>
                  <li>Une fois « Verified », renseigner l'adresse ci-dessus</li>
                </ol>
              </div>
            </div>

            {/* Déconnexion automatique après inactivité (clients et collaborateurs) */}
            <div className="pt-2 border-t">
              <Label>Déconnexion automatique après inactivité (minutes)</Label>
              <Input type="number" min={0} max={120} value={settings.auto_logout_minutes ?? 30}
                onChange={(e) => setSettings({ ...settings, auto_logout_minutes: Math.max(0, Math.min(120, parseInt(e.target.value || "0", 10))) })}
                className="w-32" data-testid="auto-logout-input" />
              <div className="text-xs text-muted-foreground mt-1">
                Sans clavier, souris ni défilement pendant ce délai, la session se ferme (avertissement 30 s avant).
                Jamais pendant une tâche en cours (envoi de fichier, enregistrement…). 0 = désactivée, 120 max.
              </div>
            </div>

            <Button
              onClick={() => save({
                auto_logout_minutes: settings.auto_logout_minutes ?? 30,
                cabinet_name: settings.cabinet_name,
                cabinet_email: settings.cabinet_email,
                cabinet_phone: settings.cabinet_phone,
                cabinet_whatsapp_number: settings.cabinet_whatsapp_number || "",
                cabinet_address: settings.cabinet_address,
                email_from_address: settings.email_from_address,
                email_reply_to: settings.email_reply_to,
              })}
              disabled={saving}
              className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white"
              data-testid="save-cabinet-btn"
            >
              <Save className="w-4 h-4 mr-2" />
              Enregistrer
            </Button>

            <div className="border-t pt-4 mt-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-semibold">RGPD — masquer les numéros clients</div>
                  <div className="text-sm text-muted-foreground max-w-md">
                    Une fois activé, seuls Administrateur/Superviseur/DG/Direction/Secrétariat
                    voient les numéros de téléphone et WhatsApp des clients en clair — les autres
                    collaborateurs les voient masqués. Réservé au Superviseur.
                  </div>
                </div>
                <Switch
                  checked={!!settings.rgpd_masking_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, rgpd_masking_enabled: v })}
                  disabled={!isAdministrateur}
                  data-testid="rgpd-masking-switch"
                />
              </div>
              {!isAdministrateur && (
                <div className="text-xs text-amber-700 mt-2">
                  Seul le Superviseur peut modifier ce réglage.
                </div>
              )}
              {isAdministrateur && (
                <Button
                  onClick={() => save({ rgpd_masking_enabled: settings.rgpd_masking_enabled })}
                  disabled={saving}
                  variant="outline"
                  className="mt-3"
                  data-testid="save-rgpd-btn"
                >
                  <Save className="w-4 h-4 mr-2" />
                  Enregistrer le RGPD
                </Button>
              )}
            </div>

            <div className="border-t pt-4 mt-4">
              <div className="flex items-start justify-between">
                <div>
                  <div className="font-semibold">reCAPTCHA — page de connexion</div>
                  <div className="text-sm text-muted-foreground max-w-md">
                    Widget Google « je ne suis pas un robot » (reCAPTCHA v2) affiché sur la
                    page de connexion. Nécessite une paire clé de site / clé secrète créée sur
                    la console Google reCAPTCHA.
                  </div>
                </div>
                <Switch
                  checked={!!settings.recaptcha_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, recaptcha_enabled: v })}
                  data-testid="recaptcha-enabled-switch"
                />
              </div>
              <div className="mt-3 space-y-3">
                <div>
                  <Label>Clé de site (publique)</Label>
                  <Input
                    value={settings.recaptcha_site_key || ""}
                    onChange={(e) => setSettings({ ...settings, recaptcha_site_key: e.target.value })}
                    placeholder="6Lc..."
                    data-testid="recaptcha-site-key-input"
                  />
                </div>
                <div>
                  <Label>Clé secrète</Label>
                  <Input
                    type="password"
                    value={recaptchaNewSecret || (settings.recaptcha_secret_key === "********" ? "" : (settings.recaptcha_secret_key || ""))}
                    onChange={(e) => setRecaptchaNewSecret(e.target.value)}
                    placeholder={settings.recaptcha_secret_key === "********" ? "•••••••• (déjà configurée, laisser vide pour ne pas changer)" : "6Lc..."}
                    data-testid="recaptcha-secret-key-input"
                  />
                </div>
                {settings.recaptcha_site_key && (
                  <div>
                    <Label className="text-xs">Tester (cochez la case puis cliquez sur Tester)</Label>
                    <div ref={recaptchaTestRef} className="mt-1" data-testid="recaptcha-test-widget" />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 mt-3">
                <Button
                  onClick={() => save({
                    recaptcha_enabled: settings.recaptcha_enabled,
                    recaptcha_site_key: settings.recaptcha_site_key,
                    ...(recaptchaNewSecret ? { recaptcha_secret_key: recaptchaNewSecret } : {}),
                  })}
                  disabled={saving}
                  variant="outline"
                  data-testid="save-recaptcha-btn"
                >
                  <Save className="w-4 h-4 mr-2" />
                  Enregistrer le reCAPTCHA
                </Button>
                <Button
                  onClick={testRecaptcha}
                  disabled={recaptchaTesting || !settings.recaptcha_site_key}
                  variant="outline"
                  data-testid="test-recaptcha-btn"
                >
                  <FlaskConical className="w-4 h-4 mr-2" />
                  {recaptchaTesting ? "Test…" : "Tester"}
                </Button>
              </div>
              {recaptchaTestResult && (
                <div
                  className={`mt-2 text-sm rounded-md px-3 py-2 flex items-start gap-2 ${
                    recaptchaTestResult.success ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"
                  }`}
                  data-testid="recaptcha-test-result"
                >
                  {recaptchaTestResult.success
                    ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                    : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
                  <span>{recaptchaTestResult.reason}</span>
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {(user?.email || "").toLowerCase() === "admin@sawalismartsystems.com" && (
          <TabsContent value="alerte" className="pt-6"><AlerteMaintenanceCard /></TabsContent>
        )}
        {/* Lot 127 : ici le super admin ajoute, modifie et supprime les lignes ; le menu du portail ne fait que consulter */}
        {(user?.email || "").toLowerCase() === "admin@sawalismartsystems.com" && (
          <TabsContent value="configurateur-couts" className="pt-6"><ConfigurateurCouts parametrage /></TabsContent>
        )}

        {/* --- WHATSAPP --- */}
        <TabsContent value="whatsapp" className="pt-6">
          {/* Lot 20 — envois de test du super-admin : tout ce qu'il envoie part ici, jamais vers un client */}
          <div className="albarka-card p-6 space-y-3 max-w-2xl mb-6" data-testid="test-envoi-card">
            <div>
              <div className="font-semibold">Envois de test du super-admin</div>
              <div className="text-sm text-muted-foreground">
                Quand le compte super-admin du portail envoie une facture, un document ou une notification, l'envoi part
                <b> uniquement</b> vers ce numéro WhatsApp et cette adresse e-mail (à défaut : ceux de son propre compte) — jamais vers le client. Sans aucun numéro
                (ou e-mail), l'envoi est refusé.
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Numéro WhatsApp de test</Label>
                <Input value={settings.test_envoi_whatsapp || ""} placeholder="+226 70 00 00 00"
                  onChange={(e) => setSettings({ ...settings, test_envoi_whatsapp: e.target.value })} data-testid="test-envoi-wa" /></div>
              <div><Label>Adresse e-mail de test</Label>
                <Input type="email" value={settings.test_envoi_email || ""} placeholder="vous@exemple.com"
                  onChange={(e) => setSettings({ ...settings, test_envoi_email: e.target.value })} data-testid="test-envoi-email" /></div>
            </div>
            <Button onClick={() => save({ test_envoi_whatsapp: settings.test_envoi_whatsapp || "", test_envoi_email: settings.test_envoi_email || "" })}
              disabled={saving} className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" data-testid="save-test-envoi-btn">
              <Save className="w-4 h-4 mr-2" />Enregistrer
            </Button>
          </div>
          <div className="albarka-card p-6 space-y-4 max-w-2xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">WhatsApp Business Cloud API</div>
                <div className="text-sm text-muted-foreground">
                  API officielle Meta Graph — nécessite un WABA, un numéro vérifié et un token.
                </div>
              </div>
              <Switch
                checked={!!settings.wa_enabled}
                onCheckedChange={(v) => setSettings({ ...settings, wa_enabled: v })}
                data-testid="wa-enabled-switch"
              />
            </div>
            <div>
              <Label>Phone Number ID</Label>
              <Input value={settings.wa_phone_number_id || ""} onChange={(e) => setSettings({ ...settings, wa_phone_number_id: e.target.value })} placeholder="ex 1234567890" data-testid="wa-phone-id-input" />
            </div>
            <div>
              <Label>Business Account ID (WABA)</Label>
              <Input value={settings.wa_business_account_id || ""} onChange={(e) => setSettings({ ...settings, wa_business_account_id: e.target.value })} placeholder="ex 987654321" data-testid="wa-waba-id-input" />
            </div>
            <div>
              <Label>Access Token</Label>
              <Input
                type="password"
                value={wa_new_token || (settings.wa_access_token === "********" ? "" : (settings.wa_access_token || ""))}
                onChange={(e) => setWaNewToken(e.target.value)}
                placeholder={settings.wa_access_token === "********" ? "•••••••• (déjà configuré, laisser vide pour ne pas changer)" : "Bearer token Meta Graph"}
                data-testid="wa-token-input"
              />
            </div>
            {/* Webhook Meta (réception des messages WhatsApp) : adresse de rappel + jeton de vérification */}
            <div className="rounded-lg border p-4 space-y-3 bg-slate-50" data-testid="wa-webhook-bloc">
              <div className="text-sm font-semibold">Webhook Meta (réception des messages)</div>
              <div>
                <Label>URL de rappel (à copier dans Meta)</Label>
                <div className="flex gap-2">
                  <Input readOnly value={`${apiClient.defaults.baseURL}/whatsapp/webhook`} className="font-mono text-xs" data-testid="wa-callback-url" />
                  <Button type="button" variant="outline"
                    onClick={() => { navigator.clipboard?.writeText(`${apiClient.defaults.baseURL}/whatsapp/webhook`); toast.success("URL copiée"); }}>
                    <Ico15Copy className="inline-block h-4 w-4 shrink-0 mr-1" aria-hidden="true" />Copier</Button>
                </div>
              </div>
              <div>
                <Label>Jeton de vérification du webhook</Label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    value={wa_new_verify}
                    onChange={(e) => setWaNewVerify(e.target.value)}
                    placeholder={settings.wa_webhook_verify_token === "********" ? "•••••••• (déjà configuré, laisser vide pour ne pas changer)" : "Saisissez un jeton ou cliquez sur Générer"}
                    data-testid="wa-verify-token-input"
                  />
                  <Button type="button" variant="outline"
                    onClick={() => {
                      // Jeton aléatoire de 32 octets (lettres et chiffres), généré dans le navigateur
                      const octets = new Uint8Array(32);
                      crypto.getRandomValues(octets);
                      setWaNewVerify(Array.from(octets, (o) => "abcdefghijkmnpqrstuvwxyz23456789"[o % 32]).join(""));
                    }}
                    data-testid="wa-verify-token-generate">
                    <Ico15Sparkles className="inline-block h-4 w-4 shrink-0 mr-1" aria-hidden="true" />Générer</Button>
                </div>
                <div className="text-xs text-muted-foreground mt-1">
                  Collez le MÊME jeton dans Meta (champ « Vérifier le token »). Après « Enregistrer », il est masqué : copiez-le avant.
                </div>
              </div>
            </div>
            <div>
              <Label>Graph API version</Label>
              <Input value={settings.wa_graph_version || "v22.0"} onChange={(e) => setSettings({ ...settings, wa_graph_version: e.target.value })} data-testid="wa-graph-version-input" />
            </div>
            <div className="flex gap-3">
              <Button
                onClick={() => save({
                  wa_enabled: settings.wa_enabled,
                  wa_phone_number_id: settings.wa_phone_number_id,
                  wa_business_account_id: settings.wa_business_account_id,
                  wa_graph_version: settings.wa_graph_version,
                  ...(wa_new_token ? { wa_access_token: wa_new_token } : {}),
                  ...(wa_new_verify ? { wa_webhook_verify_token: wa_new_verify.trim() } : {}),
                })}
                disabled={saving}
                className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white"
                data-testid="save-wa-btn"
              >
                <Save className="w-4 h-4 mr-2" />
                Enregistrer
              </Button>
            </div>

            {/* Test d'envoi : juste sous les identifiants pour valider la configuration tout de suite */}
            <div className="rounded-lg border p-4 space-y-3 bg-emerald-50/40" data-testid="wa-test-bloc">
              <div className="text-sm font-semibold">Tester l'envoi d'un message WhatsApp</div>
              <div className="text-xs text-muted-foreground">
                Envoi réel par le compte WhatsApp d'ALBARKA (sans repli sur SAWALI). Enregistrez d'abord les identifiants ci-dessus.
                Le compte super-admin envoie toujours vers son numéro de test.
              </div>
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <Input placeholder="+226 70 00 00 00" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} data-testid="wa-test-phone-input" />
                <select value={testMode} onChange={(e) => setTestMode(e.target.value)}
                  className="border rounded-md px-3 py-2 text-sm bg-white" data-testid="wa-test-mode">
                  <option value="modele">Modèle Meta « hello_world » (toujours possible)</option>
                  <option value="texte">Texte libre (si le destinataire a écrit il y a moins de 24 h)</option>
                </select>
              </div>
              <Button onClick={testWA} disabled={testBusy} className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" data-testid="wa-test-btn">
                <Send className="w-4 h-4 mr-2" />
                {testBusy ? "Envoi en cours…" : "Envoyer le message de test"}
              </Button>
              {testResult && (
                <div className={`rounded-md p-3 text-sm ${testResult.ok ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900"}`} data-testid="wa-test-result">
                  <div className="font-semibold">{testResult.ok ? "✓ Envoi accepté par Meta" : "✗ Envoi refusé"}</div>
                  <div>{testResult.diagnostic}</div>
                  {testResult.destinataire && (
                    <div className="text-xs mt-1">
                      Destinataire : {testResult.destinataire}{testResult.redirige ? " (redirigé vers votre numéro de test)" : ""}
                    </div>
                  )}
                  {testResult.meta?.code && <div className="text-xs mt-1">Code Meta {testResult.meta.code} : {testResult.meta.message}</div>}
                  {testResult.message_id && <div className="text-xs mt-1 font-mono break-all">id : {testResult.message_id}</div>}
                </div>
              )}
            </div>

            <div className="border-t pt-4 mt-4 space-y-4">
              <div className="text-sm font-semibold">Filigrane &amp; QR code sur les documents envoyés</div>
              <div className="text-xs text-muted-foreground -mt-2">
                Appliqué sur une copie temporaire juste avant l'envoi (photo ou PDF) — le fichier
                d'origine stocké n'est jamais modifié. Les deux réglages s'activent indépendamment.
              </div>

              <div className="flex items-start justify-between">
                <div>
                  <div className="font-medium">Filigrane texte</div>
                  <div className="text-sm text-muted-foreground">Variables disponibles : {"{cabinet}"} et {"{date}"}.</div>
                </div>
                <Switch
                  checked={!!settings.wa_watermark_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, wa_watermark_enabled: v })}
                  data-testid="wa-watermark-switch"
                />
              </div>
              <Input
                value={settings.wa_watermark_text || ""}
                onChange={(e) => setSettings({ ...settings, wa_watermark_text: e.target.value })}
                placeholder="{cabinet} — {date}"
                disabled={!settings.wa_watermark_enabled}
                data-testid="wa-watermark-text-input"
              />

              <div className="flex items-start justify-between pt-2">
                <div>
                  <div className="font-medium">QR code</div>
                  <div className="text-sm text-muted-foreground">Contenu fixe encodé (lien du cabinet, numéro, etc.).</div>
                </div>
                <Switch
                  checked={!!settings.wa_qr_enabled}
                  onCheckedChange={(v) => setSettings({ ...settings, wa_qr_enabled: v })}
                  data-testid="wa-qr-switch"
                />
              </div>
              <Input
                value={settings.wa_qr_content || ""}
                onChange={(e) => setSettings({ ...settings, wa_qr_content: e.target.value })}
                placeholder="https://albarka-bf.com"
                disabled={!settings.wa_qr_enabled}
                data-testid="wa-qr-content-input"
              />

              <Button
                onClick={() => save({
                  wa_watermark_enabled: settings.wa_watermark_enabled,
                  wa_watermark_text: settings.wa_watermark_text,
                  wa_qr_enabled: settings.wa_qr_enabled,
                  wa_qr_content: settings.wa_qr_content,
                })}
                disabled={saving}
                variant="outline"
                data-testid="save-wa-stamp-btn"
              >
                <Save className="w-4 h-4 mr-2" />
                Enregistrer filigrane/QR
              </Button>
            </div>

          </div>
        </TabsContent>

        {/* --- NOTIFICATIONS --- */}
        <TabsContent value="notifications" className="pt-6">
          <div className="albarka-card p-6 space-y-5 max-w-2xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">Alerter les collaborateurs au dépôt d'une pièce</div>
                <div className="text-sm text-muted-foreground">
                  Seuls les comptes actifs autorisés à recevoir des notifications reçoivent l'email.
                </div>
              </div>
              <Switch
                checked={!!settings.notif_upload_enabled}
                onCheckedChange={(v) => setSettings({ ...settings, notif_upload_enabled: v })}
                data-testid="notif-upload-switch"
              />
            </div>
            <div className="flex items-start justify-between pl-4 border-l-2 border-[#0F6B4A]/30">
              <div>
                <div className="font-medium">Alerter aussi par WhatsApp</div>
                <div className="text-sm text-muted-foreground">
                  Message WA envoyé à chaque collaborateur ayant un numéro renseigné.
                </div>
              </div>
              <Switch
                checked={!!settings.notif_upload_wa}
                onCheckedChange={(v) => setSettings({ ...settings, notif_upload_wa: v })}
                data-testid="notif-upload-wa-switch"
              />
            </div>
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">Rappels d'échéances</div>
                <div className="text-sm text-muted-foreground">
                  Emails + WhatsApp (si configuré). Le cron tourne chaque matin à 07:00 UTC.
                </div>
              </div>
            </div>
            <div>
              <Label>Nombre de jours avant échéance (séparés par des virgules)</Label>
              <Input
                value={(settings.notif_reminder_days || []).join(", ")}
                onChange={(e) => {
                  const arr = e.target.value.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));
                  setSettings({ ...settings, notif_reminder_days: arr });
                }}
                placeholder="7, 1"
                data-testid="notif-days-input"
              />
              <div className="text-xs text-muted-foreground mt-1">Ex : 7, 3, 1 pour rappeler J-7, J-3 et J-1.</div>
            </div>
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">Notifier aussi les échéances en retard</div>
                <div className="text-sm text-muted-foreground">Rappel quotidien tant que l'échéance n'est pas traitée.</div>
              </div>
              <Switch
                checked={!!settings.notif_overdue}
                onCheckedChange={(v) => setSettings({ ...settings, notif_overdue: v })}
                data-testid="notif-overdue-switch"
              />
            </div>
            <Button
              onClick={() => save({
                notif_upload_enabled: settings.notif_upload_enabled,
                notif_upload_wa: settings.notif_upload_wa,
                notif_reminder_days: settings.notif_reminder_days,
                notif_overdue: settings.notif_overdue,
              })}
              disabled={saving}
              className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white"
              data-testid="save-notif-btn"
            >
              <Save className="w-4 h-4 mr-2" />
              Enregistrer
            </Button>
          </div>
          {/* Modèles de notification des documents mis à disposition des clients */}
          <ClientDocsNotifPanel settings={settings} setSettings={setSettings} save={save} saving={saving} />
        </TabsContent>

        {isAdministrateur && <TabsContent value="services-web" className="pt-6"><ServicesWebPanel /></TabsContent>}

        {isAdministrateur && (
          <TabsContent value="acces-client" className="pt-6">
            <AccesConnexionPanel settings={settings} save={save} saving={saving} />
          </TabsContent>
        )}

        {/* --- ACCÈS DU PERSONNEL --- */}
        <TabsContent value="acces" className="pt-6">
          <StaffAccessPanel settings={settings} setSettings={setSettings} save={save} saving={saving} />
        </TabsContent>

        {/* --- RAPPORTS --- */}
        <TabsContent value="rapports" className="pt-6">
          <div className="albarka-card p-6 space-y-4 max-w-2xl">
            <div>
              <Label>Préfixe de numérotation des rapports</Label>
              <Input
                value={settings.report_prefix || "RAP"}
                onChange={(e) => setSettings({ ...settings, report_prefix: e.target.value.toUpperCase().slice(0, 10) })}
                maxLength={10}
                data-testid="report-prefix-input"
              />
              <div className="text-xs text-muted-foreground mt-1">
                Format : <span className="font-mono">{settings.report_prefix || "RAP"}-CLIENT-TYPE-YYYYMM-NNNN</span>
              </div>
            </div>
            <Button
              onClick={() => save({ report_prefix: settings.report_prefix })}
              disabled={saving}
              className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white"
              data-testid="save-reports-btn"
            >
              <Save className="w-4 h-4 mr-2" />
              Enregistrer
            </Button>
          </div>
        </TabsContent>

        {/* --- BRANDING --- */}
        <TabsContent value="branding" className="pt-6">
          <BrandingPanel />
        </TabsContent>

        {/* --- DOCUMENTS (papiers à en-tête, signataire) --- */}
        <TabsContent value="documents" className="pt-6">
          <DocSettingsPanel />
        </TabsContent>

        {/* --- SIGNATURE --- */}
        <TabsContent value="signature" className="pt-6">
          <CertificatesPanel />
        </TabsContent>

        {/* --- PAIEMENTS (PawaPay) --- */}
        <TabsContent value="paiements" className="pt-6">
          <div className="albarka-card p-6 space-y-4 max-w-2xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-semibold">PawaPay — mobile money</div>
                <div className="text-sm text-muted-foreground">
                  Liens de paiement Orange/Moov/Telecel générés depuis le module Paiements (rôle Caissier).
                </div>
              </div>
              <Switch
                checked={!!settings.pawapay_enabled}
                onCheckedChange={(v) => setSettings({ ...settings, pawapay_enabled: v })}
                data-testid="pawapay-enabled-switch"
              />
            </div>
            <div>
              <Label>Environnement</Label>
              <select
                className="w-full h-9 text-sm rounded-md border border-input bg-background px-3"
                value={settings.pawapay_environment || "sandbox"}
                onChange={(e) => setSettings({ ...settings, pawapay_environment: e.target.value })}
                data-testid="pawapay-environment-select"
              >
                <option value="sandbox">Sandbox (test)</option>
                <option value="production">Production</option>
              </select>
            </div>
            <div>
              <Label>Jeton API — Sandbox</Label>
              <Input
                type="password"
                value={pawapaySandboxNewToken || (settings.pawapay_api_token_sandbox === "********" ? "" : (settings.pawapay_api_token_sandbox || ""))}
                onChange={(e) => setPawapaySandboxNewToken(e.target.value)}
                placeholder={settings.pawapay_api_token_sandbox === "********" ? "•••••••• (déjà configuré, laisser vide pour ne pas changer)" : "Jeton sandbox PawaPay"}
                data-testid="pawapay-sandbox-token-input"
              />
            </div>
            <div>
              <Label>Jeton API — Production</Label>
              <Input
                type="password"
                value={pawapayProductionNewToken || (settings.pawapay_api_token_production === "********" ? "" : (settings.pawapay_api_token_production || ""))}
                onChange={(e) => setPawapayProductionNewToken(e.target.value)}
                placeholder={settings.pawapay_api_token_production === "********" ? "•••••••• (déjà configuré, laisser vide pour ne pas changer)" : "Jeton production PawaPay"}
                data-testid="pawapay-production-token-input"
              />
            </div>
            <div>
              <Label>Pays (ISO-3)</Label>
              <Input
                value={settings.pawapay_country || "BFA"}
                onChange={(e) => setSettings({ ...settings, pawapay_country: e.target.value.toUpperCase() })}
                maxLength={3} data-testid="pawapay-country-input"
              />
            </div>
            <div>
              <Label>Secret du webhook de callback</Label>
              <Input
                value={settings.pawapay_callback_secret || ""}
                onChange={(e) => setSettings({ ...settings, pawapay_callback_secret: e.target.value })}
                placeholder="Chaîne aléatoire utilisée dans l'URL du webhook PawaPay"
                data-testid="pawapay-callback-secret-input"
              />
              {settings.pawapay_callback_secret && (
                <div className="text-xs text-muted-foreground mt-1 font-mono break-all">
                  URL webhook : {window.location.origin}/api/webhooks/pawapay/{settings.pawapay_callback_secret}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                onClick={() => save({
                  pawapay_enabled: settings.pawapay_enabled,
                  pawapay_environment: settings.pawapay_environment,
                  pawapay_country: settings.pawapay_country,
                  pawapay_callback_secret: settings.pawapay_callback_secret,
                  ...(pawapaySandboxNewToken ? { pawapay_api_token_sandbox: pawapaySandboxNewToken } : {}),
                  ...(pawapayProductionNewToken ? { pawapay_api_token_production: pawapayProductionNewToken } : {}),
                })}
                disabled={saving}
                className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white"
                data-testid="save-pawapay-btn"
              >
                <Save className="w-4 h-4 mr-2" />
                Enregistrer
              </Button>
              <Button
                onClick={testPawapay}
                disabled={pawapayTesting}
                variant="outline"
                data-testid="test-pawapay-btn"
              >
                <FlaskConical className="w-4 h-4 mr-2" />
                {pawapayTesting ? "Test…" : `Tester (${settings.pawapay_environment || "sandbox"})`}
              </Button>
            </div>
            {settings.pawapay_environment === "production" && (
              <div className="text-xs text-amber-700">
                Le test envoie une vraie requête à l'API PawaPay en production (montant symbolique,
                numéro fictif) — aucun paiement n'est jamais confirmé par un client réel.
              </div>
            )}
            {pawapayTestResult && (
              <div
                className={`text-sm rounded-md px-3 py-2 flex items-start gap-2 ${
                  pawapayTestResult.success ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"
                }`}
                data-testid="pawapay-test-result"
              >
                {pawapayTestResult.success
                  ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
                  : <XCircle className="w-4 h-4 mt-0.5 shrink-0" />}
                <span>{pawapayTestResult.reason}</span>
              </div>
            )}
          </div>
          {/* Lot 14 : encaissement PI-SPI (réglage global) */}
          <div className="mt-6"><PispiPanel /></div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
