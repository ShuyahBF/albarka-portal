import React, { useEffect, useState } from "react";
import NomClient from "@/components/NomClient";   // client = STRUCTURE en gras bleu - responsable
import { toast } from "sonner";
import { Plus, Copy, Pencil, ShieldCheck, KeyRound, Search } from "lucide-react";
import PinWhatsAppDialog from "@/components/PinWhatsAppDialog";   // lot 19 : connexion des clients par WhatsApp
import { apiClient, extractError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import BoutonVoirComme from "@/components/BoutonVoirComme";
import AccountActions, { AccountDates } from "@/components/AccountActions";
import { ui } from "@/components/forms-core/ui";
import { usePresence, PresenceLabel } from "@/components/Presence";
import { filtrerClients } from "@/lib/rechercheClients";   // lot 29 : recherche par société, téléphone ou responsable

// Doivent rester identiques aux listes équivalentes côté backend (albarka_models.py).
const CLIENT_MANAGE_ROLES = ["administrateur", "superviseur", "dg", "direction", "secretariat"];
import { X as Ico15X } from "lucide-react";
import ChampsNom from "@/components/ChampsNom";   // NOM + Prénoms (règle 14/11/2026)
import { nomDepuisFiche, assemblerNom } from "@/lib/noms";
const VERIFY_PHONE_ROLES = ["administrateur", "superviseur", "dg", "direction"];

const emptyForm = () => ({
  email: "", titre: "", nom: "", prenoms: "", full_name: "", company: "", phone: "", whatsapp_number: "", password: "",
  ifu: "", rccm: "", cnss_number: "",     // lot 30 : identité de la société, reprise sur les bulletins de paie
  can_receive_notifications: true, is_active: true,
});

export default function AdminClients() {
  const { user } = useAuth();
  const myRoles = user?.roles || [];
  const canManage = myRoles.some((r) => CLIENT_MANAGE_ROLES.includes(r));
  // Supprimer un client : admin uniquement (super-utilisateur du portail)
  const isAdminAccount = (user?.email || "").toLowerCase() === "admin@sawalismartsystems.com";
  // Présence en temps réel des clients (rafraîchie toutes les 15 s)
  const presence = usePresence();
  const canVerifyPhone = myRoles.some((r) => VERIFY_PHONE_ROLES.includes(r));
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [recherche, setRecherche] = useState("");   // lot 29 : texte tapé dans la zone « Rechercher »
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null); // null = create mode
  const [form, setForm] = useState(emptyForm());

  // Lot 19 — connexion des clients par WhatsApp : comptes ayant un PIN et fenêtre du PIN
  const [pins, setPins] = useState({});
  const [pinCible, setPinCible] = useState(null);
  const chargerPins = async () => {
    if (!canManage) return;
    try {
      const { data } = await apiClient.get("/staff-pin");
      setPins(Object.fromEntries((data || []).map((x) => [x.user_id, x])));
    } catch { setPins({}); }
  };

  const load = async () => {
    setLoading(true);
    chargerPins();
    try {
      const { data } = await apiClient.get("/clients");
      setItems(data);
    } catch (err) {
      toast.error(extractError(err));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm());
    setOpen(true);
  };

  const openEdit = (c) => {
    setEditing(c);
    setForm({
      email: c.email || "",
      full_name: c.full_name || "", ...nomDepuisFiche(c),
      company: c.company || "",
      phone: c.phone || "",
      whatsapp_number: c.whatsapp_number || "",
      ifu: c.ifu || "", rccm: c.rccm || "", cnss_number: c.cnss_number || "",
      password: "",
      can_receive_notifications: c.can_receive_notifications !== false,
      is_active: c.is_active !== false,
    });
    setOpen(true);
  };

  const submit = async () => {
    if (editing) {
      if (!assemblerNom(form.nom, form.prenoms, form.titre)) {
        toast.error("Nom requis"); return;
      }
      try {
        await apiClient.patch(`/clients/${editing.id}`, {
          titre: form.titre, nom: form.nom, prenoms: form.prenoms,   // le serveur corrige l'orthographe et assemble le nom complet
          company: form.company || null,
          phone: form.phone || null,
          whatsapp_number: form.whatsapp_number || null,
          // Lot 30 : valeurs envoyées telles quelles (champ vidé = valeur effacée)
          ifu: form.ifu, rccm: form.rccm, cnss_number: form.cnss_number,
          can_receive_notifications: form.can_receive_notifications,
          is_active: form.is_active,
        });
        toast.success("Client mis à jour");
        setOpen(false);
        setEditing(null);
        setForm(emptyForm());
        await load();
      } catch (err) {
        toast.error(extractError(err));
      }
      return;
    }
    // Lot 19 : e-mail OU numéro WhatsApp ; mot de passe seulement avec un e-mail (sinon connexion WhatsApp + PIN)
    if (!assemblerNom(form.nom, form.prenoms, form.titre)) { toast.error("Nom requis"); return; }
    if (!form.email && !form.whatsapp_number && !form.phone) {
      toast.error("Renseignez l'e-mail ou le numéro WhatsApp du client"); return;
    }
    if (form.email && (form.password || "").length < 8) {
      toast.error("Avec un e-mail, un mot de passe de 8 caractères au moins est requis"); return;
    }
    try {
      const { data: cree } = await apiClient.post("/clients", { ...form, email: form.email || null, password: form.email ? form.password : null });
      // Lot 30 : IFU / RCCM / CNSS saisis à la création : enregistrés dans la fiche juste après
      if ((form.ifu || form.rccm || form.cnss_number) && cree?.id) {
        await apiClient.patch(`/clients/${cree.id}`, { ifu: form.ifu, rccm: form.rccm, cnss_number: form.cnss_number });
      }
      toast.success("Client créé");
      setOpen(false);
      setForm(emptyForm());
      await load();
    } catch (err) {
      toast.error(extractError(err));
    }
  };

  const copyId = (id) => {
    navigator.clipboard.writeText(id);
    toast.success("ID copié");
  };

  // Téléphone et WhatsApp sont deux numéros distincts, chacun avec son propre
  // statut "vérifié" (attestation manuelle par un collaborateur habilité).
  const toggleVerified = async (c, kind) => {
    const field = kind === "whatsapp" ? "whatsapp_verified" : "phone_verified";
    const url = kind === "whatsapp" ? `/clients/${c.id}/verify-whatsapp` : `/clients/${c.id}/verify-phone`;
    try {
      await apiClient.patch(url, { verified: !c[field] });
      toast.success(c[field] ? "Numéro marqué non vérifié" : "Numéro attesté vérifié");
      await load();
    } catch (err) {
      toast.error(extractError(err));
    }
  };

  // Lot 29 : liste filtrée par la recherche (la liste complète reste en mémoire : effacer la recherche la réaffiche aussitôt)
  const affiches = filtrerClients(items, recherche);

  return (
    <div className="space-y-6" data-testid="admin-clients-page">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-[0.2em] text-[#0F6B4A] mb-2">Cabinet</div>
          <h1 className="font-display text-3xl md:text-4xl text-foreground">Clients</h1>
          <p className="text-muted-foreground mt-1">Gérez les comptes des entreprises accompagnées.
            <span className="ml-2 text-emerald-700" data-testid="client-online-count">· {presence.counts.client_online} client(s) en ligne</span></p>
        </div>
        {canManage && (
        <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setEditing(null); }}>
          <DialogTrigger asChild>
            <Button className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" data-testid="new-client-btn" onClick={openNew}>
              <Plus className="w-4 h-4 mr-2" />Nouveau client
            </Button>
          </DialogTrigger>
          <DialogContent data-testid="client-dialog">
            <DialogHeader>
              <DialogTitle>{editing ? "Modifier le client" : "Nouveau client"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label>Email {editing ? <span className="text-[10px] text-muted-foreground">(non modifiable)</span>
                  : <span className="text-[10px] text-muted-foreground">(facultatif si le WhatsApp est renseigné)</span>}</Label>
                <Input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  readOnly={!!editing}
                  data-testid="client-email-input"
                />
              </div>
              <ChampsNom form={form} setForm={setForm} testid="client"
                onSave={editing ? async (v) => { await apiClient.patch(`/clients/${editing.id}`, v); await load(); } : undefined} />
              <div><Label>Entreprise</Label><Input value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} data-testid="client-company-input" /></div>
              <div><Label>Téléphone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} data-testid="client-phone-input" /></div>
              <div>
                <Label>Numéro WhatsApp</Label>
                <Input value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} placeholder="Laisser vide si identique au téléphone" data-testid="client-whatsapp-input" />
              </div>
              {/* Lot 30 : identité de la société, reprise dans l'en-tête des bulletins de paie */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div><Label>N° IFU</Label><Input value={form.ifu} maxLength={60} onChange={(e) => setForm({ ...form, ifu: e.target.value })} data-testid="client-ifu-input" /></div>
                <div><Label>N° RCCM</Label><Input value={form.rccm} maxLength={60} onChange={(e) => setForm({ ...form, rccm: e.target.value })} data-testid="client-rccm-input" /></div>
                <div><Label>N° CNSS (employeur)</Label><Input value={form.cnss_number} maxLength={60} onChange={(e) => setForm({ ...form, cnss_number: e.target.value })} data-testid="client-cnss-input" /></div>
              </div>
              <p className="text-[11px] text-muted-foreground -mt-1">Ces trois numéros sont repris sur les bulletins de paie de la société. Un bulletin déjà validé ne change plus.</p>
              {/* Lot 19 : sans e-mail, connexion par WhatsApp + code PIN (bouton « clé » de la liste) */}
              {!editing && !form.email && <p className="text-[11px] text-muted-foreground">Sans e-mail, le client se connecte avec son numéro WhatsApp et un code PIN : générez-le ensuite avec le bouton « clé » de la liste.</p>}
              {!editing && form.email && (
                <div><Label>Mot de passe (temp)</Label><Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} data-testid="client-password-input" /></div>
              )}
              <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
                <Checkbox
                  checked={form.can_receive_notifications}
                  onCheckedChange={(v) => setForm({ ...form, can_receive_notifications: !!v })}
                  data-testid="client-notif-checkbox"
                />
                <span>Autoriser la réception des notifications (rappels échéances, rapports…)</span>
              </label>
              {editing && (
                <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
                  <Checkbox
                    checked={form.is_active}
                    onCheckedChange={(v) => setForm({ ...form, is_active: !!v })}
                    data-testid="client-active-checkbox"
                  />
                  <span>Compte actif</span>
                </label>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setOpen(false)}><Ico15X className="inline-block h-4 w-4 shrink-0 mr-1" aria-hidden="true" />Annuler</Button>
              <Button onClick={submit} className="bg-[#0F6B4A] hover:bg-[#0A4E36] text-white" data-testid="client-submit-btn">
                {editing ? "Enregistrer" : "Créer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        )}
      </div>

      {/* Lot 29 — recherche par nom de société, numéro de téléphone (ou WhatsApp) ou nom du responsable */}
      <div className="albarka-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-3 text-muted-foreground" />
          <Input
            type="search"
            placeholder="Rechercher : société, téléphone ou responsable…"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            className="pl-9"
            data-testid="clients-search-input"
          />
        </div>
        {recherche.trim() && !loading && (
          <span className="text-sm text-muted-foreground" data-testid="clients-search-count">
            {affiches.length} client(s) sur {items.length}
          </span>
        )}
      </div>

      <div className="albarka-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Téléphone</TableHead>
              <TableHead>WhatsApp</TableHead>
              <TableHead>Statut</TableHead>
              <TableHead>Connexion / modification</TableHead>
              <TableHead>ID (tenant)</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && <TableRow><TableCell colSpan={8} className="text-center py-8 text-muted-foreground">Chargement…</TableCell></TableRow>}
            {!loading && items.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-10 text-muted-foreground">Aucun client.</TableCell></TableRow>}
            {!loading && items.length > 0 && affiches.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-10 text-muted-foreground" data-testid="clients-search-vide">Aucun client ne correspond à « {recherche.trim()} ».</TableCell></TableRow>}
            {affiches.map((c) => (
              <TableRow key={c.id} className="hover:bg-[#0F6B4A]/5">
                <TableCell><NomClient client={c} /></TableCell>
                <TableCell className="text-sm">
                  {c.sans_email ? <span className="text-xs text-muted-foreground">WhatsApp seulement</span> : c.email}
                  {pins[c.id] && <span className="ml-1 albarka-chip bg-emerald-100 text-emerald-800 text-[10px]">PIN WhatsApp</span>}
                </TableCell>
                <TableCell className="text-sm">
                  <div>{c.phone || "—"}</div>
                  {c.phone && canVerifyPhone && (
                    <button
                      onClick={() => toggleVerified(c, "phone")}
                      className={`mt-0.5 flex items-center gap-1 text-[10px] ${c.phone_verified ? "text-emerald-700" : "text-muted-foreground"}`}
                      title={c.phone_verified ? "Numéro attesté vérifié — cliquer pour révoquer" : "Attester que ce numéro est vérifié"}
                      data-testid={`verify-phone-${c.id}`}
                    >
                      <ShieldCheck className={`w-3 h-3 ${c.phone_verified ? "fill-emerald-100" : ""}`} />
                      {c.phone_verified ? "Vérifié" : "Non vérifié"}
                    </button>
                  )}
                </TableCell>
                <TableCell className="text-sm">
                  <div>{c.whatsapp_number || "—"}</div>
                  {c.whatsapp_number && canVerifyPhone && (
                    <button
                      onClick={() => toggleVerified(c, "whatsapp")}
                      className={`mt-0.5 flex items-center gap-1 text-[10px] ${c.whatsapp_verified ? "text-emerald-700" : "text-muted-foreground"}`}
                      title={c.whatsapp_verified ? "Numéro attesté vérifié — cliquer pour révoquer" : "Attester que ce numéro est vérifié"}
                      data-testid={`verify-whatsapp-${c.id}`}
                    >
                      <ShieldCheck className={`w-3 h-3 ${c.whatsapp_verified ? "fill-emerald-100" : ""}`} />
                      {c.whatsapp_verified ? "Vérifié" : "Non vérifié"}
                    </button>
                  )}
                </TableCell>
                <TableCell>
                  {c.is_active === false
                    ? <span className="albarka-chip bg-slate-100 text-slate-500">Inactif</span>
                    : <span className="albarka-chip bg-emerald-100 text-emerald-800">Actif</span>}
                </TableCell>
                <TableCell>
                  <PresenceLabel presence={presence.items[c.id]} />
                  <AccountDates account={c} />
                </TableCell>
                <TableCell>
                  <button onClick={() => copyId(c.id)} className="text-xs font-mono flex items-center gap-1 hover:text-[#0F6B4A]" data-testid={`copy-tenant-${c.id}`}>
                    {c.id.slice(0, 10)}… <Copy className="w-3 h-3" />
                  </button>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <BoutonVoirComme compte={c} />
                  {/* Lot 19 : code PIN de connexion par WhatsApp du client */}
                  {canManage && (
                    <button type="button" onClick={() => setPinCible(c)} title="Code PIN de connexion par WhatsApp"
                      className={`${ui.act.iconDark} mr-1`} data-testid={`pin-client-${c.id}`}>
                      <KeyRound className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canManage && (
                    // Modifier : bouton plein noir (design SAWALI)
                    <button type="button" onClick={() => openEdit(c)} title="Modifier" className={ui.act.iconDark} data-testid={`edit-client-${c.id}`}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {/* Désactiver / réinitialiser le mot de passe ; Supprimer : admin uniquement */}
                  <AccountActions account={c} onChanged={load} canManage={canManage} canDelete={isAdminAccount} deleteLabel="ce client" />
                  <Link to={`/admin/clients/${c.id}`}>
                    <span className={`${ui.act.primary} ml-1`} data-testid={`view-client-${c.id}`}>Ouvrir</span>
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {/* Lot 19 — fenêtre « Connexion par WhatsApp » d'un client */}
      <PinWhatsAppDialog cible={pinCible} etatPin={pinCible ? pins[pinCible.id] : undefined} titulaire="le client"
        onFermer={() => setPinCible(null)} onChange={chargerPins} />
    </div>
  );
}
